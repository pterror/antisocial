use clap::Parser;
use world_server::accounts::{invites, keepers};
use world_server::config::{self, Config};
use world_server::db;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// The server of a world
#[derive(Parser)]
enum Command {
    /// Bring the database's tables up to date. Needs a login that owns them
    Migrate {
        #[arg(long, env = "DATABASE_URL", hide_env_values = true)]
        database_url: String,
    },
    /// Let people in
    Serve(Box<Config>),
    /// Print a link that makes whoever opens it the owner, while there is none. It takes the place of any before it
    SetupLink {
        #[command(flatten)]
        at: At,
    },
    /// Print a link that lets people sign up
    Invite {
        #[command(flatten)]
        at: At,
        /// How many may use it
        #[arg(long, default_value_t = 1)]
        uses: i32,
        /// How many days it works
        #[arg(long, default_value_t = 7.0)]
        days: f64,
    },
}

#[derive(clap::Args)]
struct At {
    /// The database, as the server's own login
    #[arg(long, env = "DATABASE_URL", hide_env_values = true)]
    database_url: String,
    /// Where people reach the server
    #[arg(long, env = "ORIGIN")]
    origin: String,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into())).init();
    match Command::parse() {
        Command::Migrate { database_url } => db::migrate(&database_url).await,
        Command::SetupLink { at } => {
            let db = db::pool(db::options(&at.database_url)?, 1, None);
            let link = keepers::setup_link(&db, &config::origin(&at.origin)?).await?;
            println!("{}", link.ok_or("there is an owner already")?);
            Ok(())
        }
        Command::Invite { at, uses, days } => {
            let db = db::pool(db::options(&at.database_url)?, 1, None);
            let token = invites::mint(&mut *db.acquire().await?, None, days * 86400.0, uses).await.map_err(|no| no.1)?.1;
            println!("{}", invites::address(&config::origin(&at.origin)?, &token));
            Ok(())
        }
        Command::Serve(config) => {
            if config.dev_sign_in() {
                tracing::warn!("anybody who reaches this can be anybody (--dev-sign-in)");
            }
            let running = world_server::start(*config).await?;
            tracing::info!("listening on http://{}, for {}", running.addr, running.world.origin);
            if let Some(link) = keepers::setup_link(&running.world.reads, &running.world.origin).await? {
                tracing::info!("there is no owner yet; whoever opens this becomes it: {link}");
            }
            let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
            tokio::select! {
                r = tokio::signal::ctrl_c() => r?,
                _ = term.recv() => {}
                _ = running.world.stop.cancelled() => {}
            }
            let broke = running.world.stop.is_cancelled();
            running.stop().await;
            if broke { Err("a part of the server ended".into()) } else { Ok(()) }
        }
    }
}
