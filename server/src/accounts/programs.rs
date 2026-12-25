//! Tokens for programs: sessions that somebody made to hand to one, never wider than the session they made it with.

use super::lifetimes::{TOKEN, TOKEN_MOST};
use super::{Asker, Body, No, may_not, no, ok};
use crate::World;
use crate::session::{self, Session};
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use uuid::Uuid;

pub fn routes() -> Router<Arc<World>> {
    Router::new().route("/tokens", post(list)).route("/tokens/make", post(make)).route("/tokens/revoke", post(revoke))
}

#[derive(Deserialize)]
struct Make {
    label: Option<String>,
    /// Whom it may act as; null for everyone the account is or will be.
    beings: Option<Vec<Uuid>>,
    /// In ms.
    lasts: Option<f64>,
    /// With the account's say over the server.
    #[serde(default)]
    admin: bool,
}

async fn make(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Make>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    let lasts = b.lasts.map_or(TOKEN.as_secs_f64(), |l| l / 1000.0);
    if !(lasts > 0.0 && lasts <= TOKEN_MOST.as_secs_f64()) {
        return no("A token lasts more than no time and at most a year.");
    }
    if b.admin && !s.governs {
        return no("This token can't make one with rights over the node.");
    }
    let label = b.label.filter(|l| !l.is_empty()).unwrap_or_else(|| "a program".into()).chars().take(64).collect::<String>();
    let token = session::secret();
    let mut t = world.reads.begin().await?;
    // A program's own session bounds what it makes; somebody's doesn't, or signing in again would be what keeps programs going.
    let expires: Option<i64> = sqlx::query_scalar(
        "insert into server.session (token, account, proved_at, until)
         select $1, s.account, s.proved_at, least(now() + make_interval(secs => $3), case when p.session is not null then s.until end)
         from server.session s left join server.program p on p.session = s.token where s.token = $2 returning server.ms(until)",
    )
    .bind(session::hash(&token))
    .bind(&s.token)
    .bind(lasts)
    .fetch_optional(&mut *t)
    .await?;
    let Some(expires) = expires else { return Err(No(StatusCode::UNAUTHORIZED, "not signed in".into())) };
    let id: Uuid = sqlx::query_scalar("insert into server.program (session, label, limited, governs) values ($1, $2, $3, $4) returning id")
        .bind(session::hash(&token))
        .bind(label)
        .bind(s.limited || b.beings.is_some())
        .bind(b.admin)
        .fetch_one(&mut *t)
        .await?;
    if s.limited || b.beings.is_some() {
        let beings = b.beings.map(|mut b| {
            b.sort();
            b.dedup();
            b
        });
        let given = sqlx::query("insert into server.program_person select $1, p.id from server.people_of($2) p (id) join thing t using (id) where $3::uuid[] is null or t.key = any ($3)")
            .bind(session::hash(&token))
            .bind(&s.token)
            .bind(&beings)
            .execute(&mut *t)
            .await?;
        if beings.is_some_and(|b| b.len() as u64 != given.rows_affected()) {
            return no("A token can act only as beings you can act as here.");
        }
    }
    t.commit().await?;
    Ok(Json(json!({"ok": true, "token": token, "id": id, "expires": expires})))
}

fn whole(s: &Session) -> Result<(), No> {
    if s.limited { may_not("a token limited to some beings can't manage the account's tokens") } else { Ok(()) }
}

async fn list(State(world): State<Arc<World>>, asker: Asker) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    whole(s)?;
    let all: Vec<Value> = sqlx::query_scalar(
        "select jsonb_build_object('id', p.id, 'label', p.label, 'admin', p.governs, 'created', server.ms(s.made_at), 'expires', server.ms(s.until),
           'beings', case when p.limited then (select coalesce(jsonb_agg(t.key order by t.id), '[]') from server.program_person x join thing t on t.id = x.person where x.session = s.token) end)
         from server.program p join server.session s on s.token = p.session where s.account = $1 and s.until > now() order by s.made_at, p.id",
    )
    .bind(s.account)
    .fetch_all(&world.reads)
    .await?;
    Ok(Json(json!({"ok": true, "tokens": all})))
}

#[derive(Deserialize)]
struct Which {
    id: Uuid,
}

async fn revoke(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Which>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    whole(s)?;
    let done = sqlx::query("delete from server.session s using server.program p where p.session = s.token and p.id = $1 and s.account = $2")
        .bind(b.id)
        .bind(s.account)
        .execute(&world.reads)
        .await?;
    if done.rows_affected() == 0 { Err(No(StatusCode::NOT_FOUND, "There's no such token.".into())) } else { Ok(ok()) }
}
