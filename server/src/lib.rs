//! The server of a world: a database with the schema in `db/`, and the people connected to it.
//!
//! What clients say and hear is in `PROTOCOL.md`; how it fits together is in `README.md`.

pub mod accounts;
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
pub mod pages;
pub mod preview;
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

pub type Error = Box<dyn std::error::Error + Send + Sync>;

/// One database and everything this process keeps for it. Nothing is outside of one, so a process can have several.
pub struct World {
    pub config: Config,
    /// Names this process to others on the same database, for as long as it runs.
    pub server: Arc<str>,
    pub about: db::About,
    /// Where people reach it, with no slash at the end.
    pub origin: String,
    pepper: String,
    /// What plugs in to its accounts.
    pub parts: Vec<Arc<dyn signin::Part>>,
    pub acts_db: sqlx::PgPool,
    pub reads: sqlx::PgPool,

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
    pub previews: Option<preview::Previews>,
}

impl World {
    /// The HMAC of something under the pepper.
    pub fn keyed(&self, what: &str) -> Vec<u8> {
        use hmac::{Hmac, Mac};
        let mut mac = Hmac::<sha2::Sha256>::new_from_slice(self.pepper.as_bytes()).expect("a key of any length will do");
        mac.update(what.as_bytes());
        mac.finalize().into_bytes().to_vec()
    }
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
        text::settle_all(&self.world).await;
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

pub async fn start(config: Config) -> Result<Running, Error> {
    let parts = signin::parts(&config)?;
    let options = db::options(&config.database_url)?;
    let reads = db::pool(options.clone(), config.read_connections, None);
    let about = db::check(&reads, &config).await?;
    let server: Arc<str> = uuid::Uuid::new_v4().to_string().into();
    let stop = CancellationToken::new();

    let catalog = Arc::new(ArcSwap::from_pointee(catalog::Catalog::default()));
    let (wal_to, wal) = mpsc::channel(4096);
    let (ready_to, mut ready) = oneshot::channel();
    let hub_db = db::pool(options.clone(), 4, None);
    let following = tokio::spawn(wal::follow(options.clone(), hub_db.clone(), config.keep_slot, catalog.clone(), wal_to, ready_to));
    // It begins once whatever was open in Postgres has ended, which can take as long as somebody's import does.
    loop {
        match tokio::time::timeout(Duration::from_secs(10), &mut ready).await {
            Ok(r) => break r.map_err(|_| "Postgres doesn't give out its log")?,
            Err(_) => tracing::warn!("waiting for Postgres's log, which begins once every transaction that's open now has ended"),
        }
    }

    let (now_to, now_cmds) = mpsc::unbounded_channel();
    let (hub_to, hub_cmds) = mpsc::channel(4096);
    let (heard_to, heard) = mpsc::unbounded_channel();
    let bus = bus::Bus::new(config.nats.as_deref(), &about.name, &server, heard_to.clone()).await.map_err(|e| format!("NATS: {e}"))?;
    bus.hear("died").await;
    let (until_to, until) = mpsc::unbounded_channel();
    let lease = clock::Lease::take(&options, &server, bus.alone(), now_to.clone()).await?;

    let pepper = match &config.accounts_pepper {
        Some(p) => p.clone(),
        None => {
            sqlx::query("insert into server.pepper (value) values ($1) on conflict do nothing").bind(session::secret()).execute(&reads).await?;
            sqlx::query_scalar("select value from server.pepper").fetch_one(&reads).await?
        }
    };
    let listener = tokio::net::TcpListener::bind(config.listen).await?;
    let addr = listener.local_addr()?;
    let origin = config.origin.clone().unwrap_or_else(|| format!("http://localhost:{}", addr.port()));

    let world = Arc::new(World {
        server,
        about,
        origin: config::origin(&origin)?,
        pepper,
        parts,
        makers_db: db::pool(options.clone(), config.maker_connections, None),
        acts_db: db::pool(options, config.act_connections, Some(config.act_time)),
        keys: keys::Keys::new(reads.clone(), config.known),
        previews: if config.previews { Some(preview::Previews::new(&config)?) } else { None },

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

    let mut tasks = tokio::task::JoinSet::new();
    tasks.spawn(now::Now::new(world.clone(), now_cmds, heard, hub_to.clone()).run());
    let hub = tasks.spawn(hub::Hub::new(world.clone(), hub_to, wal).run(hub_cmds)).id();
    for _ in 0..world.config.later_connections {
        tasks.spawn(clock::later(world.clone()));
        tasks.spawn(text::settling(world.clone()));
    }
    tasks.spawn(clock::rank(world.clone()));
    tasks.spawn(clock::until(world.clone(), until));
    tasks.spawn(clock::sweep(world.clone()));
    tasks.spawn(clock::forget(world.clone()));
    tasks.spawn(clock::mind(world.clone(), "mind_makers", world.config.mind_every));
    tasks.spawn(clock::mind(world.clone(), "measure_makers", world.config.measure_every));

    use axum::serve::ListenerExt;
    let app = live::router(world.clone()).into_make_service_with_connect_info::<SocketAddr>();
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
