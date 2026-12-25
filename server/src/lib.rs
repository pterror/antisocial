//! The server of a world: a database with the schema in `db/`, and the people connected to it.
//!
//! What clients say and hear is in `PROTOCOL.md`; how it fits together is in `README.md`.

pub mod acts;
pub mod bus;
pub mod catalog;
pub mod clock;
pub mod config;
pub mod db;
pub mod files;
pub mod hub;
pub mod keys;
pub mod live;
pub mod now;
pub mod query;
pub mod session;
pub mod signin;
pub mod text;
pub mod wal;

use arc_swap::ArcSwap;
use config::Config;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

type Error = Box<dyn std::error::Error + Send + Sync>;

/// One database and everything this process keeps for it. Nothing is outside of one, so a process can have several.
pub struct World {
    pub config: Config,
    /// Names this process to others on the same database, for as long as it runs.
    pub server: Arc<str>,
    pub about: db::About,
    pub acts_db: sqlx::PgPool,
    pub reads: sqlx::PgPool,
    /// Turns at `reads` for working out views. Everyone can open theirs at the same moment, as after a restart: that
    /// takes as long as it takes, and leaves some connections to what's quick, such as rights and signing in.
    pub loads: tokio::sync::Semaphore,
    /// The same at `makers_db`, for views that others' code answers.
    pub maker_loads: tokio::sync::Semaphore,
    /// For the code that others added: however long it takes, it takes from nobody else.
    pub makers_db: sqlx::PgPool,
    /// The hub's own, so that it never waits behind what people ask for.
    pub hub_db: sqlx::PgPool,
    pub keys: keys::Keys,
    pub catalog: Arc<ArcSwap<catalog::Catalog>>,
    pub acts: acts::Acts,
    pub texts: text::Texts,
    pub bus: bus::Bus,
    pub now: mpsc::UnboundedSender<now::Cmd>,
    pub hub: mpsc::Sender<hub::Cmd>,
    pub clock: clock::Clock,
    pub stop: CancellationToken,
}

pub struct Running {
    pub addr: SocketAddr,
    pub world: Arc<World>,
    done: tokio::task::JoinHandle<()>,
}

impl Running {
    /// Says goodbye to everyone, who then come back to whatever server is there.
    pub async fn stop(self) {
        self.world.stop.cancel();
        let _ = self.done.await;
        if let Err(e) = sqlx::query("delete from connection where server = $1").bind(&*self.world.server).execute(&self.world.reads).await {
            tracing::warn!("clearing who was here: {e}");
        }
        now::died(&self.world, &self.world.server).await;
        for db in [&self.world.acts_db, &self.world.reads, &self.world.makers_db, &self.world.hub_db] {
            db.close().await;
        }
    }

    /// As if it had crashed: nobody is told, and nothing is cleared up.
    pub fn abandon(self) {
        self.world.clock.lease.abort();
        self.world.stop.cancel();
        self.done.abort();
    }
}

fn most(connections: u32) -> tokio::sync::Semaphore {
    tokio::sync::Semaphore::new((connections as usize * 3 / 4).max(1))
}

pub async fn start(config: Config) -> Result<Running, Error> {
    let options = db::options(&config.database_url)?;
    let reads = db::pool(options.clone(), config.read_connections, None);
    let about = db::check(&reads, &config).await?;
    let server: Arc<str> = uuid::Uuid::new_v4().to_string().into();
    let stop = CancellationToken::new();

    let catalog = Arc::new(ArcSwap::from_pointee(catalog::Catalog::default()));
    let (wal_to, wal) = mpsc::channel(4096);
    let (ready_to, ready) = oneshot::channel();
    let hub_db = db::pool(options.clone(), 4, None);
    let following = tokio::spawn(wal::follow(options.clone(), hub_db.clone(), catalog.clone(), wal_to, ready_to));
    tokio::time::timeout(Duration::from_secs(30), ready).await.map_err(|_| "Postgres doesn't give out its log")??;

    let (now_to, now_cmds) = mpsc::unbounded_channel();
    let (hub_to, hub_cmds) = mpsc::channel(4096);
    let (heard_to, heard) = mpsc::unbounded_channel();
    let bus = bus::Bus::new(config.nats.as_deref(), &about.name, &server, heard_to.clone()).await.map_err(|e| format!("NATS: {e}"))?;
    bus.hear("died").await;
    let (until_to, until) = mpsc::unbounded_channel();
    let lease = clock::Lease::take(&options, &server, bus.alone(), now_to.clone()).await?;

    let world = Arc::new(World {
        server,
        about,
        makers_db: db::pool(options.clone(), config.maker_connections, None),
        acts_db: db::pool(options, config.act_connections, Some(config.act_time)),
        keys: keys::Keys::new(reads.clone(), config.known),
        loads: most(config.read_connections),
        maker_loads: most(config.maker_connections),
        reads,
        hub_db,
        catalog,
        acts: Default::default(),
        texts: text::Texts::new(config.texts),
        bus,
        now: now_to,
        hub: hub_to.clone(),
        clock: clock::Clock::new(until_to, lease.abort_handle()),
        stop: stop.clone(),
        config,
    });
    let listener = tokio::net::TcpListener::bind(world.config.listen).await?;
    let addr = listener.local_addr()?;

    let mut tasks = tokio::task::JoinSet::new();
    tasks.spawn(now::Now::new(world.clone(), now_cmds, heard, hub_to.clone()).run());
    let hub = tasks.spawn(hub::Hub::new(world.clone(), hub_to, wal).run(hub_cmds)).id();
    for _ in 0..world.config.later_connections {
        tasks.spawn(clock::later(world.clone()));
    }
    tasks.spawn(clock::rank(world.clone()));
    tasks.spawn(clock::until(world.clone(), until));
    tasks.spawn(clock::sweep(world.clone()));
    tasks.spawn(clock::forget(world.clone()));
    tasks.spawn(clock::mind(world.clone(), "mind_makers", world.config.mind_every));
    tasks.spawn(clock::mind(world.clone(), "measure_makers", world.config.measure_every));

    use axum::serve::ListenerExt;
    let app = live::router(world.clone());
    let serving = axum::serve(
        listener.tap_io(|io| {
            let _ = io.set_nodelay(true);
        }),
        app,
    );
    let serving = tokio::spawn(async move {
        if let Err(e) = serving.await {
            tracing::error!("listening: {e}");
        }
    });
    let done = tokio::spawn(async move {
        tokio::select! {
            _ = stop.cancelled() => {}
            // None of these end, unless something broke that nothing else can make up for.
            Some(r) = tasks.join_next_with_id() => {
                tracing::error!("a part of the server ended{}: {r:?}", if matches!(&r, Ok((id, _)) if *id == hub) { " (hub)" } else { "" });
                stop.cancel();
            }
        }
        following.abort();
        // Time for connections to say goodbye.
        tokio::time::sleep(Duration::from_millis(100)).await;
        serving.abort();
        lease.abort();
        tasks.shutdown().await;
    });
    Ok(Running { addr, world, done })
}
