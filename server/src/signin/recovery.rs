//! Recovery codes: ten codes of 80 bits, each good once, to write down. They're shown once; what's kept is each keyed
//! under the pepper, so a code finds its account without a name, and a used one finds nothing.

use super::Part;
use crate::World;
use crate::accounts::enter;
use crate::accounts::limits::{self, Limit};
use crate::accounts::{Asker, Body, NOT_RECOGNIZED, No, no};
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use axum::{Json, Router};
use rand::TryRngCore;
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;

const CODES: usize = 10;
const TRIES: Limit = Limit { what: "recovery", burst: 5, every: Duration::from_secs(60) };

pub struct Recovery;

impl Part for Recovery {
    fn name(&self) -> &'static str {
        "recovery"
    }
    fn api(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new().route("/recovery/codes", post(codes)).route("/recovery", post(sign_in))
    }
    fn details(&self) -> Option<&'static str> {
        Some(
            "select w.id, jsonb_build_object('left', (select count(*) from server.recovery_code c where c.way = w.id))
             from server.way w join server.recovery r on r.way = w.id where w.account = $1",
        )
    }
}

/// Crockford's base 32, which has none of the letters that are mistaken for others.
const LETTERS: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

fn new_code() -> String {
    let mut random = [0u8; 16];
    rand::rngs::OsRng.try_fill_bytes(&mut random).expect("the system gives randomness");
    let letters: Vec<char> = random.iter().map(|b| LETTERS[usize::from(b % 32)] as char).collect();
    letters.chunks(4).map(|c| c.iter().collect::<String>()).collect::<Vec<_>>().join("-")
}

/// A code as somebody typed it, as it was made.
fn normal(typed: &str) -> String {
    let fix = |c: char| match c.to_ascii_uppercase() {
        'O' => '0',
        'I' | 'L' => '1',
        c => c,
    };
    typed.chars().filter(|c| !c.is_whitespace() && *c != '-').map(fix).collect()
}

fn kept(world: &World, code: &str) -> Vec<u8> {
    world.keyed(&format!("recovery\n{}", normal(code)))
}

/// New codes, in place of any there were.
async fn codes(State(world): State<Arc<World>>, asker: Asker) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    enter::may_change_ways(s)?;
    let codes: Vec<String> = (0..CODES).map(|_| new_code()).collect();
    let kept: Vec<Vec<u8>> = codes.iter().map(|c| kept(&world, c)).collect();
    let mut t = world.reads.begin().await?;
    // The account is locked, so that asking twice at once doesn't leave two sets.
    sqlx::query("select 1 from account where id = $1 for no key update").bind(s.account).execute(&mut *t).await?;
    // The way stays, if there is one, since somebody may be signed in with it to do just this.
    let old: Option<Uuid> = sqlx::query_scalar("update server.way set added_at = now() where account = $1 and kind = 'recovery' returning id")
        .bind(s.account)
        .fetch_optional(&mut *t)
        .await?;
    match old {
        Some(way) => {
            sqlx::query("with gone as (delete from server.recovery_code where way = $1) insert into server.recovery_code select unnest($2::bytea[]), $1")
                .bind(way)
                .bind(&kept)
                .execute(&mut *t)
                .await?;
        }
        None => {
            let keep = |way| {
                sqlx::query("with w as (insert into server.recovery values ($1)) insert into server.recovery_code select unnest($2::bytea[]), $1")
                    .bind(way)
                    .bind(&kept)
            };
            enter::add(&mut t, s.account, "recovery", keep).await?;
        }
    }
    t.commit().await?;
    Ok(Json(json!({"ok": true, "codes": codes})))
}

#[derive(Deserialize)]
struct Code {
    code: String,
    #[serde(default)]
    bearer: bool,
}

async fn sign_in(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Code>) -> Result<Response, No> {
    if !limits::take(&world, &TRIES, &asker.client).await? {
        return Err(No(StatusCode::TOO_MANY_REQUESTS, "too many attempts; wait a minute".into()));
    }
    let way: Option<Uuid> =
        sqlx::query_scalar("delete from server.recovery_code where code = $1 returning way").bind(kept(&world, &b.code)).fetch_optional(&world.reads).await?;
    let Some(way) = way else { return no(NOT_RECOGNIZED) };
    Ok(enter::sign_in(&world, way).await?.answer(&world, b.bearer))
}

#[test]
fn a_code_is_the_same_however_it_is_typed() {
    let code = new_code();
    assert_eq!(code.len(), 19);
    assert_eq!(normal(&code).len(), 16);
    assert_eq!(normal(&format!(" {} ", code.to_lowercase().replace('-', " "))), normal(&code));
    assert_eq!(normal("oil0-1abc"), "01101ABC");
}
