//! Being anybody, for working on the app. It isn't in a release build at all, has to be asked for, and the server
//! refuses to start with it on an address that others can reach.

use super::Part;
use crate::World;
use crate::live::Fault;
use crate::session;
use axum::extract::{Query, State};
use axum::http::header;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;
use uuid::Uuid;

pub struct Dev;

impl Part for Dev {
    fn name(&self) -> &'static str {
        "dev"
    }
    fn outside(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new().route("/sign-in/dev", post(sign_in))
    }
}

#[derive(Deserialize)]
struct How {
    /// Wants the token itself, to send as `Authorization: Bearer`.
    #[serde(default)]
    token: bool,
}
#[derive(Deserialize)]
struct Who {
    account: Option<Uuid>,
}

async fn sign_in(State(world): State<Arc<World>>, Query(how): Query<How>, Json(who): Json<Who>) -> Result<Response, Fault> {
    let mut t = world.reads.begin().await?;
    let account = who.account.unwrap_or_else(Uuid::now_v7);
    sqlx::query("insert into account values ($1) on conflict do nothing").bind(account).execute(&mut *t).await?;
    let token = session::new(&mut t, &world, account, None).await?;
    t.commit().await?;
    if how.token {
        return Ok(Json(json!({"account": account, "token": token})).into_response());
    }
    Ok(([(header::SET_COOKIE, session::cookie(&world, &token))], Json(json!({"account": account}))).into_response())
}
