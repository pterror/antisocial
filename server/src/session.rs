//! Who is signed in. A session is a random word the client keeps; the database has only its hash. It ends when its
//! row does, which the log tells every server, so whoever is connected by it is let go at once.

use crate::World;
use crate::accounts::lifetimes::FRESH;
use axum::http::{HeaderMap, HeaderValue, header};
use axum_extra::extract::cookie::CookieJar;
use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use rand::TryRngCore;
use sha2::{Digest, Sha256};
use sqlx::PgConnection;
use uuid::Uuid;

pub const COOKIE: &str = "session";

#[derive(Clone, Debug, sqlx::FromRow)]
pub struct Session {
    pub account: Uuid,
    pub token: Vec<u8>,
    /// How long it still lasts, in seconds.
    pub left: f64,
    /// Whether somebody showed only just now that the account is theirs.
    pub fresh: bool,
    /// Acts only as some of the account's people, so it has no say over the account itself.
    pub limited: bool,
    /// Has the account's say over the server, if it has any.
    pub governs: bool,
}

/// A random word that nobody can guess: 256 bits.
pub fn secret() -> String {
    let mut random = [0u8; 32];
    rand::rngs::OsRng.try_fill_bytes(&mut random).expect("the system gives randomness");
    BASE64_URL_SAFE_NO_PAD.encode(random)
}
/// What's kept of one.
pub fn hash(secret: &str) -> Vec<u8> {
    Sha256::digest(secret).to_vec()
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    let (scheme, token) = headers.get(header::AUTHORIZATION)?.to_str().ok()?.split_once(' ')?;
    scheme.eq_ignore_ascii_case("bearer").then(|| token.trim())
}
pub fn token(headers: &HeaderMap) -> Option<String> {
    bearer(headers).map(str::to_owned).or_else(|| Some(CookieJar::from_headers(headers).get(COOKIE)?.value().to_owned()))
}
/// Whether it's the browser that says who this is, of itself, whichever page made it ask.
pub fn by_cookie(headers: &HeaderMap) -> bool {
    bearer(headers).is_none() && CookieJar::from_headers(headers).get(COOKIE).is_some()
}

/// Signs somebody in with the way they showed the account is theirs, if they did.
pub async fn new(db: &mut PgConnection, world: &World, account: Uuid, way: Option<Uuid>) -> sqlx::Result<String> {
    let token = secret();
    // The row is locked, so that signing out everywhere comes before this or after it and never in between.
    sqlx::query(
        "with s as (insert into server.signed_in values ($2) on conflict (account) do update set account = excluded.account)
         insert into server.session (token, account, way, until) values ($1, $2, $3, now() + make_interval(days => $4))",
    )
    .bind(hash(&token))
    .bind(account)
    .bind(way)
    .bind(world.config.session_days)
    .execute(db)
    .await?;
    Ok(token)
}

pub async fn find(world: &World, headers: &HeaderMap) -> sqlx::Result<Option<Session>> {
    let Some(token) = token(headers) else { return Ok(None) };
    by_hash(world, &hash(&token)).await
}
pub async fn by_hash(world: &World, hash: &[u8]) -> sqlx::Result<Option<Session>> {
    sqlx::query_as(
        "select s.account, s.token, extract(epoch from s.until - now())::float8 as left, s.proved_at > now() - make_interval(secs => $2) as fresh,
           coalesce(p.limited, false) as limited, coalesce(p.governs, true) as governs
         from server.session s left join server.program p on p.session = s.token where s.token = $1 and s.until > now()",
    )
    .bind(hash)
    .bind(FRESH.as_secs_f64())
    .fetch_optional(&world.reads)
    .await
}

pub fn cookie(world: &World, token: &str) -> HeaderValue {
    set_cookie(world, COOKIE, token, "/", i64::from(world.config.session_days) * 86400)
}
pub fn no_cookie(world: &World) -> HeaderValue {
    set_cookie(world, COOKIE, "", "/", 0)
}
pub fn set_cookie(world: &World, name: &str, value: &str, path: &str, seconds: i64) -> HeaderValue {
    let secure = if world.origin.starts_with("https:") { "; Secure" } else { "" };
    HeaderValue::from_str(&format!("{name}={value}; Path={path}; HttpOnly; SameSite=Lax; Max-Age={seconds}{secure}")).expect("a token is plain letters")
}
