use clap::Parser;
use world_server::config::Config;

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
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();
    match Command::parse() {
        Command::Migrate { database_url } => world_server::db::migrate(&database_url).await,
        Command::Serve(config) => {
            if config.dev_sign_in() {
                tracing::warn!("anybody who reaches this can be anybody (--dev-sign-in)");
            }
            let running = world_server::start(*config).await?;
            tracing::info!("listening on http://{}", running.addr);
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
