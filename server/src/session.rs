//! Who is signed in. A session is a random word the client keeps; the database has only its hash. It ends when its
//! row does, which the log tells every server, so whoever is connected by it is let go at once.

use crate::World;
use axum::http::{HeaderMap, HeaderValue, header};
use axum_extra::extract::cookie::CookieJar;
use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use rand::TryRngCore;
use sha2::{Digest, Sha256};
use uuid::Uuid;

pub const COOKIE: &str = "session";

#[derive(Clone, Debug)]
pub struct Session {
    pub account: Uuid,
    pub token: Vec<u8>,
    /// How long it still lasts, in seconds.
    pub left: f64,
}

pub fn token(headers: &HeaderMap) -> Option<String> {
    let bearer = headers.get(header::AUTHORIZATION).and_then(|h| h.to_str().ok()).and_then(|h| h.strip_prefix("Bearer "));
    bearer.map(str::to_owned).or_else(|| Some(CookieJar::from_headers(headers).get(COOKIE)?.value().to_owned()))
}

pub async fn new(world: &World, account: Uuid) -> sqlx::Result<String> {
    let mut random = [0u8; 32];
    rand::rngs::OsRng.try_fill_bytes(&mut random).map_err(|e| sqlx::Error::Protocol(format!("no randomness: {e}")))?;
    let token = BASE64_URL_SAFE_NO_PAD.encode(random);
    sqlx::query("insert into server.session (token, account, until) values ($1, $2, now() + make_interval(days => $3))")
        .bind(&Sha256::digest(&token)[..])
        .bind(account)
        .bind(world.config.session_days)
        .execute(&world.reads)
        .await?;
    Ok(token)
}

pub async fn find(world: &World, headers: &HeaderMap) -> sqlx::Result<Option<Session>> {
    let Some(token) = token(headers) else { return Ok(None) };
    let token = Sha256::digest(&token).to_vec();
    let found: Option<(Uuid, f64)> =
        sqlx::query_as("select account, extract(epoch from until - now())::float8 from server.session where token = $1 and until > now()")
            .bind(&token)
            .fetch_optional(&world.reads)
            .await?;
    Ok(found.map(|(account, left)| Session { account, token, left }))
}

pub fn cookie(world: &World, token: &str, days: i32) -> HeaderValue {
    let secure = if world.config.https { "; Secure" } else { "" };
    let age = i64::from(days) * 86400;
    HeaderValue::from_str(&format!("{COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={age}{secure}")).expect("a token is plain letters")
}
