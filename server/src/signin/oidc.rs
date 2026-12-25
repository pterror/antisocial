//! Signing in with an account somewhere else, by OpenID Connect: the authorization code flow, always with PKCE S256,
//! through `openidconnect`.
//!
//! - The state is random and its row is taken once and soon. It's bound to the browser that left by a cookie whose
//!   hash it has, so coming back in another browser (login CSRF) is refused.
//! - The library checks the ID token's signature, issuer, audience, expiry and nonce. `iss` in the answer (RFC 9207)
//!   is checked where the provider says it sends one.
//! - The account is found by issuer and subject only (OIDC Core §5.7). An email address that a provider tells of is
//!   never used to find or link one.

use super::{Part, Said};
use crate::World;
use crate::accounts::enter::{self, New};
use crate::accounts::keepers::{Change, settles};
use crate::accounts::limits::{self, Limit};
use crate::accounts::{Asker, Body, No, lifetimes, no, ok};
use crate::config::Config;
use crate::session::{self, hash, secret};
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use axum_extra::extract::cookie::CookieJar;
use futures_util::FutureExt;
use openidconnect::core::{
    CoreAuthDisplay, CoreAuthenticationFlow, CoreClaimName, CoreClaimType, CoreClient, CoreClientAuthMethod, CoreGrantType, CoreJsonWebKey,
    CoreJweContentEncryptionAlgorithm, CoreJweKeyManagementAlgorithm, CoreJwsSigningAlgorithm, CoreResponseMode, CoreResponseType, CoreSubjectIdentifierType,
};
use openidconnect::{
    AdditionalProviderMetadata, AuthorizationCode, ClientId, ClientSecret, CsrfToken, IssuerUrl, Nonce, PkceCodeChallenge, PkceCodeVerifier, ProviderMetadata,
    RedirectUrl, Scope, TokenResponse, reqwest,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::error::Error;
use std::sync::Arc;
use std::time::Duration;
use url::{Host, Url};
use uuid::Uuid;

#[derive(clap::Args, Clone, Debug)]
pub struct OidcOptions {
    /// Providers that people can sign in with, as a JSON list of {id, name, issuer, clientId, clientSecret, scopes}
    #[arg(long, env = "OIDC_PROVIDERS", hide_env_values = true)]
    pub oidc_providers: Option<String>,
}

#[derive(Deserialize, sqlx::FromRow, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Provider {
    /// This server's own name for it, in addresses.
    id: String,
    /// What people see.
    #[serde(default)]
    name: String,
    issuer: String,
    client_id: String,
    client_secret: Option<String>,
    #[serde(default)]
    scopes: Vec<String>,
}

impl Provider {
    /// Plain HTTP is only for one on this machine.
    fn insecure(&self) -> bool {
        self.issuer.starts_with("http:")
    }

    fn check(mut self) -> Result<Self, String> {
        let word = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
        if self.id.is_empty() || self.id.len() > 40 || !self.id.chars().all(word) {
            return Err("A provider's id is letters, digits, - and _, as it appears in its callback URL.".into());
        }
        self.name = self.name.trim().into();
        if self.name.is_empty() {
            return Err("Give the provider a name people will recognize.".into());
        }
        let issuer = Url::parse(&self.issuer).map_err(|_| format!("\"{}\" isn't a URL.", self.issuer))?;
        let here = match issuer.host() {
            Some(Host::Domain(d)) => d == "localhost",
            Some(Host::Ipv4(ip)) => ip.is_loopback(),
            Some(Host::Ipv6(ip)) => ip.is_loopback(),
            None => false,
        };
        if issuer.scheme() != "https" && !(issuer.scheme() == "http" && here) {
            return Err("The issuer must be an https:// URL (plain http only for a provider on this machine).".into());
        }
        self.client_id = self.client_id.trim().into();
        if self.client_id.is_empty() {
            return Err("The provider gave this node a client id; it goes here.".into());
        }
        self.client_secret = self.client_secret.filter(|s| !s.is_empty());
        if self.scopes.is_empty() {
            self.scopes = vec!["openid".into()];
        }
        Ok(self)
    }
}

/// What a provider says about itself that the library has no place for.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
struct More {
    #[serde(default)]
    authorization_response_iss_parameter_supported: bool,
}
impl AdditionalProviderMetadata for More {}
type Metadata = ProviderMetadata<
    More,
    CoreAuthDisplay,
    CoreClientAuthMethod,
    CoreClaimName,
    CoreClaimType,
    CoreGrantType,
    CoreJweContentEncryptionAlgorithm,
    CoreJweKeyManagementAlgorithm,
    CoreJsonWebKey,
    CoreResponseMode,
    CoreResponseType,
    CoreSubjectIdentifierType,
>;

pub struct Oidc {
    operator: Vec<Provider>,
    http: reqwest::Client,
}

const STARTS: Limit = Limit { what: "oidc", burst: 30, every: Duration::from_secs(2) };
/// The cookie of the browser that left.
const FLOW: &str = "as_flow";
const CALLBACK: &str = "/account/oidc/callback";

/// An error and what caused it, in one line.
fn whole(e: &dyn Error) -> String {
    let mut all = e.to_string();
    let mut next = e.source();
    while let Some(e) = next {
        let one = e.to_string();
        if !all.contains(&one) {
            all = format!("{all}: {one}");
        }
        next = e.source();
    }
    all
}

impl Oidc {
    pub fn new(config: &Config) -> Result<Self, crate::Error> {
        let given = config.signin.oidc.oidc_providers.as_deref().filter(|p| !p.is_empty()).unwrap_or("[]");
        let read: Vec<Provider> = serde_json::from_str(given).map_err(|e| format!("OIDC_PROVIDERS: {e}"))?;
        let mut operator = vec![];
        for mut p in read {
            if p.name.is_empty() {
                p.name = p.id.clone();
            }
            operator.push(p.check().map_err(|e| format!("OIDC_PROVIDERS: {e}"))?);
        }
        // Going where an answer points would let a provider send this server anywhere.
        let mut http = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(10));
        for der in config.ca_certs()? {
            http = http.add_root_certificate(reqwest::Certificate::from_der(&der)?);
        }
        Ok(Oidc { operator, http: http.build()? })
    }

    /// Those the operator set, and after them those of the settings page. Read each time, so a change holds at once.
    async fn all(&self, world: &World) -> sqlx::Result<Vec<Provider>> {
        let saved: Vec<Provider> =
            sqlx::query_as("select id, name, issuer, client_id, client_secret, scopes from server.provider order by name, id").fetch_all(&world.reads).await?;
        Ok(self.operator.iter().cloned().chain(saved.into_iter().filter(|p| !self.is_operators(&p.id))).collect())
    }
    fn is_operators(&self, id: &str) -> bool {
        self.operator.iter().any(|p| p.id == id)
    }
    async fn provider(&self, world: &World, id: &str) -> Result<Provider, String> {
        let all = self.all(world).await.map_err(|e| No::from(e).1)?;
        all.into_iter().find(|p| p.id == id).ok_or_else(|| "no such provider".into())
    }

    /// What it says of itself, and its keys. Asked each time, since it may change them.
    async fn ask(&self, p: &Provider) -> Result<Metadata, String> {
        let issuer = IssuerUrl::new(p.issuer.clone()).map_err(|e| e.to_string())?;
        Metadata::discover_async(issuer, &self.http).await.map_err(|e| whole(&e))
    }

    /// Where to send the browser, and the cookie that binds it.
    async fn leave(&self, world: &World, id: &str, account: Option<Uuid>, new: &Start) -> Result<(String, String), String> {
        let p = self.provider(world, id).await?;
        let about = self.ask(&p).await?;
        let back = RedirectUrl::new(format!("{}{CALLBACK}/{}", world.origin, p.id)).map_err(|e| e.to_string())?;
        let client = CoreClient::from_provider_metadata(about, ClientId::new(p.client_id), None).set_redirect_uri(back);
        let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
        let scopes = p.scopes.into_iter().filter(|s| s != "openid").map(Scope::new);
        let (to, state, nonce) = client
            .authorize_url(CoreAuthenticationFlow::AuthorizationCode, || CsrfToken::new(secret()), || Nonce::new(secret()))
            .add_scopes(scopes)
            .set_pkce_challenge(challenge)
            .url();
        let browser = secret();
        sqlx::query(
            "insert into server.provider_asked (state, provider, verifier, nonce, browser, account, name, invite, setup, until)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + make_interval(secs => $10))",
        )
        .bind(hash(state.secret()))
        .bind(p.id)
        .bind(verifier.secret())
        .bind(nonce.secret())
        .bind(hash(&browser))
        .bind(account)
        .bind(&new.name)
        .bind(&new.invite)
        .bind(&new.setup)
        .bind(lifetimes::PROVIDER_FLOW.as_secs_f64())
        .execute(&world.reads)
        .await
        .map_err(|e| No::from(e).1)?;
        Ok((to.into(), browser))
    }

    /// Who the provider says it is, as issuer and subject.
    async fn hear(&self, world: &World, asked: &Asked, q: &Back) -> Result<(String, String), String> {
        let p = self.provider(world, &asked.provider).await?;
        let about = self.ask(&p).await?;
        if (about.additional_metadata().authorization_response_iss_parameter_supported || q.iss.is_some()) && q.iss.as_deref() != Some(about.issuer().as_str())
        {
            return Err("the answer isn't from the provider that was asked".into());
        }
        if let Some(e) = &q.error {
            return Err(q.error_description.as_ref().map_or_else(|| e.clone(), |d| format!("{e}: {d}")));
        }
        let code = q.code.clone().ok_or("the provider's answer has no code")?;
        // An HMAC would be made with the client secret, which others may know; no signature at all is none.
        use CoreJwsSigningAlgorithm::*;
        let signed = about.id_token_signing_alg_values_supported().clone().into_iter().filter(|a| !matches!(a, HmacSha256 | HmacSha384 | HmacSha512 | None));
        let signed: Vec<_> = signed.collect();
        let back = RedirectUrl::new(format!("{}{CALLBACK}/{}", world.origin, p.id)).map_err(|e| e.to_string())?;
        let client = CoreClient::from_provider_metadata(about, ClientId::new(p.client_id), p.client_secret.map(ClientSecret::new)).set_redirect_uri(back);
        let got = client
            .exchange_code(AuthorizationCode::new(code))
            .map_err(|e| whole(&e))?
            .set_pkce_verifier(PkceCodeVerifier::new(asked.verifier.clone()))
            .request_async(&self.http)
            .await
            .map_err(|e| whole(&e))?;
        let token = got.id_token().ok_or("no ID token")?;
        let said = token.claims(&client.id_token_verifier().set_allowed_algs(signed), &Nonce::new(asked.nonce.clone())).map_err(|e| whole(&e))?;
        Ok((said.issuer().to_string(), said.subject().to_string()))
    }

    async fn set(&self, world: &World, c: &Change) -> Result<(), No> {
        let keeps = c.value.get("clientSecret").is_none();
        let p: Provider = c.read()?;
        self.not_operators(&p.id)?;
        let p = p.check().or_else(no)?;
        sqlx::query(
            "insert into server.provider as p (id, name, issuer, client_id, client_secret, scopes) values ($1, $2, $3, $4, $5, $6) on conflict (id) do update
             set name = excluded.name, issuer = excluded.issuer, client_id = excluded.client_id, scopes = excluded.scopes,
               client_secret = case when $7 then p.client_secret else excluded.client_secret end",
        )
        .bind(p.id)
        .bind(p.name)
        .bind(p.issuer)
        .bind(p.client_id)
        .bind(p.client_secret)
        .bind(p.scopes)
        .bind(keeps)
        .execute(&world.reads)
        .await?;
        Ok(())
    }
    fn not_operators(&self, id: &str) -> Result<(), No> {
        if self.is_operators(id) { no(format!("The provider \"{id}\" is set by the operator (OIDC_PROVIDERS).")) } else { Ok(()) }
    }
}

impl Part for Oidc {
    fn name(&self) -> &'static str {
        "oidc"
    }
    fn api(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new().route("/node/provider/test", post(test)).layer(Extension(self))
    }
    fn outside(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new().route("/account/oidc/start/{id}", get(start)).route(&format!("{CALLBACK}/{{id}}"), get(back)).layer(Extension(self))
    }
    fn offers<'a>(&'a self, world: &'a World) -> Said<'a, Map<String, Value>> {
        async move {
            let all: Vec<Value> = self.all(world).await?.into_iter().map(|p| json!({"id": p.id, "name": p.name})).collect();
            Ok(Map::from_iter([("providers".into(), all.into())]))
        }
        .boxed()
    }
    fn details(&self) -> Option<&'static str> {
        Some("select i.way, jsonb_build_object('issuer', i.issuer) from server.identity i join server.way w on w.id = i.way where w.account = $1")
    }
    fn settings<'a>(&'a self, world: &'a World) -> Said<'a, Map<String, Value>> {
        async move {
            let shown = |p: Provider| {
                json!({"id": p.id, "name": p.name, "issuer": p.issuer, "clientId": p.client_id, "scopes": p.scopes, "insecure": p.insecure(),
                    "secret": p.client_secret.is_some(), "env": self.is_operators(&p.id).then_some("OIDC_PROVIDERS")})
            };
            let all: Vec<Value> = self.all(world).await?.into_iter().map(shown).collect();
            Ok(Map::from_iter([("providers".into(), all.into())]))
        }
        .boxed()
    }
    fn change<'a>(&'a self, world: &'a World, c: &'a Change) -> Said<'a, Option<Map<String, Value>>> {
        async move {
            match (c.verb, &*c.what) {
                ("set", "provider") => self.set(world, c).await?,
                ("remove", "provider") => {
                    let id: String = c.read()?;
                    self.not_operators(&id)?;
                    sqlx::query("delete from server.provider where id = $1").bind(id).execute(&world.reads).await?;
                }
                _ => return Ok(None),
            }
            Ok(Some(Map::new()))
        }
        .boxed()
    }
    fn passing(&self) -> &'static [&'static str] {
        &["server.provider_asked"]
    }
}

#[derive(Deserialize)]
struct Id {
    id: String,
}

/// Whether a provider's own description can be read and has what signing in needs.
async fn test(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Oidc>>, asker: Asker, Body(b): Body<Id>) -> Result<Json<Value>, No> {
    settles(&world, &asker).await?;
    let Some(p) = me.all(&world).await?.into_iter().find(|p| p.id == b.id) else {
        return Err(No(StatusCode::NOT_FOUND, "There's no such provider; save it first.".into()));
    };
    match me.ask(&p).await {
        Ok(about) if about.token_endpoint().is_none() => Err(No(StatusCode::BAD_GATEWAY, format!("{} doesn't say where to get tokens.", p.issuer))),
        Ok(_) => Ok(ok()),
        Err(why) => Err(No(StatusCode::BAD_GATEWAY, format!("Couldn't read {}/.well-known/openid-configuration: {why}", p.issuer.trim_end_matches('/')))),
    }
}

/// What a new account would be made with.
#[derive(Deserialize)]
struct Start {
    name: Option<String>,
    invite: Option<String>,
    setup: Option<String>,
    link: Option<String>,
}

fn redirect(to: &str, cookies: impl IntoIterator<Item = HeaderValue>) -> Response {
    let mut r = (StatusCode::FOUND, [(header::CACHE_CONTROL, "no-store")]).into_response();
    let h = r.headers_mut();
    h.insert(header::LOCATION, HeaderValue::from_str(to).unwrap_or(HeaderValue::from_static("/account")));
    for c in cookies {
        h.append(header::SET_COOKIE, c);
    }
    r
}
/// The account page, saying what went wrong.
fn failed(why: &str) -> String {
    format!("/account#error={}", url::form_urlencoded::byte_serialize(why.as_bytes()).collect::<String>().replace('+', "%20"))
}

async fn start(
    State(world): State<Arc<World>>,
    Extension(me): Extension<Arc<Oidc>>,
    Path(id): Path<String>,
    Query(q): Query<Start>,
    asker: Asker,
    headers: HeaderMap,
) -> Result<Response, No> {
    let refuse = |why: &str| Ok(redirect(&failed(&format!("Signing in with that provider can't start: {why}")), []));
    let account = if q.link.as_deref() == Some("1") {
        // Another site could otherwise have somebody add an account that isn't theirs, if it had signed them in to it.
        if headers.get("sec-fetch-site").is_some_and(|s| s != "same-origin") {
            return refuse("it wasn't asked for on this site");
        }
        let Some(s) = &asker.session else { return refuse("nobody is signed in") };
        if let Err(No(_, why)) = enter::may_change_ways(s) {
            return refuse(&why);
        }
        Some(s.account)
    } else {
        None
    };
    if !limits::take(&world, &STARTS, &asker.client).await? {
        return refuse("too many requests; wait a little");
    }
    match me.leave(&world, &id, account, &q).await {
        Ok((to, browser)) => Ok(redirect(&to, [session::set_cookie(&world, FLOW, &browser, CALLBACK, lifetimes::PROVIDER_FLOW.as_secs() as i64)])),
        Err(why) => refuse(&why),
    }
}

#[derive(Deserialize)]
struct Back {
    state: Option<String>,
    code: Option<String>,
    iss: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(sqlx::FromRow)]
struct Asked {
    provider: String,
    verifier: String,
    nonce: String,
    browser: Vec<u8>,
    account: Option<Uuid>,
    name: Option<String>,
    invite: Option<String>,
    setup: Option<String>,
}

async fn back(
    State(world): State<Arc<World>>,
    Extension(me): Extension<Arc<Oidc>>,
    Path(id): Path<String>,
    Query(q): Query<Back>,
    asker: Asker,
    headers: HeaderMap,
) -> Response {
    let done = session::set_cookie(&world, FLOW, "", CALLBACK, 0);
    match come_back(&world, &me, &id, &q, &asker, &headers).await {
        Ok(None) => redirect("/account#linked", [done]),
        Ok(Some(token)) => redirect("/account#signed-in", [done, session::cookie(&world, &token)]),
        Err(No(_, why)) => redirect(&failed(&why), [done]),
    }
}

/// The new session's token, or none if it was to add a way.
async fn come_back(world: &World, me: &Oidc, id: &str, q: &Back, asker: &Asker, headers: &HeaderMap) -> Result<Option<String>, No> {
    let Some(state) = &q.state else { return no("no state") };
    // Gone whatever comes of it.
    let asked: Option<Asked> = sqlx::query_as(
        "delete from server.provider_asked where state = $1 and until > now() returning provider, verifier, nonce, browser, account, name, invite, setup",
    )
    .bind(hash(state))
    .fetch_optional(&world.reads)
    .await?;
    let Some(asked) = asked.filter(|a| a.provider == id) else { return no("sign-in flow unknown, used or expired") };
    let browser = CookieJar::from_headers(headers).get(FLOW).map(|c| hash(c.value()));
    if browser != Some(asked.browser.clone()) {
        return no("this sign-in was started in another browser");
    }
    let (issuer, subject) = me.hear(world, &asked, q).await.or_else(no)?;
    let keep = |way| sqlx::query("insert into server.identity values ($1, $2, $3)").bind(way).bind(&issuer).bind(&subject);
    if let Some(account) = asked.account {
        let Some(s) = asker.session.as_ref().filter(|s| s.account == account) else { return no("signed out before linking") };
        enter::link(world, s, "oidc", keep).await?;
        return Ok(None);
    }
    let known: Option<Uuid> = sqlx::query_scalar("select way from server.identity where issuer = $1 and subject = $2")
        .bind(&issuer)
        .bind(&subject)
        .fetch_optional(&world.reads)
        .await?;
    let new = asked.name.map(|name| New { name, invite: asked.invite, setup: asked.setup });
    if known.is_none() && new.is_none() {
        return no("no account yet: give a name to sign up");
    }
    Ok(Some(enter::enter(world, known, new.as_ref(), "oidc", keep).await?.token))
}
