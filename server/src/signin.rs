//! Ways to sign in. This is where they plug in: a way is a few routes that end by calling `signed_in` with the account
//! somebody has proved is theirs, or that `new_account` made. Nothing else in the server knows how anyone did it.

use crate::World;
use crate::live::Fault;
use crate::session;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use uuid::Uuid;

/// Every way there is, by name, with its routes under `/sign-in/`.
fn ways(world: &World) -> Vec<(&'static str, Router<Arc<World>>)> {
    #[allow(unused_mut)]
    let mut ways = vec![];
    #[cfg(debug_assertions)]
    if world.config.dev_sign_in() {
        ways.push(("dev", dev::routes()));
    }
    let _ = world;
    ways
}

pub fn router(world: &World) -> Router<Arc<World>> {
    let ways = ways(world);
    let names: Vec<&str> = ways.iter().map(|w| w.0).collect();
    let names = json!({"ways": names});
    let all = Router::new().route("/sign-in", get(move || async move { Json(names) })).route("/sign-out", post(sign_out));
    ways.into_iter().fold(all, |r, w| r.nest(&format!("/sign-in/{}", w.0), w.1))
}

#[derive(Deserialize, Default)]
pub struct How {
    /// Wants the token itself, to send as `Authorization: Bearer`, since it isn't a browser and has no cookies.
    #[serde(default)]
    pub token: bool,
}

pub async fn signed_in(world: &World, account: Uuid, how: &How) -> Result<Response, Fault> {
    let token = session::new(world, account).await?;
    if how.token {
        return Ok(Json(json!({"account": account, "token": token})).into_response());
    }
    Ok(([(header::SET_COOKIE, session::cookie(world, &token, world.config.session_days))], Json(json!({"account": account}))).into_response())
}

pub async fn new_account(world: &World) -> sqlx::Result<Uuid> {
    sqlx::query_scalar("insert into account default values returning id").fetch_one(&world.reads).await
}

#[derive(Deserialize)]
struct Which {
    /// Every session of the account, and not only this one.
    #[serde(default)]
    everywhere: bool,
}

async fn sign_out(State(world): State<Arc<World>>, Query(which): Query<Which>, headers: HeaderMap) -> Result<Response, Fault> {
    if let Some(s) = session::find(&world, &headers).await? {
        sqlx::query("delete from server.session where token = $1 or ($2 and account = $3)")
            .bind(&s.token)
            .bind(which.everywhere)
            .bind(s.account)
            .execute(&world.reads)
            .await?;
    }
    Ok((StatusCode::OK, [(header::SET_COOKIE, session::cookie(&world, "", 0))], Json(Value::Null)).into_response())
}

/// Being anybody, for working on the app. It isn't in a release build at all, has to be asked for, and the server
/// refuses to start with it on an address that others can reach.
#[cfg(debug_assertions)]
mod dev {
    use super::*;

    #[derive(Deserialize)]
    struct Who {
        account: Option<Uuid>,
    }

    pub fn routes() -> Router<Arc<World>> {
        Router::new().route("/", post(sign_in))
    }

    async fn sign_in(State(world): State<Arc<World>>, Query(how): Query<How>, Json(who): Json<Who>) -> Result<Response, Fault> {
        let account = match who.account {
            Some(a) => {
                sqlx::query("insert into account values ($1) on conflict do nothing").bind(a).execute(&world.reads).await?;
                a
            }
            None => new_account(&world).await?,
        };
        signed_in(&world, account, &how).await
    }
}
