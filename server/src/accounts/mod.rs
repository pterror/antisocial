//! Accounts: who may have one, what's signed in to it, and who runs the server. `signin` has the ways in; nothing here
//! knows which there are.
//!
//! - One credential for browsers and programs alike: a session's token, as the cookie or as `Authorization: Bearer`.
//! - Cross-site requests (OWASP CSRF Prevention Cheat Sheet): one that the cookie authenticates, which a browser
//!   attaches by itself, must carry this server's own `Origin`; none may carry another's; each needs a JSON body; and
//!   SameSite=Lax is a second layer. A browser never attaches a bearer token, so one can't be forged with it.
//! - Answers that could say whether an account exists don't.

pub mod enter;
pub mod invites;
pub mod keepers;
pub mod lifetimes;
pub mod limits;
pub mod programs;

use crate::World;
use crate::acts;
use crate::live::from_here;
use crate::session::{self, Session};
use axum::extract::rejection::JsonRejection;
use axum::extract::{ConnectInfo, FromRequest, FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::middleware::{Next, from_fn_with_state};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use limits::Limit;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;

/// What a request about an account is refused with, in words for whoever reads the page that made it.
#[derive(Debug)]
pub struct No(pub StatusCode, pub String);

pub fn no<T>(why: impl Into<String>) -> Result<T, No> {
    Err(No(StatusCode::BAD_REQUEST, why.into()))
}
pub fn may_not<T>(why: impl Into<String>) -> Result<T, No> {
    Err(No(StatusCode::FORBIDDEN, why.into()))
}
pub const NOT_RECOGNIZED: &str = "not recognized";

impl IntoResponse for No {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"ok": false, "reason": self.1}))).into_response()
    }
}
impl From<sqlx::Error> for No {
    fn from(e: sqlx::Error) -> Self {
        let f = crate::live::Fault::from(acts::refusal(e));
        No(f.0, f.2)
    }
}

pub fn ok() -> Json<Value> {
    Json(json!({"ok": true}))
}

/// Who asks: by which session, if any, and from where.
pub struct Asker {
    pub session: Option<Session>,
    pub client: String,
}
impl Asker {
    pub fn session(&self) -> Result<&Session, No> {
        self.session.as_ref().ok_or(No(StatusCode::UNAUTHORIZED, "not signed in".into()))
    }
}
impl FromRequestParts<Arc<World>> for Asker {
    type Rejection = No;
    async fn from_request_parts(parts: &mut Parts, world: &Arc<World>) -> Result<Self, No> {
        Ok(Asker { session: session::find(world, &parts.headers).await?, client: client(world, parts) })
    }
}

fn client(world: &World, parts: &Parts) -> String {
    // The last hop is the one our own proxy added; whoever asked can have written any before it.
    let told = || parts.headers.get_all("x-forwarded-for").iter().next_back()?.to_str().ok()?.rsplit(',').next()?.trim().parse().ok();
    let peer = || parts.extensions.get::<ConnectInfo<SocketAddr>>().map(|a| a.0.ip());
    world.config.trust_proxy.then(told).flatten().or_else(peer).map_or_else(String::new, limits::client)
}

/// The JSON a request carries.
pub struct Body<T>(pub T);
impl<T: DeserializeOwned> FromRequest<Arc<World>> for Body<T> {
    type Rejection = No;
    async fn from_request(r: Request, world: &Arc<World>) -> Result<Self, No> {
        match Json::from_request(r, world).await {
            Ok(Json(b)) => Ok(Body(b)),
            Err(JsonRejection::JsonDataError(e)) => no(e.body_text()),
            Err(JsonRejection::JsonSyntaxError(_)) => no("bad JSON"),
            Err(e) => Err(No(e.status(), e.body_text())),
        }
    }
}

const REQUESTS: Limit = Limit { what: "account", burst: 30, every: Duration::from_secs(2) };

/// Whether a request may do something as whoever its credential names.
pub fn own_site(world: &World, headers: &HeaderMap) -> bool {
    from_here(world, headers) && (headers.contains_key(header::ORIGIN) || !session::by_cookie(headers))
}

async fn guard(State(world): State<Arc<World>>, request: Request, next: Next) -> Response {
    let refused = |status, why: &str| (status, Json(json!({"error": why}))).into_response();
    let mut answer = if request.method() == Method::POST {
        let json = request.headers().get(header::CONTENT_TYPE).is_some_and(|t| t.as_bytes().starts_with(b"application/json"));
        let (parts, body) = request.into_parts();
        if !json || !own_site(&world, &parts.headers) {
            refused(StatusCode::FORBIDDEN, "cross-site request refused")
        } else {
            match limits::take(&world, &REQUESTS, &client(&world, &parts)).await {
                Ok(true) => next.run(Request::from_parts(parts, body)).await,
                Ok(false) => ([(header::RETRY_AFTER, "2")], refused(StatusCode::TOO_MANY_REQUESTS, "too many requests")).into_response(),
                Err(e) => No::from(e).into_response(),
            }
        }
    } else {
        next.run(request).await
    };
    answer.headers_mut().insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-store"));
    answer
}

pub fn router(world: &Arc<World>) -> Router<Arc<World>> {
    let own = Router::new()
        .route("/me", get(me))
        .route("/unlink", post(unlink))
        .route("/sign-out", post(sign_out))
        .route("/sign-out-everywhere", post(sign_out_everywhere))
        .merge(invites::routes())
        .merge(keepers::routes())
        .merge(programs::routes());
    let api = world
        .parts
        .iter()
        .fold(own, |r, p| r.merge(p.clone().api()))
        .fallback(async || (StatusCode::NOT_FOUND, Json(json!({"error": "not found"}))))
        .method_not_allowed_fallback(async || (StatusCode::METHOD_NOT_ALLOWED, Json(json!({"error": "POST only"}))))
        .layer(from_fn_with_state(world.clone(), guard));
    Router::new().nest("/account/api", api)
}

/// What the account's pages show: what anyone may know of how to sign in here, and whoever is signed in of themselves.
async fn me(State(world): State<Arc<World>>, asker: Asker) -> Result<Json<Value>, No> {
    let policy = keepers::policy(&world).await?;
    let mut all = json!({"signedIn": asker.session.is_some(), "signups": policy.signups});
    let said = all.as_object_mut().expect("it is one");
    for p in world.parts.iter() {
        said.append(&mut p.offers(&world).await?);
    }
    let Some(s) = &asker.session else { return Ok(Json(all)) };
    let people: Vec<(Uuid, Option<String>)> =
        sqlx::query_as("select t.key, n.name from server.people_of($1) p (id) join thing t using (id) left join named n on n.thing = t.id order by t.id")
            .bind(&s.token)
            .fetch_all(&world.reads)
            .await?;
    let (way, expires): (Option<Uuid>, i64) =
        sqlx::query_as("select way, server.ms(until) from server.session where token = $1").bind(&s.token).fetch_one(&world.reads).await?;
    let may = keepers::standing(&world, s).await?;
    said.insert("owner".into(), json!(may.owner));
    said.insert("admin".into(), json!(may.admin));
    said.insert("mayInvite".into(), json!(may.invites(&policy)));
    said.insert("beings".into(), json!(people.iter().map(|p| p.0).collect::<Vec<_>>()));
    said.insert("names".into(), people.iter().map(|p| p.1.clone().unwrap_or_else(|| p.0.to_string())).collect::<Vec<_>>().into());
    said.insert("methods".into(), if s.limited { json!([]) } else { ways(&world, s.account).await? });
    said.insert("session".into(), json!({"method": way, "expires": expires}));
    Ok(Json(all))
}

/// The ways into an account, each with what its module says of it.
async fn ways(world: &World, account: Uuid) -> Result<Value, No> {
    let mut all: Vec<Value> = sqlx::query_scalar(
        "select jsonb_build_object('id', id, 'kind', kind, 'added', server.ms(added_at)) from server.way where account = $1 order by added_at, id",
    )
    .bind(account)
    .fetch_all(&world.reads)
    .await?;
    for p in world.parts.iter() {
        let Some(sql) = p.details() else { continue };
        if !all.iter().any(|w| w["kind"] == p.name()) {
            continue;
        }
        let found: Vec<(Uuid, Value)> = sqlx::query_as(sql).bind(account).fetch_all(&world.reads).await?;
        for (way, more) in found {
            if let (Some(w), Value::Object(more)) = (all.iter_mut().find(|w| w["id"] == json!(way)), more) {
                w.as_object_mut().expect("it is one").extend(more);
            }
        }
    }
    Ok(all.into())
}

#[derive(Deserialize)]
struct Way {
    method: Uuid,
}

async fn unlink(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Way>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    enter::may_change_ways(s)?;
    let mut t = world.reads.begin().await?;
    // All of them are locked, so that two can't each see the other's as the one that's left.
    let ways: Vec<Uuid> = sqlx::query_scalar("select id from server.way where account = $1 order by id for update").bind(s.account).fetch_all(&mut *t).await?;
    if !ways.contains(&b.method) {
        return Err(No(StatusCode::NOT_FOUND, "this account has no such way to sign in".into()));
    }
    if ways.len() == 1 {
        return no("an account keeps at least one way to sign in");
    }
    sqlx::query("delete from server.way where id = $1").bind(b.method).execute(&mut *t).await?;
    t.commit().await?;
    Ok(ok())
}

async fn sign_out(State(world): State<Arc<World>>, asker: Asker) -> Result<Response, No> {
    if let Some(s) = &asker.session {
        sqlx::query("delete from server.session where token = $1").bind(&s.token).execute(&world.reads).await?;
    }
    Ok(([(header::SET_COOKIE, session::no_cookie(&world))], ok()).into_response())
}

async fn sign_out_everywhere(State(world): State<Arc<World>>, asker: Asker) -> Result<Response, No> {
    let s = asker.session()?;
    if s.limited {
        return may_not("a token limited to some beings can't sign the account out");
    }
    sqlx::query("delete from server.signed_in where account = $1").bind(s.account).execute(&world.reads).await?;
    Ok(([(header::SET_COOKIE, session::no_cookie(&world))], ok()).into_response())
}
