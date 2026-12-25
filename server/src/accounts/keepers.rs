//! Those who run the server from inside it: its owner and the admins they name, and what they decide.

use super::{Asker, Body, No, invites, may_not, no, ok};
use crate::World;
use crate::acts;
use crate::query::Refusal;
use crate::session::{self, Session};
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::{Connection, PgPool};
use std::sync::Arc;
use uuid::Uuid;

/// Who may sign up
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, clap::ValueEnum)]
#[serde(rename_all = "lowercase")]
pub enum Signups {
    Open,
    Invite,
}
/// Who may make invites to the server: any member, the owner and admins, or only the owner
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, clap::ValueEnum)]
#[serde(rename_all = "lowercase")]
pub enum WhoInvites {
    Members,
    Admins,
    Owner,
}

pub struct Policy {
    pub signups: Signups,
    pub invites: WhoInvites,
}

pub async fn policy(world: &World) -> sqlx::Result<Policy> {
    let (signups, invites): (Option<String>, Option<String>) = sqlx::query_as("select signups, invites from server.policy").fetch_one(&world.reads).await?;
    let read = |s: String| Value::String(s);
    Ok(Policy {
        signups: world.config.signups.or_else(|| serde_json::from_value(read(signups?)).ok()).unwrap_or(Signups::Invite),
        invites: world.config.invites.or_else(|| serde_json::from_value(read(invites?)).ok()).unwrap_or(WhoInvites::Members),
    })
}

/// What say a session has over the server.
pub struct Standing {
    pub owner: bool,
    /// The owner is one too.
    pub admin: bool,
}
impl Standing {
    pub fn invites(&self, policy: &Policy) -> bool {
        match policy.invites {
            WhoInvites::Members => true,
            WhoInvites::Admins => self.admin,
            WhoInvites::Owner => self.owner,
        }
    }
}

pub async fn standing(world: &World, s: &Session) -> sqlx::Result<Standing> {
    let owner: Option<bool> = if s.governs {
        sqlx::query_scalar("select owner from server.keeper where account = $1").bind(s.account).fetch_optional(&world.reads).await?
    } else {
        None
    };
    Ok(Standing { owner: owner == Some(true), admin: owner.is_some() })
}

/// The session, if it's one of the owner's or an admin's.
pub async fn admin<'a>(world: &World, asker: &'a Asker, why: &str) -> Result<&'a Session, No> {
    let s = asker.session()?;
    if standing(world, s).await?.admin { Ok(s) } else { may_not(why) }
}
/// The same, for what a module's settings page asks.
pub async fn settles<'a>(world: &World, asker: &'a Asker) -> Result<&'a Session, No> {
    admin(world, asker, "only the node's owner and admins can change its settings").await
}

pub fn routes() -> Router<Arc<World>> {
    Router::new()
        .route("/node/settings", post(settings))
        .route("/node/change", post(change))
        .route("/node/invites", post(all_invites))
        .route("/node/invite/revoke", post(revoke_invite))
        .route("/node/members", post(members))
        .route("/node/remove", post(remove))
        .route("/node/admin", post(admin_))
        .route("/node/hand-over", post(hand_over))
        .route("/node/suspend", post(suspend))
        .route("/node/end-sessions", post(end_sessions))
        .route("/node/log", post(log))
}

/// A setting as the settings page shows it: its value, and the variable that set it if whoever runs the server did,
/// in which case nobody else can change it.
pub fn field(value: impl Serialize, env: Option<&str>) -> Value {
    json!({"value": value, "env": env})
}

async fn settings(State(world): State<Arc<World>>, asker: Asker) -> Result<Json<Value>, No> {
    settles(&world, &asker).await?;
    let p = policy(&world).await?;
    let mut all = Map::new();
    all.insert("signups".into(), field(p.signups, world.config.signups.map(|_| "SIGNUPS")));
    all.insert("invites".into(), field(p.invites, world.config.invites.map(|_| "INVITES")));
    for part in world.parts.iter() {
        all.append(&mut part.settings(&world).await?);
    }
    Ok(Json(json!({"ok": true, "settings": all, "origin": world.origin, "version": env!("CARGO_PKG_VERSION"), "update": null})))
}

/// One change to the settings: `{"set": what, "value"}`, `{"add": what, "value"}` or `{"remove": what, "id"}`.
pub struct Change {
    pub verb: &'static str,
    pub what: String,
    pub value: Value,
}
impl Change {
    /// The new value, as what it should be.
    pub fn read<T: serde::de::DeserializeOwned>(&self) -> Result<T, No> {
        serde_json::from_value(self.value.clone()).or_else(|_| no("That change isn't well formed."))
    }
}

#[derive(Deserialize)]
struct Asked {
    change: Map<String, Value>,
}

async fn change(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Asked>) -> Result<Json<Value>, No> {
    let mut said = changed(&world, settles(&world, &asker).await?, None, b.change).await?;
    said.insert("ok".into(), true.into());
    Ok(Json(said.into()))
}

/// What there is to answer besides that it's done.
async fn changed(world: &World, s: &Session, person: Option<i64>, change: Map<String, Value>) -> Result<Map<String, Value>, No> {
    let unknown = || no("That change isn't well formed.");
    let Some((verb, what)) = ["set", "add", "remove"].into_iter().find_map(|v| Some((v, change.get(v)?.as_str()?.to_owned()))) else { return unknown() };
    let value = change.get(if verb == "remove" { "id" } else { "value" }).cloned().unwrap_or_default();
    let c = Change { verb, what, value };
    let mut said = None;
    match (c.verb, &*c.what) {
        ("set", "signups") => {
            if world.config.signups.is_some() {
                return no("Who may sign up is set by the operator (SIGNUPS).");
            }
            let Ok(v) = c.read::<Signups>() else { return no("Sign-ups are open or by invite.") };
            sqlx::query("update server.policy set signups = $1").bind(json!(v).as_str()).execute(&world.reads).await?;
        }
        ("set", "invites") => {
            if world.config.invites.is_some() {
                return no("Who may invite is set by the operator (INVITES).");
            }
            let Ok(v) = c.read::<WhoInvites>() else { return no("Invites are made by members, admins or the owner.") };
            sqlx::query("update server.policy set invites = $1").bind(json!(v).as_str()).execute(&world.reads).await?;
        }
        _ => {
            for part in world.parts.iter() {
                said = part.change(world, &c).await?;
                if said.is_some() {
                    break;
                }
            }
            if said.is_none() {
                return unknown();
            }
        }
    }
    // Which one, and never what it was given, which can be a password.
    let which = c.value.as_str().or_else(|| ["id", "name"].iter().find_map(|k| c.value.get(k)?.as_str())).unwrap_or("");
    note(&world.reads, s, person, "changed the server", None, Some(format!("{} {} {which}", c.verb, c.what).trim_end())).await?;
    Ok(said.unwrap_or_default())
}

async fn note(
    db: impl sqlx::Executor<'_, Database = sqlx::Postgres>,
    by: &Session,
    person: Option<i64>,
    did: &str,
    about: Option<Uuid>,
    why: Option<&str>,
) -> sqlx::Result<()> {
    sqlx::query("select server.note($1, $2, $3, $4, $5)").bind(by.account).bind(person).bind(did).bind(about).bind(why).execute(db).await.map(|_| ())
}

const MANAGE_INVITES: &str = "only the node's owner and admins manage its invites";

async fn all_invites(State(world): State<Arc<World>>, asker: Asker) -> Result<Json<Value>, No> {
    admin(&world, &asker, MANAGE_INVITES).await?;
    let all: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{} order by i.id", invites::SHOWN))).fetch_all(&world.reads).await?;
    Ok(Json(json!({"ok": true, "invites": all})))
}

#[derive(Deserialize)]
struct Invite {
    id: Uuid,
}

async fn revoke_invite(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Invite>) -> Result<Json<Value>, No> {
    revoke(&world, admin(&world, &asker, MANAGE_INVITES).await?, None, b.id).await?;
    Ok(ok())
}
async fn revoke(world: &World, s: &Session, person: Option<i64>, id: Uuid) -> Result<(), No> {
    let done = sqlx::query("update server.invite set revoked = true where id = $1").bind(id).execute(&world.reads).await?;
    if done.rows_affected() == 0 {
        return Err(No(StatusCode::NOT_FOUND, "no such invite".into()));
    }
    Ok(note(&world.reads, s, person, "revoked an invite", None, Some(&id.to_string())).await?)
}

async fn members(State(world): State<Arc<World>>, asker: Asker) -> Result<Json<Value>, No> {
    let s = settles(&world, &asker).await?;
    let all: Vec<Value> = sqlx::query_scalar(
        "select jsonb_build_object('id', a.id, 'joined', server.ms(a.made_at), 'you', a.id = $1,
           'names', (select coalesce(jsonb_agg(coalesce(n.name, t.key::text) order by t.id), '[]') from acts_as x join thing t on t.id = x.person left join named n on n.thing = t.id where x.account = a.id),
           'suspended', (select jsonb_build_object('until', server.ms(x.until), 'why', x.why) from server.suspension(a.id) x),
           'role', case k.owner when true then 'owner' when false then 'admin' else 'member' end)
         from account a left join server.keeper k on k.account = a.id order by a.made_at, a.id",
    )
    .bind(s.account)
    .fetch_all(&world.reads)
    .await?;
    Ok(Json(json!({"ok": true, "members": all})))
}

#[derive(Deserialize)]
struct Member {
    account: Uuid,
    #[serde(default)]
    admin: bool,
    /// Whether to suspend, or to end that.
    yes: Option<bool>,
    /// In milliseconds since 1970, as pages count.
    until: Option<i64>,
    why: Option<String>,
}

/// Starts something that's done to an account, by somebody who may. The account is locked, so nobody signs in to it, becomes
/// an admin or comes into a place by it meanwhile.
async fn over(world: &World, s: &Session, account: Uuid, what: &str) -> Result<sqlx::Transaction<'static, sqlx::Postgres>, No> {
    let by = standing(world, s).await?;
    if !by.admin {
        return may_not(format!("only the node's owner and admins {what} members"));
    }
    if account == s.account {
        return may_not(format!("You can't {what} your own account here."));
    }
    let mut t = world.acts_db.begin().await?;
    let there: Option<Uuid> = sqlx::query_scalar("select id from account where id = $1 for update").bind(account).fetch_optional(&mut *t).await?;
    if there.is_none() {
        return may_not("There's no such member.");
    }
    match sqlx::query_scalar("select owner from server.keeper where account = $1").bind(account).fetch_optional(&mut *t).await? {
        Some(true) => may_not(format!("Nobody can {what} the node's owner.")),
        Some(false) if !by.owner => may_not(format!("Only the node's owner can {what} an admin.")),
        _ => Ok(t),
    }
}

async fn remove(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Member>) -> Result<Json<Value>, No> {
    let mut said = removed(&world, asker.session()?, None, &b, None).await?;
    said["ok"] = true.into();
    Ok(Json(said))
}

/// Removes an account: whatever is signed in to it ends, and none of its ways signs in to it again. Its people stay,
/// with what they made, and are nobody's. Each is sent away from where an invitation of the server's brought them, by
/// whoever invited them if they still may.
async fn removed(world: &World, s: &Session, person_: Option<i64>, b: &Member, request: Option<Uuid>) -> Result<Value, No> {
    let mut t = over(world, s, b.account, "remove").await?;
    let received: Vec<(i64, i64, i64, Uuid, Option<String>)> = sqlx::query_as(
        "select r.person, r.place, r.maker, t.key, n.name from server.received r join acts_as a on a.person = r.person join thing t on t.id = r.place
         left join named n on n.thing = r.place where a.account = $1 and exists (select 1 from member m where m.of = r.place and m.person = r.person) order by r.place, r.person",
    )
    .bind(b.account)
    .fetch_all(&mut *t)
    .await?;
    let (mut revoked, mut refused) = (vec![], vec![]);
    for (person, place, maker, key, name) in received {
        let mut one = json!({"role": "member", "scope": key, "name": name});
        let mut try_ = t.begin().await?;
        let sent = sqlx::query("select perform_as($1, 'send_away', $2)").bind(maker).bind(json!({"place": place, "person": person})).execute(&mut *try_).await;
        match sent {
            Ok(_) => {
                try_.commit().await?;
                revoked.push(one);
            }
            Err(e) => {
                try_.rollback().await?;
                let No(status, why) = e.into();
                if status.is_server_error() {
                    return Err(No(status, why));
                }
                one["reason"] = why.into();
                refused.push(one);
            }
        }
    }
    let said = json!({"revoked": revoked, "refused": refused});
    note(&mut *t, s, person_, "removed an account", Some(b.account), b.why.as_deref()).await?;
    did(&mut *t, person_, request, &said).await?;
    sqlx::query("delete from server.received r using acts_as a where a.person = r.person and a.account = $1").bind(b.account).execute(&mut *t).await?;
    sqlx::query("delete from account where id = $1").bind(b.account).execute(&mut *t).await?;
    t.commit().await?;
    Ok(said)
}

async fn suspend(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Member>) -> Result<Json<Value>, No> {
    suspended(&world, asker.session()?, None, &b).await?;
    Ok(ok())
}

/// Whatever is signed in to the account ends, and nothing signs in to it until then, or until it's let back.
async fn suspended(world: &World, s: &Session, person: Option<i64>, b: &Member) -> Result<(), No> {
    let mut t = over(world, s, b.account, "suspend").await?;
    if b.yes == Some(false) {
        sqlx::query("delete from server.suspended where account = $1").bind(b.account).execute(&mut *t).await?;
        note(&mut *t, s, person, "let an account back", Some(b.account), b.why.as_deref()).await?;
    } else {
        sqlx::query(
            "insert into server.suspended (account, until, why) values ($1, to_timestamp($2::float8 / 1000), $3)
             on conflict (account) do update set (until, why, at) = (excluded.until, excluded.why, excluded.at)",
        )
        .bind(b.account)
        .bind(b.until.map(|u| u as f64))
        .bind(&b.why)
        .execute(&mut *t)
        .await?;
        sqlx::query("delete from server.signed_in where account = $1").bind(b.account).execute(&mut *t).await?;
        note(&mut *t, s, person, "suspended an account", Some(b.account), b.why.as_deref()).await?;
    }
    Ok(t.commit().await?)
}

async fn end_sessions(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Member>) -> Result<Json<Value>, No> {
    ended(&world, asker.session()?, None, &b).await?;
    Ok(ok())
}
async fn ended(world: &World, s: &Session, person: Option<i64>, b: &Member) -> Result<(), No> {
    let mut t = over(world, s, b.account, "sign out").await?;
    sqlx::query("delete from server.signed_in where account = $1").bind(b.account).execute(&mut *t).await?;
    note(&mut *t, s, person, "signed an account out", Some(b.account), b.why.as_deref()).await?;
    Ok(t.commit().await?)
}

async fn admin_(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Member>) -> Result<Json<Value>, No> {
    make_admin(&world, asker.session()?, None, &b).await?;
    Ok(ok())
}
async fn make_admin(world: &World, s: &Session, person: Option<i64>, b: &Member) -> Result<(), No> {
    if !standing(world, s).await?.owner {
        return may_not("only the node's owner makes or removes admins");
    }
    if b.account == s.account {
        return no("the owner is always an admin");
    }
    let there: bool = sqlx::query_scalar("select exists (select 1 from account where id = $1)").bind(b.account).fetch_one(&world.reads).await?;
    if !there {
        return Err(No(StatusCode::NOT_FOUND, "no such member".into()));
    }
    let (sql, did) = if b.admin {
        ("insert into server.keeper values ($1, false) on conflict do nothing", "made an admin")
    } else {
        ("delete from server.keeper where account = $1 and not owner", "took away an admin")
    };
    if sqlx::query(sql).bind(b.account).execute(&world.reads).await?.rows_affected() > 0 {
        note(&world.reads, s, person, did, Some(b.account), b.why.as_deref()).await?;
    }
    Ok(())
}

async fn hand_over(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Member>) -> Result<Json<Value>, No> {
    handed_over(&world, asker.session()?, None, &b).await?;
    Ok(ok())
}
/// Makes another account the owner. Whoever was stays an admin.
async fn handed_over(world: &World, s: &Session, person: Option<i64>, b: &Member) -> Result<(), No> {
    if !standing(world, s).await?.owner {
        return may_not("only the node's owner hands it over");
    }
    if !s.fresh {
        return may_not("sign in again to hand the node over");
    }
    if b.account == s.account {
        return no("it's yours already");
    }
    let mut t = world.acts_db.begin().await?;
    let there: Option<Uuid> = sqlx::query_scalar("select id from account where id = $1 for update").bind(b.account).fetch_optional(&mut *t).await?;
    if there.is_none() {
        return Err(No(StatusCode::NOT_FOUND, "no such member".into()));
    }
    if sqlx::query("select 1 from server.suspension($1)").bind(b.account).fetch_optional(&mut *t).await?.is_some() {
        return no("that account is suspended");
    }
    let was = sqlx::query("update server.keeper set owner = false where account = $1 and owner").bind(s.account).execute(&mut *t).await?;
    if was.rows_affected() == 0 {
        return may_not("only the node's owner hands it over");
    }
    sqlx::query("insert into server.keeper values ($1, true) on conflict (account) do update set owner = true").bind(b.account).execute(&mut *t).await?;
    note(&mut *t, s, person, "handed the server over", Some(b.account), b.why.as_deref()).await?;
    Ok(t.commit().await?)
}

#[derive(Deserialize)]
struct Page {
    /// Those before this one, by its id.
    before: Option<i64>,
    count: Option<i64>,
}
async fn log(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Page>) -> Result<Json<Value>, No> {
    admin(&world, &asker, "only the node's owner and admins see what was done to it").await?;
    let all: Vec<Value> = sqlx::query_scalar(
        "select jsonb_build_object('id', d.id, 'at', server.ms(d.at), 'by', t.key, 'byName', n.name, 'did', d.did, 'account', d.called, 'why', d.why)
         from deed d left join thing t on t.id = d.who left join named n on n.thing = d.who where d.place = 1 and ($1::int8 is null or d.id < $1) order by d.id desc limit $2",
    )
    .bind(b.before)
    .bind(b.count.unwrap_or(100).clamp(1, world.config.max_rows))
    .fetch_all(&world.reads)
    .await?;
    Ok(Json(json!({"ok": true, "log": all})))
}

/// What of all this is an act too. They're done here and not in the database, which doesn't know who is signed in.
pub const ACTS: &[&str] = &["change_server", "make_admin", "hand_over", "suspend", "end_sessions", "remove_account", "revoke_server_invite"];

async fn did(db: impl sqlx::Executor<'_, Database = sqlx::Postgres>, person: Option<i64>, request: Option<Uuid>, said: &Value) -> sqlx::Result<()> {
    let Some(request) = request else { return Ok(()) };
    sqlx::query("insert into done (request, person, answer) values ($1, $2, $3) on conflict do nothing")
        .bind(request)
        .bind(person)
        .bind(said)
        .execute(db)
        .await
        .map(|_| ())
}

/// One of `ACTS`, done once. If the server ends between doing it and noting that, it's done again: that's the same as
/// once for all but removing, which notes it at the same time.
pub async fn act(world: &World, job: &acts::Job) -> acts::Got {
    let said = acted(world, job).await.map_err(|No(status, why)| match status {
        StatusCode::NOT_FOUND => Refusal::No("AN404", why),
        StatusCode::BAD_REQUEST => Refusal::No("AN400", why),
        s if s.is_server_error() => Refusal::No("AN503", why),
        _ => Refusal::No("AN403", why),
    })?;
    Ok((said, 0))
}

async fn acted(world: &World, job: &acts::Job) -> Result<Value, No> {
    let (request, person) = (Some(job.request), Some(job.person));
    let before: Option<(Option<i64>, Option<Value>)> =
        sqlx::query_as("select person, answer from done where request = $1").bind(job.request).fetch_optional(&world.reads).await?;
    if let Some((by, said)) = before {
        return if by == person { Ok(said.unwrap_or_default()) } else { no("that request was someone else's") };
    }
    // As it is by now: it can have ended, and what it may can have changed.
    let s = match &job.token {
        Some(t) => session::by_hash(world, t).await?,
        None => None,
    };
    let s = &s.ok_or(No(StatusCode::FORBIDDEN, "nobody is signed in".into()))?;
    let read = |v: &Value| serde_json::from_value::<Member>(v.clone()).or_else(|e| no(e.to_string()));
    let mut said = Value::Null;
    match &*job.act {
        "change_server" => {
            if !standing(world, s).await?.admin {
                return may_not("only the node's owner and admins can change its settings");
            }
            let Some(Value::Object(change)) = job.args.get("change") else { return no("change_server needs \"change\"") };
            if change.contains_key("add") {
                // Its answer has a secret, which would be kept with the request.
                return no("an app is added at /account/api/node/change");
            }
            changed(world, s, person, change.clone()).await?;
        }
        "revoke_server_invite" => {
            if !standing(world, s).await?.admin {
                return may_not(MANAGE_INVITES);
            }
            let Some(id) = job.args.get("invite").and_then(crate::query::uuid) else { return no("revoke_server_invite needs \"invite\"") };
            revoke(world, s, person, id).await?;
        }
        "make_admin" => {
            let mut b = read(&job.args)?;
            b.admin = b.yes != Some(false);
            make_admin(world, s, person, &b).await?;
        }
        "hand_over" => handed_over(world, s, person, &read(&job.args)?).await?,
        "suspend" => suspended(world, s, person, &read(&job.args)?).await?,
        "end_sessions" => ended(world, s, person, &read(&job.args)?).await?,
        "remove_account" => said = removed(world, s, person, &read(&job.args)?, request).await?,
        _ => return no("nobody knows how to do that"),
    }
    did(&world.reads, person, request, &said).await?;
    Ok(said)
}

/// A link that makes whoever opens it the server's owner. It takes the place of any before it. None once there's an owner.
pub async fn setup_link(db: &PgPool, origin: &str) -> sqlx::Result<Option<String>> {
    let token = session::secret();
    let made = sqlx::query(
        "insert into server.setup (token) select $1 where not exists (select 1 from server.keeper where owner) on conflict (one) do update set token = excluded.token",
    )
    .bind(session::hash(&token))
    .execute(db)
    .await?;
    Ok((made.rows_affected() > 0).then(|| format!("{origin}/account#setup={token}")))
}
