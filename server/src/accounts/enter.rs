//! Coming in: signing in by a way that's known, signing up with one that isn't, and adding one to an account.
//! A way's module proves whose it is and calls these; what it keeps of the way goes in with the rest or not at all.

use super::{NOT_RECOGNIZED, No, invites, keepers, may_not, no};
use crate::World;
use crate::session::{self, Session};
use axum::Json;
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;
use sqlx::PgConnection;
use sqlx::postgres::{PgArguments, Postgres};
use sqlx::query::Query;
use uuid::Uuid;

/// What a new account is asked for. An invite or a setup link lets one in where not everyone may sign up.
#[derive(Deserialize, Clone, Debug)]
pub struct New {
    pub name: String,
    pub invite: Option<String>,
    pub setup: Option<String>,
}

/// How a request to sign in, whatever the way, says what it's for.
#[derive(Deserialize, Debug)]
pub struct How {
    /// To add the way to the account that's signed in.
    #[serde(default)]
    pub link: bool,
    /// To make an account if the way belongs to none.
    pub signup: Option<New>,
    /// Wants the session's token itself, since it isn't a browser and has no cookies.
    #[serde(default)]
    pub bearer: bool,
}

pub struct Entered {
    pub token: String,
    being: Option<Uuid>,
    owner: bool,
    existing: bool,
    got: invites::Got,
}

impl Entered {
    pub fn answer(self, world: &World, bearer: bool) -> Response {
        let mut said = json!({"ok": true, "being": self.being, "owner": self.owner, "granted": self.got.granted, "refused": self.got.refused});
        if self.existing {
            said["existing"] = true.into();
        }
        if bearer {
            said["token"] = self.token.into();
            return Json(said).into_response();
        }
        ([(header::SET_COOKIE, session::cookie(world, &self.token))], Json(said)).into_response()
    }
}

/// Puts in what a module keeps of a way, given the way's id, which is the key of its row.
pub trait Keep<'q>: FnOnce(Uuid) -> Query<'q, Postgres, PgArguments> + Send {}
impl<'q, F: FnOnce(Uuid) -> Query<'q, Postgres, PgArguments> + Send> Keep<'q> for F {}

const TAKEN: &str = "that is already linked to an account";

pub async fn add<'q>(db: &mut PgConnection, account: Uuid, kind: &str, keep: impl Keep<'q>) -> Result<Uuid, No> {
    let way = Uuid::now_v7();
    sqlx::query("insert into server.way (id, account, kind) values ($1, $2, $3)").bind(way).bind(account).bind(kind).execute(&mut *db).await?;
    match keep(way).execute(db).await {
        Err(e) if e.as_database_error().is_some_and(|d| d.is_unique_violation()) => no(TAKEN),
        r => r.map(|_| way).map_err(No::from),
    }
}

/// Whether this session may add or remove ways into its account.
pub fn may_change_ways(s: &Session) -> Result<(), No> {
    if s.limited {
        return may_not("a token limited to some beings can't change how the account signs in");
    }
    if !s.fresh {
        return may_not("sign in again to change how you sign in");
    }
    Ok(())
}

pub async fn link<'q>(world: &World, s: &Session, kind: &str, keep: impl Keep<'q>) -> Result<(), No> {
    may_change_ways(s)?;
    let mut t = world.reads.begin().await?;
    add(&mut t, s.account, kind, keep).await?;
    Ok(t.commit().await?)
}

pub async fn sign_in(world: &World, way: Uuid) -> Result<Entered, No> {
    let mut t = world.reads.begin().await?;
    // The lock keeps the way from being taken away before the session is there to go with it.
    let account: Option<Uuid> = sqlx::query_scalar("select account from server.way where id = $1 for key share").bind(way).fetch_optional(&mut *t).await?;
    let Some(account) = account else { return no(NOT_RECOGNIZED) };
    let token = session::new(&mut t, world, account, Some(way)).await?;
    // Whoever suspends locks the account, so by now they have or they'll end this session.
    let kept_out: Option<Option<String>> = sqlx::query_scalar("select why from server.suspension($1)").bind(account).fetch_optional(&mut *t).await?;
    if let Some(why) = kept_out {
        return may_not(format!("this account is suspended{}", why.map(|w| format!(": {w}")).unwrap_or_default()));
    }
    let (being, owner): (Option<Uuid>, bool) = sqlx::query_as(
        "select (select t.key from acts_as a join thing t on t.id = a.person where a.account = $1 order by t.id limit 1),
           exists (select 1 from server.keeper where account = $1 and owner)",
    )
    .bind(account)
    .fetch_one(&mut *t)
    .await?;
    t.commit().await?;
    Ok(Entered { token, being, owner, existing: true, got: Default::default() })
}

/// A new account with its first way in and one person, whom they name.
pub async fn sign_up<'q>(world: &World, new: &New, kind: &str, keep: impl Keep<'q>) -> Result<Entered, No> {
    let given = |v: &Option<String>| v.clone().filter(|v| !v.is_empty());
    let (setup, invite) = (given(&new.setup), given(&new.invite));
    if keepers::policy(world).await?.signups == keepers::Signups::Invite && setup.is_none() && invite.is_none() {
        return no("this node signs up by invite only");
    }
    let mut t = world.acts_db.begin().await?;
    let account: Uuid = sqlx::query_scalar("insert into account default values returning id").fetch_one(&mut *t).await?;
    let way = add(&mut t, account, kind, keep).await?;
    if let Some(setup) = &setup {
        let good = sqlx::query("delete from server.setup where token = $1").bind(session::hash(setup)).execute(&mut *t).await?.rows_affected() > 0;
        if !good {
            return no("this setup link is no longer good");
        }
        sqlx::query("insert into server.keeper values ($1, true)").bind(account).execute(&mut *t).await?;
    }
    let used = match invite.filter(|_| setup.is_none()) {
        Some(i) => Some(invites::take(&mut t, &i).await?),
        None => None,
    };
    let name: String = new.name.chars().take(64).collect();
    let being = Uuid::now_v7();
    let person: i64 = sqlx::query_scalar("select create_person($1, null, $2, $3)").bind(name).bind(account).bind(being).fetch_one(&mut *t).await?;
    let got = match used {
        Some(i) => invites::give(&mut t, &i, person).await?,
        None => Default::default(),
    };
    let token = session::new(&mut t, world, account, Some(way)).await?;
    t.commit().await?;
    Ok(Entered { token, being: Some(being), owner: setup.is_some(), existing: false, got })
}

/// Signs in with a way that belongs to an account, and otherwise makes one if they asked for that.
pub async fn enter<'q>(world: &World, known: Option<Uuid>, new: Option<&New>, kind: &str, keep: impl Keep<'q>) -> Result<Entered, No> {
    match (known, new) {
        (Some(way), _) => sign_in(world, way).await,
        (None, Some(new)) => sign_up(world, new, kind, keep).await,
        (None, None) => Err(No(StatusCode::BAD_REQUEST, NOT_RECOGNIZED.into())),
    }
}
