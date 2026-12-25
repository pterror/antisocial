//! Passkeys (WebAuthn Level 3), through `webauthn-rs`.
//!
//! - One has to be discoverable and to verify whoever uses it, so a passkey alone signs in, with no name to type and
//!   so nothing to find out by typing names.
//! - No attestation is asked for, and the authenticator's make isn't kept.
//! - Each challenge is taken once and soon, whatever comes of it. Origin and RP ID have to be this server's. A counter
//!   that doesn't move on, if it was ever more than zero, is refused as the sign of a copy (§6.1.1).

use super::Part;
use crate::World;
use crate::accounts::enter::{self, How};
use crate::accounts::{Asker, Body, NOT_RECOGNIZED, No, lifetimes, no, ok};
use crate::config::Config;
use axum::extract::State;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Extension, Json, Router};
use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::sync::Arc;
use uuid::Uuid;
use webauthn_rs::prelude::*;
use webauthn_rs_proto::{ResidentKeyRequirement, UserVerificationPolicy};

pub struct Passkeys {
    /// What the server is called where an authenticator shows it.
    name: String,
}

impl Passkeys {
    pub fn new(config: &Config) -> Self {
        Passkeys { name: config.name.clone() }
    }

    fn rp(&self, world: &World) -> Result<Webauthn, No> {
        let made = Url::parse(&world.origin).ok().and_then(|o| WebauthnBuilder::new(o.host_str()?, &o).ok()?.rp_name(&self.name).build().ok());
        made.map_or_else(|| no("passkeys need the server to have an address with a name (ORIGIN)"), Ok)
    }
}

impl Part for Passkeys {
    fn name(&self) -> &'static str {
        "passkey"
    }
    fn api(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new()
            .route("/passkey/register-options", post(register_options))
            .route("/passkey/register", post(register))
            .route("/passkey/options", post(options))
            .route("/passkey", post(sign_in))
            .layer(Extension(self))
    }
    fn details(&self) -> Option<&'static str> {
        Some("select p.way, jsonb_build_object('backedUp', p.backed_up) from server.passkey p join server.way w on w.id = p.way where w.account = $1")
    }
    fn passing(&self) -> &'static [&'static str] {
        &["server.passkey_asked"]
    }
}

async fn asked(world: &World, challenge: &[u8], registers: bool, state: impl serde::Serialize) -> Result<(), No> {
    sqlx::query("insert into server.passkey_asked values ($1, $2, $3, now() + make_interval(secs => $4))")
        .bind(challenge)
        .bind(registers)
        .bind(json!(state))
        .bind(lifetimes::CHALLENGE.as_secs_f64())
        .execute(&world.reads)
        .await?;
    Ok(())
}

/// What was asked, going by the challenge that the answer says it's to. It can't be answered again.
async fn was_asked<T: DeserializeOwned>(world: &World, client_data: &[u8], registers: bool) -> Result<T, No> {
    #[derive(Deserialize)]
    struct Client {
        challenge: String,
    }
    let challenge = serde_json::from_slice(client_data).ok().and_then(|c: Client| BASE64_URL_SAFE_NO_PAD.decode(c.challenge).ok()).unwrap_or_default();
    let state: Option<Value> = sqlx::query_scalar("delete from server.passkey_asked where challenge = $1 and registers = $2 and until > now() returning state")
        .bind(challenge)
        .bind(registers)
        .fetch_optional(&world.reads)
        .await?;
    state.and_then(|s| serde_json::from_value(s).ok()).map_or_else(|| no("ceremony unknown, used or expired"), Ok)
}

#[derive(Deserialize)]
struct Name {
    name: Option<String>,
}

async fn register_options(
    State(world): State<Arc<World>>,
    Extension(me): Extension<Arc<Passkeys>>,
    asker: Asker,
    Body(b): Body<Name>,
) -> Result<Json<Value>, No> {
    // Of the same account, so that one authenticator doesn't get two.
    let have: Vec<Vec<u8>> = match &asker.session {
        Some(s) => {
            sqlx::query_scalar("select p.credential from server.passkey p join server.way w on w.id = p.way where w.account = $1")
                .bind(s.account)
                .fetch_all(&world.reads)
                .await?
        }
        None => vec![],
    };
    let name = b.name.filter(|n| !n.is_empty()).unwrap_or_else(|| "account".into());
    // The id is only for the authenticator to tell its passkeys apart. Ours comes with the credential.
    let (mut options, state) =
        me.rp(&world)?.start_passkey_registration(Uuid::new_v4(), &name, &name, Some(have)).or_else(|e| no(format!("a passkey can't be made: {e}")))?;
    if let Some(s) = &mut options.public_key.authenticator_selection {
        s.resident_key = Some(ResidentKeyRequirement::Required);
        s.require_resident_key = true;
    }
    asked(&world, &options.public_key.challenge, true, state).await?;
    Ok(Json(json!(options.public_key)))
}

#[derive(Deserialize)]
struct Registers {
    response: RegisterPublicKeyCredential,
    #[serde(flatten)]
    how: How,
}

async fn register(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Passkeys>>, asker: Asker, Body(b): Body<Registers>) -> Result<Response, No> {
    let state: PasskeyRegistration = was_asked(&world, &b.response.response.client_data_json, true).await?;
    let made = me.rp(&world)?.finish_passkey_registration(&b.response, &state).or_else(|e| no(format!("passkey not verified: {e}")))?;
    let made: Credential = made.into();
    let keep = |way| {
        sqlx::query("insert into server.passkey (way, credential, public_key, counter, backup_eligible, backed_up) values ($1, $2, $3, $4, $5, $6)")
            .bind(way)
            .bind(made.cred_id.to_vec())
            .bind(json!(made.cred))
            .bind(i64::from(made.counter))
            .bind(made.backup_eligible)
            .bind(made.backup_state)
    };
    if b.how.link {
        enter::link(&world, asker.session()?, "passkey", keep).await?;
        return Ok(ok().into_response());
    }
    let Some(new) = &b.how.signup else { return no("sign up needs a name") };
    Ok(enter::sign_up(&world, new, "passkey", keep).await?.answer(&world, b.how.bearer))
}

async fn options(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Passkeys>>) -> Result<Json<Value>, No> {
    let (options, state) = me.rp(&world)?.start_discoverable_authentication().or_else(|e| no(format!("passkeys can't be asked for: {e}")))?;
    asked(&world, &options.public_key.challenge, false, state).await?;
    Ok(Json(json!(options.public_key)))
}

#[derive(Deserialize)]
struct SignsIn {
    response: PublicKeyCredential,
    #[serde(default)]
    bearer: bool,
}

#[derive(sqlx::FromRow)]
struct Kept {
    way: Uuid,
    credential: Vec<u8>,
    public_key: Value,
    counter: i64,
    backup_eligible: bool,
    backed_up: bool,
}

async fn sign_in(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Passkeys>>, Body(b): Body<SignsIn>) -> Result<Response, No> {
    let state: DiscoverableAuthentication = was_asked(&world, &b.response.response.client_data_json, false).await?;
    let mut t = world.reads.begin().await?;
    // Locked, so that of two answers made with one count only the first is good.
    let kept: Option<Kept> =
        sqlx::query_as("select * from server.passkey where credential = $1 for update").bind(&b.response.raw_id).fetch_optional(&mut *t).await?;
    let Some(kept) = kept else { return no(NOT_RECOGNIZED) };
    let credential = Credential {
        cred_id: kept.credential,
        cred: serde_json::from_value(kept.public_key).or_else(|_| no(NOT_RECOGNIZED))?,
        counter: kept.counter as u32,
        transports: None,
        user_verified: true,
        backup_eligible: kept.backup_eligible,
        backup_state: kept.backed_up,
        registration_policy: UserVerificationPolicy::Required,
        extensions: Default::default(),
        attestation: Default::default(),
        attestation_format: AttestationFormat::None,
    };
    let Ok(r) = me.rp(&world)?.finish_discoverable_authentication_v2(&b.response, state, &credential) else { return no(NOT_RECOGNIZED) };
    sqlx::query("update server.passkey set counter = $2, backed_up = $3 where way = $1")
        .bind(kept.way)
        .bind(i64::from(r.counter()))
        .bind(r.backup_state())
        .execute(&mut *t)
        .await?;
    t.commit().await?;
    Ok(enter::sign_in(&world, kept.way).await?.answer(&world, b.bearer))
}
