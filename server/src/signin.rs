//! Ways to sign in, and whatever else an account can do here that stands by itself. This is where they plug in: each
//! is a module in `signin/` with its own options, tables, routes and settings, and a line in each of the three lists
//! below. They don't know of each other, and nothing else in the server knows which there are.

pub mod apps;
#[cfg(debug_assertions)]
mod dev;
pub mod device_key;
pub mod email;
pub mod oidc;
pub mod passkey;
pub mod recovery;

use crate::World;
use crate::accounts::No;
use crate::accounts::keepers::Change;
use crate::config::Config;
use axum::routing::get;
use axum::{Json, Router};
use futures_util::FutureExt;
use futures_util::future::{BoxFuture, ready};
use serde_json::{Map, Value, json};
use std::sync::Arc;

/// What whoever runs the server can set of each.
#[derive(clap::Args, Clone, Debug)]
pub struct Options {
    #[command(flatten)]
    pub email: email::EmailOptions,
    #[command(flatten)]
    pub oidc: oidc::OidcOptions,
    #[command(flatten)]
    pub apps: apps::AppOptions,
}

pub fn parts(config: &Config) -> Result<Vec<Arc<dyn Part>>, crate::Error> {
    #[allow(unused_mut)]
    let mut parts: Vec<Arc<dyn Part>> = vec![
        Arc::new(passkey::Passkeys::new(config)),
        Arc::new(device_key::DeviceKeys),
        Arc::new(recovery::Recovery),
        Arc::new(email::Email::new(config)?),
        Arc::new(oidc::Oidc::new(config)?),
        Arc::new(apps::Apps::new(config)?),
    ];
    #[cfg(debug_assertions)]
    if config.dev_sign_in() {
        parts.push(Arc::new(dev::Dev));
    }
    Ok(parts)
}

pub type Said<'a, T> = BoxFuture<'a, Result<T, No>>;
fn nothing<'a, T: Default + Send + 'a>() -> Said<'a, T> {
    ready(Ok(T::default())).boxed()
}

/// One of them. A way into an account proves whose it is and then calls `accounts::enter`; the `kind` it gives there
/// is its name here.
pub trait Part: Send + Sync {
    fn name(&self) -> &'static str;
    /// Whether it's a way to sign in, to be listed as one.
    fn way(&self) -> bool {
        true
    }
    /// Routes under `/account/api`, which take JSON from our own pages and from programs, only so often each.
    fn api(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new()
    }
    /// Routes with addresses of their own, which nothing looks at first.
    fn outside(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new()
    }
    /// What anyone may know about it before signing in, for the sign-in page.
    fn offers<'a>(&'a self, _: &'a World) -> Said<'a, Map<String, Value>> {
        nothing()
    }
    /// SQL that gives, of the account `$1`, the id of each way of this kind and an object with what its owner is shown of it.
    fn details(&self) -> Option<&'static str> {
        None
    }
    /// What the settings page shows of it. Secrets never are: only whether there is one.
    fn settings<'a>(&'a self, _: &'a World) -> Said<'a, Map<String, Value>> {
        nothing()
    }
    /// Makes a change to its settings and says what came of it; `None` if the change isn't about it.
    fn change<'a>(&'a self, _: &'a World, _: &'a Change) -> Said<'a, Option<Map<String, Value>>> {
        nothing()
    }
    /// Its tables whose rows are of no use after their `until`.
    fn passing(&self) -> &'static [&'static str] {
        &[]
    }
}

pub fn router(world: &World) -> Router<Arc<World>> {
    let names = json!({"ways": world.parts.iter().filter(|p| p.way()).map(|p| p.name()).collect::<Vec<_>>()});
    let all = Router::new().route("/sign-in", get(async move || Json(names)));
    world.parts.iter().fold(all, |r, p| r.merge(p.clone().outside()))
}

/// Clears away what's of no use anymore.
pub async fn sweep(world: &World) -> sqlx::Result<()> {
    sqlx::query("delete from server.session where until < now()").execute(&world.reads).await?;
    sqlx::query("delete from server.tried where whole_at < now()").execute(&world.reads).await?;
    for table in world.parts.iter().flat_map(|p| p.passing()) {
        crate::db::sql(&format!("delete from {table} where until < now()")).execute(&world.reads).await?;
    }
    Ok(())
}
