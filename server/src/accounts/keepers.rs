//! Those who run the server from inside it: its owner and the admins they name, and what they decide.

use super::{Asker, Body, No, invites, may_not, no, ok};
use crate::World;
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
        .route("/node/admin", post(make_admin))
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
    settles(&world, &asker).await?;
    let unknown = || no("That change isn't well formed.");
    let Some((verb, what)) = ["set", "add", "remove"].into_iter().find_map(|v| Some((v, b.change.get(v)?.as_str()?.to_owned()))) else { return unknown() };
    let value = b.change.get(if verb == "remove" { "id" } else { "value" }).cloned().unwrap_or_default();
    let c = Change { verb, what, value };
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
                if let Some(mut said) = part.change(&world, &c).await? {
                    said.insert("ok".into(), true.into());
                    return Ok(Json(said.into()));
                }
            }
            return unknown();
        }
    }
    Ok(ok())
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
    admin(&world, &asker, MANAGE_INVITES).await?;
    let done = sqlx::query("update server.invite set revoked = true where id = $1").bind(b.id).execute(&world.reads).await?;
    if done.rows_affected() == 0 { Err(No(StatusCode::NOT_FOUND, "no such invite".into())) } else { Ok(ok()) }
}

async fn members(State(world): State<Arc<World>>, asker: Asker) -> Result<Json<Value>, No> {
    let s = settles(&world, &asker).await?;
    let all: Vec<Value> = sqlx::query_scalar(
        "select jsonb_build_object('id', a.id, 'joined', server.ms(a.made_at), 'you', a.id = $1,
           'names', (select coalesce(jsonb_agg(coalesce(n.name, t.key::text) order by t.id), '[]') from acts_as x join thing t on t.id = x.person left join named n on n.thing = t.id where x.account = a.id),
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
}

/// Removes an account: whatever is signed in to it ends, and none of its ways signs in to it again. Its people stay,
/// with what they made, and are nobody's. Each is sent away from where an invitation of the server's brought them, by
/// whoever invited them if they still may.
async fn remove(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Member>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    let by = standing(&world, s).await?;
    if !by.admin {
        return may_not("only the node's owner and admins remove members");
    }
    if b.account == s.account {
        return may_not("You can't remove your own account here.");
    }
    let mut t = world.acts_db.begin().await?;
    // Locked, so nobody becomes an admin or comes into a place by it meanwhile.
    let there: Option<Uuid> = sqlx::query_scalar("select id from account where id = $1 for update").bind(b.account).fetch_optional(&mut *t).await?;
    if there.is_none() {
        return may_not("There's no such member.");
    }
    match sqlx::query_scalar("select owner from server.keeper where account = $1").bind(b.account).fetch_optional(&mut *t).await? {
        Some(true) => return may_not("Nobody can remove the node's owner."),
        Some(false) if !by.owner => return may_not("Only the node's owner can remove an admin."),
        _ => {}
    }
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
    sqlx::query("delete from server.received r using acts_as a where a.person = r.person and a.account = $1").bind(b.account).execute(&mut *t).await?;
    sqlx::query("delete from account where id = $1").bind(b.account).execute(&mut *t).await?;
    t.commit().await?;
    Ok(Json(json!({"ok": true, "revoked": revoked, "refused": refused})))
}

async fn make_admin(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Member>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    if !standing(&world, s).await?.owner {
        return may_not("only the node's owner makes or removes admins");
    }
    if b.account == s.account {
        return no("the owner is always an admin");
    }
    let there: bool = sqlx::query_scalar("select exists (select 1 from account where id = $1)").bind(b.account).fetch_one(&world.reads).await?;
    if !there {
        return Err(No(StatusCode::NOT_FOUND, "no such member".into()));
    }
    let sql = if b.admin {
        "insert into server.keeper values ($1, false) on conflict do nothing"
    } else {
        "delete from server.keeper where account = $1 and not owner"
    };
    sqlx::query(sql).bind(b.account).execute(&world.reads).await?;
    Ok(ok())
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
