//! Keys that a device made for itself and doesn't give away: it signs what it's asked with one, and that's signing in.

use super::Part;
use crate::World;
use crate::accounts::enter::{self, How};
use crate::accounts::{Asker, Body, NOT_RECOGNIZED, No, lifetimes, no, ok};
use crate::session::secret;
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Json, Router};
use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use p256::ecdsa::signature::Verifier;
use p256::ecdsa::{Signature, VerifyingKey};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;

pub struct DeviceKeys;

impl Part for DeviceKeys {
    fn name(&self) -> &'static str {
        "device-key"
    }
    fn api(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new().route("/device-key/challenge", post(challenge)).route("/device-key", post(sign_in))
    }
    fn passing(&self) -> &'static [&'static str] {
        &["server.device_key_asked"]
    }
}

async fn challenge(State(world): State<Arc<World>>) -> Result<Json<Value>, No> {
    let challenge = secret();
    sqlx::query("insert into server.device_key_asked values ($1, now() + make_interval(secs => $2))")
        .bind(&challenge)
        .bind(lifetimes::CHALLENGE.as_secs_f64())
        .execute(&world.reads)
        .await?;
    Ok(Json(json!({"challenge": challenge})))
}

/// A public key as browsers export it (RFC 7517), of P-256.
#[derive(Deserialize)]
struct Jwk {
    kty: String,
    crv: String,
    x: String,
    y: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Signed {
    public_key: Jwk,
    challenge: String,
    /// r and s, 32 bytes each, as Web Crypto gives them.
    signature: String,
    #[serde(flatten)]
    how: How,
}

/// What a device signs, so that a signature for one server is of no use to another.
pub fn words(origin: &str, challenge: &str) -> String {
    format!("antisocial device key v1\n{origin}\n{challenge}")
}

fn prove(origin: &str, s: &Signed) -> Option<Vec<u8>> {
    let bytes = |s: &str| BASE64_URL_SAFE_NO_PAD.decode(s).ok();
    let (x, y) = (bytes(&s.public_key.x)?, bytes(&s.public_key.y)?);
    if s.public_key.kty != "EC" || s.public_key.crv != "P-256" || x.len() != 32 || y.len() != 32 {
        return None;
    }
    let key = VerifyingKey::from_sec1_bytes(&[&[4], &x[..], &y[..]].concat()).ok()?;
    let signature = Signature::from_slice(&bytes(&s.signature)?).ok()?;
    key.verify(words(origin, &s.challenge).as_bytes(), &signature).ok()?;
    Some(key.to_sec1_point(true).as_bytes().to_vec())
}

async fn sign_in(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Signed>) -> Result<Response, No> {
    // Gone whatever comes of it, so that nothing is signed for twice.
    let asked = sqlx::query("delete from server.device_key_asked where challenge = $1 and until > now()").bind(&b.challenge).execute(&world.reads).await?;
    let Some(key) = (asked.rows_affected() > 0).then(|| prove(&world.origin, &b)).flatten() else { return no(NOT_RECOGNIZED) };
    let keep = |way| sqlx::query("insert into server.device_key values ($1, $2)").bind(way).bind(&key);
    if b.how.link {
        enter::link(&world, asker.session()?, "device-key", keep).await?;
        return Ok(ok().into_response());
    }
    let known = sqlx::query_scalar("select way from server.device_key where public_key = $1").bind(&key).fetch_optional(&world.reads).await?;
    Ok(enter::enter(&world, known, b.how.signup.as_ref(), "device-key", keep).await?.answer(&world, b.how.bearer))
}
