//! What happens because time passes: acts put off until later, rankings, rights that end, and servers that died.

use crate::World;
use crate::catalog::Table;
use crate::wal::{Op, Row, TEXTS};
use crate::{hub, now};
use rustc_hash::FxHashSet;
use serde_json::Value;
use sqlx::postgres::PgConnectOptions;
use sqlx::{ConnectOptions, Connection, PgConnection, Row as _};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Notify, mpsc};
use tokio::time::{sleep, timeout};

pub struct Clock {
    /// Something in `later` changed.
    pub later: Notify,
    /// Something waits in `rank_due`.
    pub rank: Notify,
    /// Rows that end at a time.
    pub until: mpsc::UnboundedSender<(i64, Row)>,
    pub lease: tokio::task::AbortHandle,
}
impl Clock {
    pub fn new(until: mpsc::UnboundedSender<(i64, Row)>, lease: tokio::task::AbortHandle) -> Self {
        Clock { later: Notify::new(), rank: Notify::new(), until, lease }
    }
}

fn seconds(s: f64) -> Duration {
    Duration::from_secs_f64(s.clamp(0.0, 86400.0))
}

/// Does what's due when it is. Several of these, of one server or more, may wake for the same: the database gives each
/// act to one, and one that takes long doesn't hold up the rest.
pub async fn later(world: Arc<World>) {
    let db = crate::db::pool((*world.reads.connect_options()).clone(), 1, None);
    loop {
        let next = async {
            // What one did can be what others wait for. Each call is a portion of its own, as long as `bound` says.
            while sqlx::query_scalar::<_, i32>("select run_later()").fetch_one(&db).await? > 0 {}
            // What's due and still there is being done by another, who may die of it.
            sqlx::query_scalar::<_, Option<f64>>(
                "select least((select extract(epoch from min(at) - clock_timestamp()) from later where at > now()), (select 5 from later where at <= now() limit 1))::float8",
            )
            .fetch_one(&world.reads)
            .await
        };
        let wait = match next.await {
            Ok(None) => Duration::from_secs(86400),
            Ok(Some(s)) => seconds(s),
            Err(e) => {
                tracing::warn!("doing what was put off: {e}");
                Duration::from_secs(5)
            }
        };
        let _ = timeout(wait, world.clock.later.notified()).await;
    }
}

pub async fn rank(world: Arc<World>) {
    let db = crate::db::pool((*world.reads.connect_options()).clone(), 1, None);
    loop {
        match sqlx::query_scalar::<_, i32>("select rank_again()").fetch_one(&db).await {
            Ok(n) if n > 0 => continue,
            Ok(_) => world.clock.rank.notified().await,
            Err(e) => tracing::warn!("ranking: {e}"),
        }
        // What's popular changes many times in this, and is ranked once.
        sleep(world.config.rank_every).await;
    }
}

/// Holds the code that others added to its limits: how long it runs, or how much room it takes. On a connection of its
/// own, so that nothing can keep it waiting. How often this is done is how far past a limit it can get.
pub async fn mind(world: Arc<World>, what: &'static str, every: Duration) {
    let db = crate::db::pool((*world.reads.connect_options()).clone(), 1, None);
    let sql = format!("select {what}()");
    let mut each = tokio::time::interval(every);
    each.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        each.tick().await;
        match crate::db::sql(&sql).fetch_one(&db).await {
            Ok(r) if r.get::<i32, _>(0) > 0 => tracing::info!("{what}: {}", r.get::<i32, _>(0)),
            Ok(_) => {}
            Err(e) => tracing::error!("{what}: {e}"),
        }
    }
}

/// Deletes what a place says is kept only for so long.
pub async fn forget(world: Arc<World>) {
    loop {
        match sqlx::query_scalar::<_, bool>("select forget_old()").fetch_one(&world.reads).await {
            Ok(false) => continue,
            Ok(true) => {}
            Err(e) => tracing::warn!("forgetting what's old: {e}"),
        }
        sleep(world.config.forget_every).await;
    }
}

/// Passes on the moment at which a row stops counting, as if it had changed then.
pub async fn until(world: Arc<World>, mut rows: mpsc::UnboundedReceiver<(i64, Row)>) {
    let ahead = world.config.look_ahead;
    let mut soon: BTreeMap<i64, Vec<Row>> = BTreeMap::new();
    let mut look = tokio::time::interval(ahead);
    loop {
        let wait = soon.first_key_value().map(|f| Duration::from_micros((f.0 - now::micros()).max(0) as u64));
        tokio::select! {
            Some((at, mut row)) = rows.recv() => {
                // The hub gives it back when it has an end.
                row.until = None;
                if at < now::micros() + 2 * ahead.as_micros() as i64 {
                    soon.entry(at).or_default().push(row);
                }
            }
            _ = look.tick() => {
                let catalog = world.catalog.load_full();
                for t in catalog.tables.values().filter(|t| t.until.is_some()) {
                    match ending(&world, t, ahead * 2).await {
                        Ok(rows) => rows.into_iter().for_each(|(at, row)| soon.entry(at).or_default().push(row)),
                        Err(e) => tracing::warn!("looking for what ends in {}: {e}", t.name),
                    }
                }
            }
            _ = sleep(wait.unwrap_or_default()), if wait.is_some() => {
                // By the database's clock, which is the one that rules go by.
                let late: f64 = sqlx::query_scalar("select extract(epoch from clock_timestamp())::float8").fetch_one(&world.reads).await.unwrap_or(0.0);
                let late = (late * 1e6) as i64;
                let first = *soon.first_key_value().expect("it was waited for").0;
                if first >= late {
                    sleep(Duration::from_micros((first - late) as u64 + 100).min(Duration::from_secs(1))).await;
                    continue;
                }
                let over = std::mem::take(&mut soon);
                let mut rows = vec![];
                for (at, r) in over {
                    if at < late { rows.extend(r) } else { soon.insert(at, r); }
                }
                let _ = world.hub.send(hub::Cmd::Rows(rows)).await;
            }
        }
    }
}

async fn ending(world: &World, t: &Arc<Table>, within: Duration) -> sqlx::Result<Vec<(i64, Row)>> {
    let name = t.name.split('.').map(quoted).collect::<Vec<_>>().join(".");
    let until = quoted(t.until.as_deref().unwrap_or("until"));
    let sql = format!(
        "select (extract(epoch from x.{until}) * 1000000)::bigint, to_jsonb(x) from {name} x where x.{until} > now() and x.{until} <= now() + make_interval(secs => $1)"
    );
    let rows = crate::db::sql(&sql).bind(within.as_secs_f64()).fetch_all(&world.reads).await?;
    let texts = TEXTS.iter().find(|x| x.0 == t.name).map_or(&[][..], |x| x.1);
    Ok(rows
        .into_iter()
        .map(|r| {
            let v: Value = r.get(1);
            let things = t.things.iter().filter_map(|(c, n)| Some((*n, v[c].as_i64()?))).collect();
            let texts = texts.iter().filter_map(|c| Some((*c, v[*c].as_str()?.into()))).collect();
            (r.get(0), Row { table: t.clone(), op: Op::Changed, things, texts, until: None })
        })
        .collect())
}
fn quoted(s: &str) -> String {
    format!("\"{}\"", s.replace('"', "\"\""))
}

/// Shows that this server is alive, by a lock that Postgres lets go of when its connection ends. What it wrote down about
/// who is here counts only as long.
pub struct Lease;
impl Lease {
    pub async fn take(
        options: &PgConnectOptions,
        server: &Arc<str>,
        alone: bool,
        now: mpsc::UnboundedSender<now::Cmd>,
    ) -> Result<tokio::task::JoinHandle<()>, crate::Error> {
        let mut db = Self::hold(options, server, alone).await?;
        let (options, server) = (options.clone(), server.clone());
        Ok(tokio::spawn(async move {
            loop {
                while let Ok(Ok(())) = timeout(Duration::from_secs(10), db.ping()).await {
                    sleep(Duration::from_secs(1)).await;
                }
                loop {
                    match Self::hold(&options, &server, alone).await {
                        Ok(c) => {
                            db = c;
                            break;
                        }
                        Err(e) => tracing::error!("can't show Postgres that this server is alive: {e}"),
                    }
                    sleep(Duration::from_secs(1)).await;
                }
                // Another may have cleared up after this one, or Postgres itself was gone.
                let _ = now.send(now::Cmd::Rewrite);
            }
        }))
    }

    async fn hold(options: &PgConnectOptions, server: &str, alone: bool) -> Result<PgConnection, crate::Error> {
        let mut db = options.connect().await?;
        // One that can't hear others has to be the only one.
        let shared = if alone { "pg_try_advisory_lock" } else { "pg_try_advisory_lock_shared" };
        let sql = format!("select {shared}(hashtextextended('world-server', 0))");
        let mut tries = 0;
        while !crate::db::sql(&sql).fetch_one(&mut db).await?.get::<bool, _>(0) {
            tries += 1;
            if tries > 50 {
                return Err("another server has this database open. For several, give every one of them the same --nats".into());
            }
            sleep(Duration::from_millis(100)).await;
        }
        sqlx::query("select pg_advisory_lock(hashtextextended($1, 1))").bind(server).execute(&mut db).await?;
        Ok(db)
    }
}

/// Clears up after servers that died, and what's too old to matter.
pub async fn sweep(world: Arc<World>) {
    let mut n = 0u64;
    let hour = (3600.0 / world.config.sweep_every.as_secs_f64()).max(1.0) as u64;
    loop {
        if let Err(e) = dead(&world).await {
            tracing::warn!("looking for servers that died: {e}");
        }
        // Those that others are about to settle are left to them.
        if let Err(e) = crate::text::left_behind(&world, if n == 0 { Duration::ZERO } else { Duration::from_secs(60) }).await {
            tracing::warn!("looking for texts to settle: {e}");
        }
        if n.is_multiple_of(hour) {
            let old = async {
                sqlx::query("delete from done where at < now() - make_interval(days => $1)").bind(world.config.request_days).execute(&world.reads).await?;
                crate::wal::sweep(&world.reads).await?;
                while sqlx::query_scalar::<_, i64>("select ranks_unasked(make_interval(days => $1))")
                    .bind(world.config.rank_days)
                    .fetch_one(&world.reads)
                    .await?
                    > 0
                {}
                crate::signin::sweep(&world).await
            };
            if let Err(e) = old.await {
                tracing::warn!("clearing up: {e}");
            }
        }
        n += 1;
        sleep(world.config.sweep_every).await;
    }
}

async fn dead(world: &World) -> sqlx::Result<()> {
    let others: Vec<String> =
        sqlx::query_scalar("select distinct server from connection where server <> $1").bind(&*world.server).fetch_all(&world.reads).await?;
    for server in others {
        let mut t = world.reads.begin().await?;
        let gone: bool = sqlx::query_scalar("select pg_try_advisory_xact_lock(hashtextextended($1, 1))").bind(&server).fetch_one(&mut *t).await?;
        if !gone {
            continue;
        }
        tracing::info!("server {server} is gone");
        let were: Vec<(i64, i64)> =
            sqlx::query_as("delete from here h using connection c where c.id = h.connection and c.server = $1 returning h.place, h.person")
                .bind(&server)
                .fetch_all(&mut *t)
                .await?;
        sqlx::query("delete from connection where server = $1").bind(&server).execute(&mut *t).await?;
        t.commit().await?;
        now::died(world, &server).await;
        for (place, person) in were.into_iter().collect::<FxHashSet<_>>() {
            now::told(world, &world.hub, place, person, false).await;
        }
    }
    Ok(())
}
