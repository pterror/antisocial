//! Every committed transaction, whole and in order, from the publication `world`.
//!
//! What's taken from it is which things each row is about. What the rows say is read from the tables, so there's
//! one way of making what clients get, and it can be shared by everyone who gets it.

use crate::catalog::{Catalog, Table};
use arc_swap::ArcSwap;
use bytes::{Buf, Bytes};
use pgwire_replication::{Lsn, ReplicationClient, ReplicationConfig, ReplicationEvent, TlsConfig};
use rustc_hash::FxHashMap;
use smallvec::SmallVec;
use sqlx::PgPool;
use sqlx::postgres::{PgConnectOptions, PgSslMode};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;

type Error = Box<dyn std::error::Error + Send + Sync>;

pub enum Wal {
    Did(Did),
    /// Nothing more was committed up to here.
    Upto(u64),
    /// What was committed for a while was missed.
    Missed,
}

/// One transaction.
#[derive(Debug)]
pub struct Did {
    pub xid: u32,
    pub end: u64,
    pub rows: Vec<Row>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Op {
    New,
    Changed,
    Gone,
    /// Of no row: the table itself is another than before.
    Reshaped,
}

#[derive(Debug, Clone)]
pub struct Row {
    pub table: Arc<Table>,
    pub op: Op,
    /// The things in it, by column number.
    pub things: SmallVec<[(u16, i64); 4]>,
    /// A few other columns, for tables the server knows by name (`TEXTS`).
    pub texts: SmallVec<[(&'static str, Box<str>); 1]>,
    /// When it ends, in microseconds since 1970, if its table is one whose rows say what someone may.
    pub until: Option<i64>,
}

pub const TEXTS: &[(&str, &[&str])] = &[
    ("may", &["act", "stand"]),
    ("placed", &["shares", "quiet"]),
    ("thing", &["key", "made_at"]),
    ("said_edit", &["version", "whole"]),
    ("implies", &["also"]),
    ("shaped", &["tbl"]),
    ("file", &["hash"]),
    ("acts_as", &["account"]),
    ("server.session", &["token"]),
];

impl Row {
    /// Null, or a column that isn't in the key of a row that's gone.
    pub fn thing(&self, column: &str) -> Option<i64> {
        let n = self.table.column(column)?;
        self.things.iter().find(|t| t.0 == n).map(|t| t.1)
    }
    pub fn text(&self, column: &str) -> Option<&str> {
        self.texts.iter().find(|t| t.0 == column).map(|t| &*t.1)
    }
    pub fn about(&self) -> Option<i64> {
        self.thing(self.table.about.as_deref()?)
    }
}

/// How one table's rows come, column by column.
struct Relation {
    columns: Vec<String>,
    table: Option<Arc<Table>>,
    things: Vec<Option<u16>>,
    texts: Vec<Option<&'static str>>,
    until: Option<usize>,
}

impl Relation {
    fn new(oid: u32, columns: Vec<String>, catalog: &Catalog) -> Self {
        let table = catalog.tables.get(&oid).cloned();
        let named = |c: &String| {
            let t = table.as_ref()?;
            TEXTS.iter().find(|x| x.0 == t.name)?.1.iter().find(|x| *x == c).copied()
        };
        Relation {
            things: columns.iter().map(|c| table.as_ref()?.column(c)).collect(),
            texts: columns.iter().map(named).collect(),
            until: table.as_ref().and_then(|t| t.until.as_ref()).and_then(|u| columns.iter().position(|c| c == u)),
            table,
            columns,
        }
    }

    fn row(&self, op: Op, b: &mut Bytes) -> Option<Row> {
        let table = self.table.clone()?;
        let mut row = Row { table, op, things: SmallVec::new(), texts: SmallVec::new(), until: None };
        for i in 0..b.get_u16() as usize {
            if b.get_u8() != b't' {
                continue;
            }
            let len = b.get_u32() as usize;
            let value = b.split_to(len);
            let value = std::str::from_utf8(&value).unwrap_or("");
            if let Some(Some(n)) = self.things.get(i) {
                // Not an array: those of `between_us` never change, and nothing follows them.
                if let Ok(id) = value.parse() {
                    row.things.push((*n, id));
                }
            } else if let Some(Some(name)) = self.texts.get(i) {
                row.texts.push((name, value.into()));
            } else if self.until == Some(i) {
                row.until = moment(value);
            }
        }
        Some(row)
    }
}

/// A time as the log has it, in the time zone of the database, in microseconds since 1970.
pub fn moment(value: &str) -> Option<i64> {
    sqlx::types::chrono::DateTime::parse_from_str(value, "%Y-%m-%d %H:%M:%S%.f%#z").ok().map(|t| t.timestamp_micros())
}

fn cstr(b: &mut Bytes) -> String {
    let end = b.iter().position(|c| *c == 0).unwrap_or(b.len());
    let s = String::from_utf8_lossy(&b.split_to(end)).into_owned();
    b.advance(1.min(b.len()));
    s
}

/// Follows the log for as long as the receiver is there. When the connection to it is lost, what was committed until
/// it's back is missed.
///
/// Postgres only gives out its log from a new place once every transaction that was open has ended, whosever it is. With
/// `keep`, the place outlives this process, and whoever starts next goes on from it without waiting. Until then Postgres
/// keeps the log and the old rows of its catalogs for it, so that's only for where something puts an end to that.
pub async fn follow(
    options: PgConnectOptions,
    db: PgPool,
    keep: Option<bool>,
    catalog: Arc<ArcSwap<Catalog>>,
    to: mpsc::Sender<Wal>,
    ready: tokio::sync::oneshot::Sender<()>,
) {
    let mut ready = Some(ready);
    let mut wait = Duration::from_millis(100);
    let first = std::time::Instant::now();
    while !to.is_closed() {
        let began = std::time::Instant::now();
        if let Err(e) = stream(&options, &db, keep, &catalog, &to, &mut ready).await {
            tracing::warn!("lost the log: {e}");
            // Whoever starts this is waiting, and hears that it's no use when `ready` is dropped.
            if ready.is_some() && first.elapsed() > Duration::from_secs(30) {
                return;
            }
        }
        if began.elapsed() > Duration::from_secs(10) {
            wait = Duration::from_millis(100);
        }
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(Duration::from_secs(5));
    }
}

fn config(o: &PgConnectOptions, slot: &str) -> ReplicationConfig {
    // What sqlx makes of the address, given back, so that it's read in one way.
    let url = sqlx::ConnectOptions::to_url_lossy(o);
    let password = url.password().map(percent_decode).unwrap_or_default();
    let host = o.get_socket().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| o.get_host().to_owned());
    let database = o.get_database().unwrap_or(o.get_username());
    ReplicationConfig::new(host, o.get_username(), password, database, slot, "world")
        .with_port(o.get_port())
        .with_tls(match o.get_ssl_mode() {
            PgSslMode::Disable | PgSslMode::Allow | PgSslMode::Prefer => TlsConfig::disabled(),
            PgSslMode::Require => TlsConfig::require(),
            PgSslMode::VerifyCa => TlsConfig::verify_ca(None),
            _ => TlsConfig::verify_full(None),
        })
        .with_application_name("world-server log")
        .with_status_interval(Duration::from_secs(1))
}

fn percent_decode(s: &str) -> String {
    let (mut out, mut b) = (vec![], s.bytes());
    while let Some(c) = b.next() {
        if c == b'%' {
            let hex = [b.next().unwrap_or(b'0'), b.next().unwrap_or(b'0')];
            out.push(u8::from_str_radix(std::str::from_utf8(&hex).unwrap_or("0"), 16).unwrap_or(b'?'));
        } else {
            out.push(c);
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Whether somebody who never comes back to a slot costs only so much.
const BOUNDED: &str =
    "select current_setting('max_slot_wal_keep_size') <> '-1' or coalesce(current_setting('idle_replication_slot_timeout', true), '0') <> '0'";
/// Slots of servers that aren't there, whose log is.
const FREE: &str = "select slot_name::text from pg_replication_slots where slot_name like 'world\\_%' and plugin = 'pgoutput' and database = current_database()
  and not temporary and not active and wal_status <> 'lost' and invalidation_reason is null order by confirmed_flush_lsn desc";

/// Deletes slots that nobody has gone on from for an hour, or that Postgres has given up.
pub async fn sweep(db: &PgPool) -> sqlx::Result<()> {
    let mut t = db.begin().await?;
    // The login may follow the log, and not the role it acts as.
    sqlx::query("set local role none").execute(&mut *t).await?;
    sqlx::query(
        "select pg_drop_replication_slot(slot_name) from pg_replication_slots where slot_name like 'world\\_%' and database = current_database()
           and not temporary and not active and (wal_status = 'lost' or invalidation_reason is not null or inactive_since < now() - interval '1 hour')",
    )
    .execute(&mut *t)
    .await?;
    t.commit().await
}

async fn begin(options: &PgConnectOptions, db: &PgPool, keep: Option<bool>) -> Result<ReplicationClient, Error> {
    let keep = match keep {
        Some(k) => k,
        None => sqlx::query_scalar(BOUNDED).fetch_one(db).await?,
    };
    if keep {
        let now: String = sqlx::query_scalar("select pg_current_wal_flush_lsn()::text").fetch_one(db).await?;
        for slot in sqlx::query_scalar::<_, String>(FREE).fetch_all(db).await? {
            let mut log = ReplicationClient::connect_gated(config(options, &slot).with_start_lsn(Lsn::from_u64(crate::db::parse_lsn(&now)))).await?;
            log.start().await?;
            match log.wait_started().await {
                Ok(_) => return Ok(log),
                // Another was first, or it's of no use after all.
                Err(e) => tracing::debug!("{slot}: {e}"),
            }
        }
    }
    let slot = format!("world_{}", uuid::Uuid::new_v4().simple());
    let mut log = ReplicationClient::connect_gated(config(options, &slot)).await?;
    log.simple_query(&format!("select pg_create_logical_replication_slot('{slot}', 'pgoutput', {})", !keep)).await?;
    log.start().await?;
    log.wait_started().await?;
    Ok(log)
}

async fn stream(
    options: &PgConnectOptions,
    db: &PgPool,
    keep: Option<bool>,
    catalog: &ArcSwap<Catalog>,
    to: &mpsc::Sender<Wal>,
    ready: &mut Option<tokio::sync::oneshot::Sender<()>>,
) -> Result<(), Error> {
    let mut log = begin(options, db, keep).await?;
    // What `catalog` has can be later than what the log has come to. This is what was last passed on.
    let mut known = Arc::new(Catalog::read(db).await?);
    known.clone().renew(catalog);
    match ready.take() {
        Some(r) => drop(r.send(())),
        None => to.send(Wal::Missed).await?,
    }

    let mut relations: FxHashMap<u32, Relation> = FxHashMap::default();
    let mut did: Option<Did> = None;
    // The tables that this transaction made other ones of, as far as it says; None if none of it is about that.
    let mut shaped: Option<Vec<u32>> = None;
    while let Some(event) = log.recv().await? {
        match event {
            ReplicationEvent::Begin { xid, .. } => did = Some(Did { xid, end: 0, rows: vec![] }),
            ReplicationEvent::Commit { end_lsn, .. } => {
                log.update_applied_lsn(end_lsn);
                if let (Some(mut tables), Some(d)) = (shaped.take(), &mut did) {
                    let now = Catalog::after(catalog, db, d.xid).await?;
                    for (oid, r) in &mut relations {
                        *r = Relation::new(*oid, std::mem::take(&mut r.columns), &now);
                    }
                    for r in &mut d.rows {
                        if let Some(t) = now.tables.get(&r.table.oid) {
                            r.table = t.clone();
                        }
                    }
                    tables.extend(now.changed_since(&known));
                    tables.sort_unstable();
                    tables.dedup();
                    // Rows of these from before it are told of again after this.
                    let tables = tables.iter().filter(|t| known.tables.contains_key(t)).filter_map(|t| now.tables.get(t));
                    d.rows.extend(tables.map(|t| Row { table: t.clone(), op: Op::Reshaped, things: SmallVec::new(), texts: SmallVec::new(), until: None }));
                    known = now;
                }
                if let Some(mut d) = did.take() {
                    d.end = end_lsn.as_u64();
                    to.send(Wal::Did(d)).await?;
                }
            }
            ReplicationEvent::KeepAlive { wal_end, .. } => {
                if did.is_none() {
                    log.update_applied_lsn(Lsn::from_u64(wal_end.as_u64()));
                    to.send(Wal::Upto(wal_end.as_u64())).await?;
                }
            }
            ReplicationEvent::XLogData { data: mut b, .. } => {
                let what = b.get_u8();
                if what == b'R' {
                    let oid = b.get_u32();
                    let _schema = cstr(&mut b);
                    let _name = cstr(&mut b);
                    b.advance(1);
                    let columns = (0..b.get_u16())
                        .map(|_| {
                            b.advance(1);
                            let name = cstr(&mut b);
                            b.advance(8);
                            name
                        })
                        .collect();
                    // A table that's new, or that this transaction has just changed.
                    if let Some(d) = did.as_ref().filter(|_| shaped.is_some() || !catalog.load().tables.contains_key(&oid)) {
                        Catalog::after(catalog, db, d.xid).await?;
                    }
                    relations.insert(oid, Relation::new(oid, columns, &catalog.load()));
                    continue;
                }
                if what == b'T' {
                    // Nothing here truncates. If someone did by hand, everything has to be looked at again.
                    to.send(Wal::Missed).await?;
                }
                if !matches!(what, b'I' | b'U' | b'D') {
                    continue;
                }
                let (Some(d), Some(r)) = (&mut did, relations.get(&b.get_u32())) else { continue };

                let mut before = None;
                if what == b'U' && b[0] != b'N' {
                    b.advance(1);
                    before = r.row(Op::Gone, &mut b);
                }
                b.advance(1);
                let op = match what {
                    b'I' => Op::New,
                    b'U' => Op::Changed,
                    _ => Op::Gone,
                };
                let row = r.row(op, &mut b);
                if let Some(r) = row.as_ref().filter(|r| &*r.table.name == "shaped" && op == Op::New) {
                    shaped.get_or_insert_default().extend(r.text("tbl").and_then(|t| t.parse::<u32>().ok()).filter(|t| *t != 0));
                }
                // A changed row that names other things than before is one gone and one new.
                if let (Some(old), Some(new)) = (before, &row)
                    && old.things.iter().any(|t| !new.things.contains(t))
                {
                    d.rows.push(old);
                }
                d.rows.extend(row);
            }
            _ => {}
        }
    }
    Ok(())
}
