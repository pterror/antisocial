//! Links sent by email: opening one shows that its address is somebody's, and that's signing in. It works once, soon,
//! and is only good for what it was asked for. Asking never says whether an address is known here.

pub mod smtp;

use super::{Part, Said};
use crate::World;
use crate::accounts::enter::{self, New};
use crate::accounts::keepers::{Change, field, settles};
use crate::accounts::limits::{self, Limit};
use crate::accounts::{Asker, Body, No, lifetimes, may_not, no, ok};
use crate::config::Config;
use crate::session::{hash, secret};
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::{Extension, Json, Router};
use futures_util::FutureExt;
use serde::Deserialize;
use serde_json::{Map, Value, json};
use smtp::{Mail, Server, Tls};
use std::sync::Arc;
use std::time::Duration;
use uuid::Uuid;

#[derive(clap::Args, Clone, Debug)]
pub struct EmailOptions {
    /// The mail server, as host or host:port
    #[arg(long, env = "SMTP")]
    pub smtp: Option<String>,
    /// How to reach it safely. With a server set here and nothing said, none
    #[arg(long, env = "SMTP_TLS")]
    pub smtp_tls: Option<Tls>,
    #[arg(long, env = "SMTP_USER")]
    pub smtp_user: Option<String>,
    #[arg(long, env = "SMTP_PASSWORD", hide_env_values = true)]
    pub smtp_password: Option<String>,
    /// The address that mail is from. If it's set nowhere, accounts@ this server's host
    #[arg(long, env = "MAIL_FROM")]
    pub mail_from: Option<String>,
}

const PER_ADDRESS: Limit = Limit { what: "email", burst: 3, every: Duration::from_secs(5 * 60) };
const NO_MAIL: &str = "This node has no mail server set up, so it can't send email.";

/// What's set of the mail server, by whoever runs this one or on the settings page.
#[derive(sqlx::FromRow, Clone, Default)]
struct Set {
    host: Option<String>,
    port: Option<i32>,
    tls: Option<String>,
    username: Option<String>,
    password: Option<String>,
    sender: Option<String>,
}

pub struct Email {
    operator: Set,
    smtp: smtp::Smtp,
}

impl Email {
    pub fn new(config: &Config) -> Result<Self, crate::Error> {
        let o = config.signin.email.clone();
        let mut operator = Set {
            tls: o.smtp_tls.map(|t| t.word().into()),
            username: o.smtp_user,
            password: o.smtp_password,
            sender: o.mail_from.filter(|f| !f.is_empty()),
            ..Default::default()
        };
        if let Some(at) = o.smtp.filter(|s| !s.is_empty()) {
            let (host, port) = match at.rsplit_once(':') {
                Some((h, p)) => (h, Some(p.parse::<u16>().map_err(|_| format!("SMTP is host:port, and \"{p}\" is no port"))?)),
                None => (&*at, None),
            };
            operator.host = Some(host.into());
            operator.port = port.map(i32::from);
            operator.tls.get_or_insert_with(|| "none".into());
        }
        Ok(Email { operator, smtp: smtp::Smtp::new(config)? })
    }

    async fn saved(&self, world: &World) -> sqlx::Result<Set> {
        sqlx::query_as("select host, port, tls, username, password, sender from server.smtp").fetch_one(&world.reads).await
    }

    async fn server(&self, world: &World) -> sqlx::Result<Option<Server>> {
        let (o, s) = (self.operator.clone(), self.saved(world).await?);
        let Some(host) = o.host.or(s.host) else { return Ok(None) };
        let tls = Tls::from_word(o.tls.or(s.tls).as_deref());
        let own = world.origin.split_once("://").map_or("localhost", |o| o.1).split(':').next().unwrap_or("localhost");
        Ok(Some(Server {
            host,
            port: o.port.or(s.port).map_or(tls.port(), |p| p as u16),
            tls,
            user: o.username.or(s.username).unwrap_or_default(),
            password: o.password.or(s.password).unwrap_or_default(),
            from: o.sender.or(s.sender).unwrap_or_else(|| format!("accounts@{own}")),
        }))
    }

    /// Sends it, or says in plain words why not.
    async fn send(&self, world: &World, mail: Mail<'_>) -> Result<Result<(), String>, No> {
        match self.server(world).await? {
            Some(server) => Ok(self.smtp.send(&server, mail).await),
            None => Ok(Err(NO_MAIL.into())),
        }
    }

    /// Which variable sets a field, if one does.
    fn env(&self, field: &str) -> Option<&'static str> {
        let o = &self.operator;
        match field {
            "host" => o.host.as_ref().map(|_| "SMTP"),
            "port" => o.port.map(|_| "SMTP"),
            "tls" => o.tls.as_ref().map(|_| "SMTP_TLS"),
            "user" => o.username.as_ref().map(|_| "SMTP_USER"),
            "password" => o.password.as_ref().map(|_| "SMTP_PASSWORD"),
            "from" => o.sender.as_ref().map(|_| "MAIL_FROM"),
            _ => None,
        }
    }

    async fn set(&self, world: &World, given: Map<String, Value>) -> Result<(), No> {
        let fixed: Vec<String> = given.keys().filter_map(|k| Some(format!("{k} ({})", self.env(k)?))).collect();
        if !fixed.is_empty() {
            return no(format!("Set by the operator: {}.", fixed.join(", ")));
        }
        let mut t = world.reads.begin().await?;
        let mut s: Set = sqlx::query_as("select host, port, tls, username, password, sender from server.smtp for update").fetch_one(&mut *t).await?;
        for (k, v) in given {
            // Empty is not set, so the default holds. What isn't there stays as it was.
            let text = || v.as_str().map(|v| if k == "password" { v } else { v.trim() }.to_owned()).filter(|v| !v.is_empty());
            if !(v.is_string() || v.is_null() || k == "port") {
                return no("That change isn't well formed.");
            }
            match &*k {
                "host" => {
                    s.host = Some(
                        text()
                            .filter(|h| !h.contains(char::is_whitespace))
                            .ok_or(No(StatusCode::BAD_REQUEST, "The mail server's host can't be empty or have spaces.".into()))?,
                    )
                }
                "port" if v.is_null() => s.port = None,
                "port" => match v.as_i64() {
                    Some(p @ 1..=65535) => s.port = Some(p as i32),
                    _ => return no("The port is a whole number from 1 to 65535."),
                },
                "tls" => match text() {
                    Some(t) if Tls::from_word(Some(&t)).word() != t => return no("TLS is none, STARTTLS or TLS."),
                    t => s.tls = t,
                },
                "user" => s.username = text(),
                "password" => s.password = text(),
                "from" => match text() {
                    Some(f) if !smtp::is_address(&f) => return no(format!("\"{f}\" isn't an email address.")),
                    f => s.sender = f,
                },
                _ => return no("That change isn't well formed."),
            }
        }
        sqlx::query("update server.smtp set host = $1, port = $2, tls = $3, username = $4, password = $5, sender = $6")
            .bind(s.host)
            .bind(s.port)
            .bind(s.tls)
            .bind(s.username)
            .bind(s.password)
            .bind(s.sender)
            .execute(&mut *t)
            .await?;
        Ok(t.commit().await?)
    }
}

impl Part for Email {
    fn name(&self) -> &'static str {
        "email"
    }
    fn api(self: Arc<Self>) -> Router<Arc<World>> {
        Router::new().route("/magic/request", post(request)).route("/magic/use", post(open)).route("/node/smtp/test", post(test)).layer(Extension(self))
    }
    fn offers<'a>(&'a self, world: &'a World) -> Said<'a, Map<String, Value>> {
        async move { Ok(Map::from_iter([("mail".into(), self.server(world).await?.is_some().into())])) }.boxed()
    }
    fn details(&self) -> Option<&'static str> {
        Some("select e.way, jsonb_build_object('address', e.address) from server.email e join server.way w on w.id = e.way where w.account = $1")
    }
    fn settings<'a>(&'a self, world: &'a World) -> Said<'a, Map<String, Value>> {
        async move {
            let (o, s) = (self.operator.clone(), self.saved(world).await?);
            let shown = json!({
                "host": field(o.host.or(s.host).unwrap_or_default(), self.env("host")),
                "port": field(o.port.or(s.port), self.env("port")),
                "tls": field(Tls::from_word(o.tls.or(s.tls).as_deref()).word(), self.env("tls")),
                "user": field(o.username.or(s.username).unwrap_or_default(), self.env("user")),
                "password": field(o.password.or(s.password).is_some_and(|p| !p.is_empty()), self.env("password")),
                "from": field(o.sender.or(s.sender).unwrap_or_default(), self.env("from")),
            });
            Ok(Map::from_iter([("smtp".into(), shown)]))
        }
        .boxed()
    }
    fn change<'a>(&'a self, world: &'a World, c: &'a Change) -> Said<'a, Option<Map<String, Value>>> {
        async move {
            if (c.verb, &*c.what) != ("set", "smtp") {
                return Ok(None);
            }
            self.set(world, c.read()?).await?;
            Ok(Some(Map::new()))
        }
        .boxed()
    }
    fn passing(&self) -> &'static [&'static str] {
        &["server.email_link"]
    }
}

/// An address as it's kept, however it was typed.
fn normal(typed: &str) -> Option<String> {
    let a = typed.trim().to_lowercase();
    (smtp::is_address(&a) && a.len() <= 254 && a.rsplit_once('@')?.1.trim_matches('.').contains('.')).then_some(a)
}

#[derive(Deserialize)]
struct Request {
    address: String,
    /// To add the address to the account that's signed in.
    #[serde(default)]
    link: bool,
}

async fn request(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Email>>, asker: Asker, Body(b): Body<Request>) -> Result<Response, No> {
    let account = if b.link {
        let s = asker.session()?;
        enter::may_change_ways(s)?;
        Some(s.account)
    } else {
        None
    };
    let Some(address) = normal(&b.address) else { return no("That isn't an email address.") };
    let said = Json(json!({"ok": true, "said": "If that address can get mail from us, a link is on its way."})).into_response();
    if !limits::take(&world, &PER_ADDRESS, &address).await? {
        return Ok(said);
    }
    let token = secret();
    sqlx::query("insert into server.email_link values ($1, $2, $3, now() + make_interval(secs => $4))")
        .bind(hash(&token))
        .bind(&address)
        .bind(account)
        .bind(lifetimes::EMAIL_LINK.as_secs_f64())
        .execute(&world.reads)
        .await?;
    let what = if account.is_some() { "add this address to your account" } else { "sign in" };
    let text = format!(
        "Open this link to {what}. It works once, for {} minutes.\n\n{}/account/magic#{token}\n\nIf you didn't ask for it, ignore this message.",
        lifetimes::EMAIL_LINK.as_secs() / 60,
        world.origin
    );
    match me.send(&world, Mail { to: &address, subject: "Your sign-in link", text: &text }).await? {
        Ok(()) => Ok(said),
        Err(why) => Ok((StatusCode::SERVICE_UNAVAILABLE, Json(json!({"ok": false, "reason": format!("The link couldn't be sent. {why}"), "fix": "email"})))
            .into_response()),
    }
}

#[derive(Deserialize)]
struct Open {
    token: String,
    signup: Option<New>,
    #[serde(default)]
    bearer: bool,
}

async fn open(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Open>) -> Result<Response, No> {
    // Gone whatever comes of it.
    let sent: Option<(String, Option<Uuid>)> = sqlx::query_as("delete from server.email_link where token = $1 and until > now() returning address, account")
        .bind(hash(&b.token))
        .fetch_optional(&world.reads)
        .await?;
    let Some((address, account)) = sent else { return no("this link was used, has expired, or never existed") };
    let keep = |way| sqlx::query("insert into server.email values ($1, $2)").bind(way).bind(&address);
    if let Some(account) = account {
        let s = asker.session()?;
        if s.account != account {
            return may_not("this link was asked for by another account");
        }
        enter::link(&world, s, "email", keep).await?;
        return Ok(ok().into_response());
    }
    let known = sqlx::query_scalar("select way from server.email where address = $1").bind(&address).fetch_optional(&world.reads).await?;
    Ok(enter::enter(&world, known, b.signup.as_ref(), "email", keep).await?.answer(&world, b.bearer))
}

#[derive(Deserialize)]
struct To {
    to: String,
}

async fn test(State(world): State<Arc<World>>, Extension(me): Extension<Arc<Email>>, asker: Asker, Body(b): Body<To>) -> Result<Json<Value>, No> {
    settles(&world, &asker).await?;
    let text = format!("This node can send email. It was sent from the node's settings page at {}.", world.origin);
    match me.send(&world, Mail { to: b.to.trim(), subject: "A test from this node", text: &text }).await? {
        Ok(()) => Ok(ok()),
        Err(why) => Err(No(StatusCode::BAD_GATEWAY, why)),
    }
}

#[test]
fn an_address_is_the_same_however_it_is_typed() {
    assert_eq!(normal(" Heron@Example.ORG "), Some("heron@example.org".into()));
    for bad in ["", "heron", "heron@", "@example.org", "a b@example.org", "heron@example", "a@b@example.org", "<a@example.org>"] {
        assert_eq!(normal(bad), None, "{bad}");
    }
}
