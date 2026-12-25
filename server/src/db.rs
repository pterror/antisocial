use crate::config::Config;
use sqlx::postgres::{PgConnectOptions, PgPool, PgPoolOptions};
use sqlx::{AssertSqlSafe, Row};
use std::borrow::Cow;
use std::str::FromStr;
use std::time::Duration;

/// The world's schema, and this server's own beside it: sessions, and acts that need its file store.
pub async fn migrate(url: &str) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let db = PgPool::connect(url).await?;
    world_db::MIGRATIONS.run(&db).await?;
    let mut mine = sqlx::migrate!("./migrations");
    mine.table_name = Cow::Borrowed("_server_migrations");
    mine.run(&db).await?;
    Ok(())
}

pub fn options(url: &str) -> sqlx::Result<PgConnectOptions> {
    Ok(PgConnectOptions::from_str(url)?
        .application_name("world-server")
        // `world_server` may pass by row security, which is an attribute of the role itself: being in it isn't enough.
        // A plan kept from when a table was nearly empty would go on reading all of it.
        .options([("role", "world_server"), ("timezone", "UTC"), ("jit", "off"), ("enable_seqscan", "off")])
        // Else code of others that catches being canceled goes on for good once the server that would stop it has died,
        // and no server in the whole cluster can start following its log for as long.
        .options([("client_connection_check_interval", "5s")]))
}

pub fn pool(options: PgConnectOptions, size: u32, statement: Option<Duration>) -> PgPool {
    let options = match statement {
        Some(t) => options.options([("statement_timeout", t.as_millis().to_string())]),
        None => options,
    };
    PgPoolOptions::new().max_connections(size).acquire_timeout(Duration::from_secs(30)).connect_lazy_with(options)
}

pub struct About {
    /// How to ask how far the log has come with everything visible in it.
    pub lsn: &'static str,
    /// Names this database among all there are.
    pub name: String,
}

/// Whether this is a database and a login the server can work with.
pub async fn check(db: &PgPool, config: &Config) -> Result<About, Box<dyn std::error::Error + Send + Sync>> {
    let r = sqlx::query(
        "select (select rolsuper from pg_roles where rolname = session_user) as super,
           (select rolreplication from pg_roles where rolname = session_user) as follows,
           current_setting('wal_level') = 'logical' as logical, current_setting('synchronous_commit') as sync,
           (select system_identifier::text from pg_control_system()) || '-' || (select oid from pg_database where datname = current_database()) as name,
           to_regclass('server.session') is not null as mine",
    )
    .fetch_one(db)
    .await?;
    if r.get("super") {
        return Err("the server logs in as a superuser; give it a login of its own (README.md)".into());
    }
    if !r.get::<bool, _>("follows") {
        return Err("the server's login needs the REPLICATION attribute".into());
    }
    if !r.get::<bool, _>("logical") {
        return Err("Postgres needs wal_level = logical".into());
    }
    if !r.get::<bool, _>("mine") {
        return Err("run `world-server migrate` first".into());
    }
    if config.dev_sign_in() && !config.listen.ip().is_loopback() {
        return Err("--dev-sign-in lets anybody be anybody, and works only on a loopback address".into());
    }
    if !config.preview_anyway().is_empty() && !config.dev_sign_in() {
        return Err("--preview-anyway lets previews reach into this network, and works only with --dev-sign-in".into());
    }
    Ok(About {
        // Whatever is visible has been flushed, unless commits don't wait for that. What has been written
        // may be ahead of it by up to `wal_writer_delay`, which there's no need to wait for.
        lsn: if r.get::<String, _>("sync") == "off" { "pg_current_wal_insert_lsn()" } else { "pg_current_wal_flush_lsn()" },
        name: r.get("name"),
    })
}

/// What a statement saw: which transactions, and how far the log had come by then.
#[derive(Clone, Debug, Default)]
pub struct Seen {
    xmin: u64,
    xmax: u64,
    going: Vec<u64>,
    pub lsn: u64,
}

impl Seen {
    pub fn parse(snapshot: &str, lsn: &str) -> Self {
        let mut p = snapshot.split(':');
        let mut n = || p.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let (xmin, xmax) = (n(), n());
        let going = snapshot.rsplit(':').next().unwrap_or("").split(',').filter_map(|s| s.parse().ok()).collect();
        Seen { xmin, xmax, going, lsn: parse_lsn(lsn) }
    }

    /// Whether it is of a later moment than another, or of the same.
    pub fn after(&self, other: &Seen) -> bool {
        (self.xmax, std::cmp::Reverse(self.going.len())) >= (other.xmax, std::cmp::Reverse(other.going.len()))
    }

    /// Whether a transaction's changes were part of it. The log gives the lower half of a transaction's number.
    pub fn has(&self, xid: u32) -> bool {
        // Nearest to xmax: nothing that's still about is two thousand million transactions away.
        let x = self.xmax.wrapping_add((xid.wrapping_sub(self.xmax as u32) as i32) as i64 as u64);
        x < self.xmin || (x < self.xmax && !self.going.contains(&x))
    }
}

pub fn parse_lsn(s: &str) -> u64 {
    s.split_once('/').map_or(0, |(h, l)| u64::from_str_radix(h, 16).unwrap_or(0) << 32 | u64::from_str_radix(l, 16).unwrap_or(0))
}

/// A query put together from this program's own parts and names Postgres gave it.
pub fn sql(s: &str) -> sqlx::query::Query<'_, sqlx::Postgres, sqlx::postgres::PgArguments> {
    sqlx::query(AssertSqlSafe(s.to_owned()))
}

#[test]
fn a_snapshot_knows_what_it_saw() {
    let s = Seen::parse("4294967400:4294967410:4294967402,4294967405", "1/A");
    assert_eq!(s.lsn, (1 << 32) + 10);
    for (xid, saw) in [(100, true), (4294967290, true), (104, true), (106, false), (109, false), (110, true), (114, false), (200, false)] {
        assert_eq!(s.has(xid), saw, "{xid}");
    }
}
