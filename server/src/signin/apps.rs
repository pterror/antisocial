//! Signing in to other apps with an account here: this server as an OpenID provider (OIDC Core 1.0, Discovery 1.0) and
//! OAuth 2.1 authorization server, with the authorization code flow only.
//!
//! - PKCE S256 is asked of every app (OAuth 2.1 §4.1.1). A redirect URI has to be one of the app's exactly, and a bad
//!   app or URI is never redirected to (§4.1.2.1).
//! - A code is taken once and soon. If it's used again, what was given for it ends (§4.1.3). Answers have `iss` (RFC 9207).
//! - Access tokens are random words, kept as hashes. Signing out everywhere ends them. Revoking them is RFC 7009.
//! - `sub` is another for each app (OIDC Core §8.1), so two can't tell that they have the same person. Nothing else is
//!   told about them.
//! - ID tokens are signed with ES256, by keys that take turns: the one in use, the next, and those before until what
//!   they signed has expired are all published.

use super::{Part, Said};
use crate::World;
use crate::accounts::keepers::Change;
use crate::accounts::lifetimes::{APP_CODE, APP_TOKEN, SIGNING_KEY};
use crate::accounts::{Asker, No, no, own_site};
use crate::config::Config;
use crate::session::{hash, secret};
use axum::extract::{RawQuery, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use base64::Engine;
use base64::prelude::{BASE64_STANDARD, BASE64_URL_SAFE_NO_PAD};
use futures_util::FutureExt;
use jsonwebtoken::jwk::{Jwk, ThumbprintHash};
use jsonwebtoken::{Algorithm, EncodingKey, Header};
use p256::elliptic_curve::Generate;
use p256::pkcs8::EncodePrivateKey;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Arc;
use url::Url;
use url::form_urlencoded;
use uuid::Uuid;

#[derive(clap::Args, Clone, Debug)]
pub struct AppOptions {
    /// Apps that people can sign in to with their account here, as a JSON list of {id, name, redirectUris, secret}
    #[arg(long, env = "OIDC_CLIENTS", hide_env_values = true)]
    pub oidc_clients: Option<String>,
}

#[derive(sqlx::FromRow, Clone)]
struct App {
    id: String,
    name: String,
    /// The hash of it; none for an app that can't keep one, in a browser or on a device.
    secret: Option<Vec<u8>>,
    redirects: Vec<String>,
}

pub struct Apps {
    operator: Vec<App>,
}

impl Apps {
    pub fn new(config: &Config) -> Result<Self, crate::Error> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Given {
            id: String,
            name: Option<String>,
            secret: Option<String>,
            redirect_uris: Vec<String>,
        }
        let given = config.signin.apps.oidc_clients.as_deref().filter(|c| !c.is_empty()).unwrap_or("[]");
        let given: Vec<Given> = serde_json::from_str(given).map_err(|e| format!("OIDC_CLIENTS: {e}"))?;
        let app = |g: Given| App { name: g.name.unwrap_or_else(|| g.id.clone()), id: g.id, secret: g.secret.map(|s| hash(&s)), redirects: g.redirect_uris };
        Ok(Apps { operator: given.into_iter().map(app).collect() })
    }

    /// Read each time, so a change holds at once.
    async fn all(&self, world: &World) -> sqlx::Result<Vec<App>> {
        let saved: Vec<App> = sqlx::query_as(
            "select a.id, a.name, a.secret, array(select r.uri from server.app_redirect r where r.app = a.id order by r.uri) as redirects from server.app a order by a.name, a.id",
        )
        .fetch_all(&world.reads)
        .await?;
        Ok(self.operator.iter().cloned().chain(saved.into_iter().filter(|a| !self.is_operators(&a.id))).collect())
    }
    fn is_operators(&self, id: &str) -> bool {
        self.operator.iter().any(|a| a.id == id)
    }
    async fn app(&self, world: &World, id: Option<&str>) -> sqlx::Result<Option<App>> {
        Ok(self.all(world).await?.into_iter().find(|a| Some(&*a.id) == id))
    }

    async fn add(&self, world: &World, c: &Change) -> Result<Map<String, Value>, No> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct New {
            name: String,
            redirect_uris: Vec<String>,
            #[serde(default)]
            confidential: bool,
        }
        let new: New = c.read()?;
        let name = new.name.trim();
        if name.is_empty() {
            return no("Give the app a name; people see it when they're asked to sign in to it.");
        }
        let mut uris: Vec<&str> = new.redirect_uris.iter().map(|u| u.trim()).filter(|u| !u.is_empty()).collect();
        uris.sort_unstable();
        uris.dedup();
        if uris.is_empty() {
            return no("An app needs at least one redirect URI.");
        }
        if let Some(bad) = uris.iter().find(|u| Url::parse(u).is_err()) {
            return no(format!("\"{bad}\" isn't a URL."));
        }
        let id = Uuid::new_v4().simple().to_string();
        let shown = new.confidential.then(secret);
        sqlx::query("with a as (insert into server.app values ($1, $2, $3)) insert into server.app_redirect select $1, unnest($4::text[])")
            .bind(&id)
            .bind(name)
            .bind(shown.as_deref().map(hash))
            .bind(&uris)
            .execute(&world.reads)
            .await?;
        let mut said = Map::from_iter([("id".to_owned(), Value::from(id))]);
        if let Some(s) = shown {
            // The only time it's told.
            said.insert("secret".into(), s.into());
        }
        Ok(said)
    }
}

impl Part for Apps {
    fn name(&self) -> &'static str {
        "apps"
    }
    fn way(&self) -> bool {
        false
    }
    fn outside(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new()
            .route("/.well-known/openid-configuration", get(about))
            .route("/oauth/jwks", get(jwks))
            .route("/oauth/authorize", get(ask).post(decide))
            .route("/oauth/token", post(token))
            .route("/oauth/userinfo", get(userinfo).post(userinfo))
            .route("/oauth/revoke", post(revoke))
            .layer(Extension(self))
    }
    fn settings<'a>(&'a self, world: &'a World) -> Said<'a, Map<String, Value>> {
        async move {
            let shown = |a: App| {
                json!({"id": a.id, "name": a.name, "redirectUris": a.redirects, "confidential": a.secret.is_some(), "env": self.is_operators(&a.id).then_some("OIDC_CLIENTS")})
            };
            let all: Vec<Value> = self.all(world).await?.into_iter().map(shown).collect();
            Ok(Map::from_iter([("clients".into(), all.into())]))
        }
        .boxed()
    }
    fn change<'a>(&'a self, world: &'a World, c: &'a Change) -> Said<'a, Option<Map<String, Value>>> {
        async move {
            match (c.verb, &*c.what) {
                ("add", "client") => self.add(world, c).await.map(Some),
                ("remove", "client") => {
                    let id: String = c.read()?;
                    if self.is_operators(&id) {
                        return no(format!("The app \"{id}\" is set by the operator (OIDC_CLIENTS)."));
                    }
                    let mut t = world.reads.begin().await?;
                    for sql in
                        ["delete from server.app_code where app = $1", "delete from server.app_token where app = $1", "delete from server.app where id = $1"]
                    {
                        sqlx::query(sql).bind(&id).execute(&mut *t).await?;
                    }
                    t.commit().await?;
                    Ok(Some(Map::new()))
                }
                _ => Ok(None),
            }
        }
        .boxed()
    }
    fn passing(&self) -> &'static [&'static str] {
        &["server.app_code", "server.app_token"]
    }
}

struct Key {
    id: String,
    signs: EncodingKey,
    public: Value,
    now: bool,
}

/// The keys to publish, after giving the next one its turn if it's time.
async fn keys(world: &World) -> Result<Vec<Key>, No> {
    let read = "select id, key, began_at is not null and ended_at is null as now from server.signing_key where ended_at is null or ended_at > now() - make_interval(secs => $1) order by began_at nulls last";
    let good = "select count(*) = 2 from server.signing_key where ended_at is null and (began_at is null or began_at > now() - make_interval(secs => $1))";
    let good: bool = sqlx::query_scalar(good).bind(SIGNING_KEY.as_secs_f64()).fetch_one(&world.reads).await?;
    if !good {
        turn(world).await?;
    }
    let rows: Vec<(String, Vec<u8>, bool)> = sqlx::query_as(read).bind(APP_TOKEN.as_secs_f64()).fetch_all(&world.reads).await?;
    rows.into_iter()
        .map(|(id, key, now)| {
            let (signs, mut public) = pair(&key)?;
            for (k, v) in [("use", "sig"), ("alg", "ES256"), ("kid", &*id)] {
                public[k] = v.into();
            }
            Ok(Key { id, signs, public, now })
        })
        .collect()
}

fn broken(e: impl std::fmt::Display) -> No {
    tracing::error!("signing for apps: {e}");
    No(StatusCode::SERVICE_UNAVAILABLE, "this didn't work; it may later".into())
}

fn pair(pkcs8: &[u8]) -> Result<(EncodingKey, Value), No> {
    let signs = EncodingKey::from_ec_der(pkcs8);
    let public = Jwk::from_encoding_key(&signs, Algorithm::ES256).map_err(broken)?;
    Ok((signs, json!(public)))
}

async fn turn(world: &World) -> Result<(), No> {
    let mut t = world.reads.begin().await?;
    // One server at a time, and whoever waited finds it done.
    sqlx::query("select pg_advisory_xact_lock(hashtextextended('server.signing_key', 0))").execute(&mut *t).await?;
    let make = async |t: &mut sqlx::PgConnection| -> Result<(), No> {
        let key = p256::SecretKey::generate().to_pkcs8_der().map_err(broken)?;
        let public = Jwk::from_encoding_key(&EncodingKey::from_ec_der(key.as_bytes()), Algorithm::ES256).map_err(broken)?;
        let id = public.thumbprint(ThumbprintHash::SHA256).map_err(broken)?;
        // The next, unless there is one.
        sqlx::query("insert into server.signing_key (id, key) select $1, $2 where not exists (select 1 from server.signing_key where began_at is null)")
            .bind(id)
            .bind(key.as_bytes())
            .execute(t)
            .await?;
        Ok(())
    };
    make(&mut t).await?;
    sqlx::query("update server.signing_key set ended_at = now() where ended_at is null and began_at <= now() - make_interval(secs => $1)")
        .bind(SIGNING_KEY.as_secs_f64())
        .execute(&mut *t)
        .await?;
    sqlx::query("update server.signing_key set began_at = now() where began_at is null and not exists (select 1 from server.signing_key where began_at is not null and ended_at is null)")
        .execute(&mut *t)
        .await?;
    make(&mut t).await?;
    sqlx::query("delete from server.signing_key where ended_at < now() - make_interval(secs => $1)").bind(APP_TOKEN.as_secs_f64()).execute(&mut *t).await?;
    Ok(t.commit().await?)
}

async fn about(State(world): State<Arc<World>>) -> Json<Value> {
    let i = &world.origin;
    Json(json!({
        "issuer": i,
        "authorization_endpoint": format!("{i}/oauth/authorize"),
        "token_endpoint": format!("{i}/oauth/token"),
        "userinfo_endpoint": format!("{i}/oauth/userinfo"),
        "jwks_uri": format!("{i}/oauth/jwks"),
        "revocation_endpoint": format!("{i}/oauth/revoke"),
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code"],
        "subject_types_supported": ["pairwise"],
        "id_token_signing_alg_values_supported": ["ES256"],
        "scopes_supported": ["openid"],
        "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post", "none"],
        "code_challenge_methods_supported": ["S256"],
        "authorization_response_iss_parameter_supported": true,
        "claims_supported": ["sub", "iss", "aud", "exp", "iat", "auth_time", "nonce"],
    }))
}

async fn jwks(State(world): State<Arc<World>>) -> Result<Json<Value>, No> {
    let keys: Vec<Value> = keys(&world).await?.into_iter().map(|k| k.public).collect();
    Ok(Json(json!({"keys": keys})))
}

type Params = HashMap<String, String>;
fn params(form: &str) -> Params {
    form_urlencoded::parse(form.as_bytes()).into_owned().collect()
}

/// A request that's in order, before anyone is asked.
struct Wants {
    app: App,
    redirect: String,
    state: Option<String>,
    nonce: Option<String>,
    challenge: String,
}

fn back(world: &World, redirect: &str, state: Option<&str>, more: (&str, &str)) -> Response {
    let Ok(mut to) = Url::parse(redirect) else { return refused(StatusCode::BAD_REQUEST, "invalid_request", "redirect_uri isn't a URL") };
    to.query_pairs_mut().append_pair(more.0, more.1).extend_pairs(state.map(|s| ("state", s))).append_pair("iss", &world.origin);
    (StatusCode::SEE_OTHER, [(header::LOCATION, to.as_str()), (header::CACHE_CONTROL, "no-store")]).into_response()
}

fn refused(status: StatusCode, error: &str, why: &str) -> Response {
    (status, [(header::CACHE_CONTROL, "no-store")], Json(json!({"error": error, "error_description": why}))).into_response()
}

async fn wants(world: &World, me: &Apps, q: &Params) -> Result<Wants, Response> {
    let app = me.app(world, q.get("client_id").map(|s| &**s)).await.map_err(|e| No::from(e).into_response())?;
    let Some(app) = app else { return Err(refused(StatusCode::BAD_REQUEST, "invalid_request", "unknown client")) };
    let Some(redirect) = q.get("redirect_uri").filter(|u| app.redirects.contains(u)).cloned() else {
        return Err(refused(StatusCode::BAD_REQUEST, "invalid_request", "redirect_uri isn't registered for this client"));
    };
    let state = q.get("state").cloned();
    let error = |e: &str| Err(back(world, &redirect, state.as_deref(), ("error", e)));
    if q.get("response_type").is_none_or(|t| t != "code") {
        return error("unsupported_response_type");
    }
    if !q.get("scope").is_some_and(|s| s.split(' ').any(|s| s == "openid")) {
        return error("invalid_scope");
    }
    let s256 = q.get("code_challenge_method").is_some_and(|m| m == "S256");
    let Some(challenge) = q.get("code_challenge").filter(|c| s256 && c.len() == 43 && BASE64_URL_SAFE_NO_PAD.decode(c).is_ok()) else {
        return error("invalid_request");
    };
    Ok(Wants { challenge: challenge.clone(), nonce: q.get("nonce").cloned(), app, redirect, state })
}

fn escape(s: &str) -> String {
    s.chars().map(|c| if "&<>\"'".contains(c) { format!("&#{};", c as u32) } else { c.into() }).collect()
}

const STYLE: &str = "body{margin:0;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText;color-scheme:light dark}main{max-width:26rem;margin:3rem auto;padding:0 16px;display:grid;gap:1rem}h1{margin:0;font-size:1.25rem}button{font:inherit;padding:.55rem .9rem;border-radius:999px;border:1px solid GrayText;cursor:pointer}";

/// The session of whoever is signed in, unless it's a program's that may act only as some of their people.
fn somebody(asker: &Asker) -> Option<&crate::session::Session> {
    asker.session.as_ref().filter(|s| !s.limited)
}
fn sign_in_first(world: &World, query: &str) -> Response {
    let next: String = form_urlencoded::byte_serialize(format!("/oauth/authorize?{query}").as_bytes()).collect();
    (StatusCode::SEE_OTHER, [(header::LOCATION, format!("{}/account?next={next}", world.origin)), (header::CACHE_CONTROL, "no-store".into())]).into_response()
}

async fn ask(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Apps>>, asker: Asker, RawQuery(q): RawQuery) -> Response {
    let query = q.unwrap_or_default();
    let w = match wants(&world, &me, &params(&query)).await {
        Ok(w) => w,
        Err(r) => return r,
    };
    if somebody(&asker).is_none() {
        return sign_in_first(&world, &query);
    }
    let (name, query) = (escape(&w.app.name), escape(&query));
    let page = format!(
        "<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>Sign in to {name}</title><style>{STYLE}</style><main><h1>Sign in to {name}?</h1><p>{name} will get an id for you that only it uses. It gets no name and no email.</p><form method=\"post\" action=\"/oauth/authorize?{query}\"><button name=\"decision\" value=\"allow\">Continue</button> <button name=\"decision\" value=\"deny\">Cancel</button></form></main>"
    );
    let headers = [
        (header::CACHE_CONTROL, "no-store"),
        (header::X_FRAME_OPTIONS, "DENY"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"),
    ];
    (headers, Html(page)).into_response()
}

async fn decide(
    State(world): State<Arc<World>>,
    Extension(me): Extension<Arc<Apps>>,
    asker: Asker,
    RawQuery(q): RawQuery,
    headers: HeaderMap,
    form: String,
) -> Result<Response, No> {
    let query = q.unwrap_or_default();
    let w = match wants(&world, &me, &params(&query)).await {
        Ok(w) => w,
        Err(r) => return Ok(r),
    };
    if !own_site(&world, &headers) {
        return Ok((StatusCode::FORBIDDEN, Json(json!({"error": "cross-site request refused"}))).into_response());
    }
    let Some(s) = somebody(&asker) else { return Ok(sign_in_first(&world, &query)) };
    if params(&form).get("decision").is_none_or(|d| d != "allow") {
        return Ok(back(&world, &w.redirect, w.state.as_deref(), ("error", "access_denied")));
    }
    let code = secret();
    sqlx::query(
        "insert into server.app_code (code, app, account, redirect_uri, challenge, nonce, proved_at, until)
         select $1, $2, account, $4, $5, $6, proved_at, now() + make_interval(secs => $7) from server.session where token = $3",
    )
    .bind(hash(&code))
    .bind(&w.app.id)
    .bind(&s.token)
    .bind(&w.redirect)
    .bind(&w.challenge)
    .bind(&w.nonce)
    .bind(APP_CODE.as_secs_f64())
    .execute(&world.reads)
    .await?;
    Ok(back(&world, &w.redirect, w.state.as_deref(), ("code", &code)))
}

/// The app that asks, by its id and its secret if it has one.
async fn app(world: &World, me: &Apps, form: &Params, headers: &HeaderMap) -> Result<App, Response> {
    let basic = headers.get(header::AUTHORIZATION).and_then(|h| h.to_str().ok()?.strip_prefix("Basic ")).map(|b| {
        // RFC 6749 §2.3.1: each is form-encoded first.
        let both = BASE64_STANDARD.decode(b).ok().and_then(|b| String::from_utf8(b).ok()).unwrap_or_default();
        let (id, secret) = both.split_once(':').unwrap_or((&both, ""));
        let plain = |s: &str| form_urlencoded::parse(format!("x={s}").as_bytes()).next().map_or_else(String::new, |p| p.1.into_owned());
        (plain(id), Some(plain(secret)))
    });
    let (id, given) = basic.unwrap_or_else(|| (form.get("client_id").cloned().unwrap_or_default(), form.get("client_secret").cloned()));
    let refuse = |why| {
        let mut r = refused(StatusCode::UNAUTHORIZED, "invalid_client", why);
        r.headers_mut().insert(header::WWW_AUTHENTICATE, header::HeaderValue::from_static("Basic"));
        Err(r)
    };
    let Some(app) = me.app(world, Some(&id)).await.map_err(|e| No::from(e).into_response())? else { return refuse("unknown client") };
    // Of hashes, so how long comparing them takes tells nothing of use.
    if app.secret.is_some() && given.map(|s| hash(&s)) != app.secret {
        return refuse("wrong client secret");
    }
    Ok(app)
}

fn subject(world: &World, app: &str, account: Uuid) -> String {
    BASE64_URL_SAFE_NO_PAD.encode(world.keyed(&format!("sub\n{app}\n{account}")))
}

#[derive(sqlx::FromRow)]
struct Code {
    app: String,
    account: Uuid,
    redirect_uri: String,
    challenge: String,
    nonce: Option<String>,
    proved_at: i64,
    live: bool,
}

async fn token(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Apps>>, headers: HeaderMap, form: String) -> Result<Response, No> {
    let form = params(&form);
    let app = match app(&world, &me, &form, &headers).await {
        Ok(a) => a,
        Err(r) => return Ok(r),
    };
    if form.get("grant_type").is_none_or(|g| g != "authorization_code") {
        return Ok(refused(StatusCode::BAD_REQUEST, "unsupported_grant_type", "only authorization_code"));
    }
    let bad = |why| Ok(refused(StatusCode::BAD_REQUEST, "invalid_grant", why));
    let code = hash(form.get("code").map_or("", |c| c));
    let mut t = world.reads.begin().await?;
    // Whoever has the same code waits here until this is done, and then finds it gone.
    let c: Option<Code> = sqlx::query_as(
        "delete from server.app_code where code = $1 returning app, account, redirect_uri, challenge, nonce, extract(epoch from proved_at)::int8 as proved_at, until > now() as live",
    )
    .bind(&code)
    .fetch_optional(&mut *t)
    .await?;
    let Some(c) = c.filter(|c| c.live) else {
        sqlx::query("delete from server.app_token where code = $1").bind(&code).execute(&mut *t).await?;
        t.commit().await?;
        return bad("code unknown, used or expired");
    };
    let verifier = form.get("code_verifier").map_or("", |v| v);
    let meets = (43..=128).contains(&verifier.len()) && BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(verifier)) == c.challenge;
    if c.app != app.id || Some(&c.redirect_uri) != form.get("redirect_uri") || !meets {
        t.commit().await?;
        return bad(if meets { "code was issued to another client or redirect" } else { "code_verifier doesn't match" });
    }
    let access = secret();
    sqlx::query("insert into server.app_token (token, app, account, code, until) values ($1, $2, $3, $4, now() + make_interval(secs => $5))")
        .bind(hash(&access))
        .bind(&app.id)
        .bind(c.account)
        .bind(&code)
        .bind(APP_TOKEN.as_secs_f64())
        .execute(&mut *t)
        .await?;
    t.commit().await?;
    let keys = keys(&world).await?;
    let key = keys.iter().find(|k| k.now).ok_or_else(|| broken("there is no key"))?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(broken)?.as_secs();
    let mut claims = json!({"iss": world.origin, "sub": subject(&world, &app.id, c.account), "aud": app.id, "iat": now, "exp": now + APP_TOKEN.as_secs(), "auth_time": c.proved_at});
    if let Some(n) = c.nonce {
        claims["nonce"] = n.into();
    }
    let header = Header { kid: Some(key.id.clone()), ..Header::new(Algorithm::ES256) };
    let id_token = jsonwebtoken::encode(&header, &claims, &key.signs).map_err(broken)?;
    let said = json!({"access_token": access, "token_type": "Bearer", "expires_in": APP_TOKEN.as_secs(), "id_token": id_token, "scope": "openid"});
    Ok(([(header::CACHE_CONTROL, "no-store"), (header::PRAGMA, "no-cache")], Json(said)).into_response())
}

async fn userinfo(State(world): State<Arc<World>>, headers: HeaderMap) -> Result<Response, No> {
    let given = headers.get(header::AUTHORIZATION).and_then(|h| h.to_str().ok()?.strip_prefix("Bearer ")).unwrap_or("");
    let found: Option<(String, Uuid)> =
        sqlx::query_as("select app, account from server.app_token where token = $1 and until > now()").bind(hash(given)).fetch_optional(&world.reads).await?;
    Ok(match found {
        Some((app, account)) => ([(header::CACHE_CONTROL, "no-store")], Json(json!({"sub": subject(&world, &app, account)}))).into_response(),
        None => {
            (StatusCode::UNAUTHORIZED, [(header::WWW_AUTHENTICATE, "Bearer error=\"invalid_token\"")], Json(json!({"error": "invalid_token"}))).into_response()
        }
    })
}

/// The answer is the same whether or not there was such a token.
async fn revoke(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Apps>>, headers: HeaderMap, form: String) -> Result<Response, No> {
    let form = params(&form);
    let app = match app(&world, &me, &form, &headers).await {
        Ok(a) => a,
        Err(r) => return Ok(r),
    };
    sqlx::query("delete from server.app_token where token = $1 and app = $2")
        .bind(hash(form.get("token").map_or("", |t| t)))
        .bind(app.id)
        .execute(&world.reads)
        .await?;
    Ok(StatusCode::OK.into_response())
}
