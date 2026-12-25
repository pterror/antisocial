//! Invitations to have an account here, which can also bring somebody into places. The places' own rules judge that:
//! it's done as whoever invited, when the invitation is used, by the same acts they'd do themselves.

use super::{Asker, Body, No, keepers, lifetimes, may_not, no, ok};
use crate::World;
use crate::session::{self, Session};
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::post;
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{Connection, PgConnection};
use std::sync::Arc;
use uuid::Uuid;

pub fn routes() -> Router<Arc<World>> {
    Router::new()
        .route("/invite", post(make))
        .route("/invite/about", post(about))
        .route("/invite/accept", post(accept))
        .route("/invite/revoke", post(revoke))
        .route("/place/invites", post(of_place))
        .route("/place/invite/revoke", post(revoke_of_place))
        .route("/place/invites/pause", post(pause))
}

/// What somebody got by an invitation, and what they were refused, as `<role>@<place>`; `member` is being in it.
#[derive(Default, Debug)]
pub struct Got {
    pub granted: Vec<String>,
    pub refused: Vec<String>,
}

pub struct Taken {
    id: Uuid,
    maker: Option<i64>,
}

/// Uses an invitation once. Whoever else uses it at the same time waits for this to be done or undone.
pub async fn take(db: &mut PgConnection, token: &str) -> Result<Taken, No> {
    let token = session::hash(token);
    let paused: Option<Option<String>> = sqlx::query_scalar(
        "select n.name from server.invite i join server.invite_place p on p.invite = i.id join server.invites_paused x using (place)
         left join named n on n.thing = p.place where i.token = $1 and x.until > now() limit 1",
    )
    .bind(&token)
    .fetch_optional(&mut *db)
    .await?;
    if let Some(name) = paused {
        return no(format!("invites to {} are paused for now", name.as_deref().unwrap_or("that place")));
    }
    let used: Option<(Uuid, Option<i64>)> =
        sqlx::query_as("update server.invite set uses = uses + 1 where token = $1 and not revoked and until > now() and uses < max_uses returning id, maker")
            .bind(&token)
            .fetch_optional(&mut *db)
            .await?;
    if let Some((id, maker)) = used {
        return Ok(Taken { id, maker });
    }
    let why: Option<String> =
        sqlx::query_scalar("select case when revoked then 'revoked' when until <= now() then 'expired' else 'used up' end from server.invite where token = $1")
            .bind(&token)
            .fetch_optional(db)
            .await?;
    no(format!("invite {}", why.as_deref().unwrap_or("unknown")))
}

async fn perform(db: &mut PgConnection, person: i64, act: &str, args: Value) -> sqlx::Result<()> {
    sqlx::query("select perform_as($1, $2, $3)").bind(person).bind(act).bind(args).execute(db).await.map(|_| ())
}

/// Whether an error says that an act isn't allowed or possible, and not that the database is in trouble.
fn words(e: sqlx::Error) -> Result<String, No> {
    let f = No::from(e);
    if f.0.is_server_error() { Err(f) } else { Ok(f.1) }
}

/// Brings a person where the invitation goes, as whoever made it.
pub async fn give(db: &mut PgConnection, invite: &Taken, person: i64) -> Result<Got, No> {
    let mut got = Got::default();
    let places: Vec<(i64, Uuid)> =
        sqlx::query_as("select p.place, t.key from server.invite_place p join thing t on t.id = p.place where p.invite = $1 order by p.place")
            .bind(invite.id)
            .fetch_all(&mut *db)
            .await?;
    for (place, key) in places {
        let Some(maker) = invite.maker else { continue };
        let mut t = db.begin().await?;
        let code = session::secret();
        let into = async {
            // The world lets somebody in by a code that a member made; this one is never shown to anyone.
            perform(&mut t, maker, "make_invite", json!({"place": place, "code": code, "uses": 1})).await?;
            perform(&mut t, person, "use_invite", json!({"code": code})).await?;
            sqlx::query("delete from invite where code = $1").bind(&code).execute(&mut *t).await?;
            sqlx::query("insert into server.received values ($1, $2, $3) on conflict do nothing").bind(person).bind(place).bind(maker).execute(&mut *t).await
        };
        match into.await {
            Ok(_) => {
                t.commit().await?;
                got.granted.push(format!("member@{key}"));
            }
            Err(e) => {
                t.rollback().await?;
                words(e)?;
                got.refused.push(format!("member@{key}"));
                continue;
            }
        }
        let roles: Vec<(i64, Uuid, Option<String>)> = sqlx::query_as(
            "select r.role, t.key, r.until::text from server.invite_role r join thing t on t.id = r.role where r.invite = $1 and r.place = $2 order by r.role",
        )
        .bind(invite.id)
        .bind(place)
        .fetch_all(&mut *db)
        .await?;
        for (role, role_key, until) in roles {
            let mut t = db.begin().await?;
            match perform(&mut t, maker, "give_role", json!({"role": role, "person": person, "until": until})).await {
                Ok(()) => {
                    t.commit().await?;
                    got.granted.push(format!("{role_key}@{key}"));
                }
                Err(e) => {
                    t.rollback().await?;
                    words(e)?;
                    got.refused.push(format!("{role_key}@{key}"));
                }
            }
        }
    }
    Ok(got)
}

#[derive(Deserialize)]
struct Grant {
    scope: Uuid,
    role: Option<Uuid>,
    /// When the role ends, in ms.
    until: Option<i64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Make {
    r#as: Uuid,
    max_uses: Option<i32>,
    lasts: Option<f64>,
    #[serde(default)]
    grants: Vec<Grant>,
}

/// One of the people a session may act as, by their key.
pub async fn person(world: &World, s: &Session, key: Uuid) -> sqlx::Result<Option<i64>> {
    sqlx::query_scalar("select t.id from server.people_of($1) p (id) join thing t using (id) where t.key = $2")
        .bind(&s.token)
        .bind(key)
        .fetch_optional(&world.reads)
        .await
}

/// Makes an invitation, by nobody if whoever runs the server does. Gives its token.
pub async fn mint(db: &mut PgConnection, maker: Option<i64>, lasts: f64, max_uses: i32) -> Result<(Uuid, String), No> {
    if !(lasts > 0.0 && lasts.is_finite()) || max_uses < 1 {
        return may_not("an invite needs a positive lifetime and use limit");
    }
    let token = session::secret();
    let id =
        sqlx::query_scalar("insert into server.invite (token, maker, until, max_uses) values ($1, $2, now() + make_interval(secs => $3), $4) returning id")
            .bind(session::hash(&token))
            .bind(maker)
            .bind(lasts)
            .bind(max_uses)
            .fetch_one(db)
            .await?;
    Ok((id, token))
}
pub fn address(origin: &str, token: &str) -> String {
    format!("{origin}/account#invite={token}")
}

async fn make(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Make>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    let Some(maker) = person(&world, s, b.r#as).await? else { return may_not("you can't invite as that being") };
    // Who may bring others into a place is the place's to say. Who may only invite them to the server is the server's.
    if b.grants.is_empty() {
        let policy = keepers::policy(&world).await?;
        if !keepers::standing(&world, s).await?.invites(&policy) {
            return may_not(if policy.invites == keepers::WhoInvites::Owner {
                "only the node's owner makes invites here"
            } else {
                "only the node's owner and admins make invites here"
            });
        }
    }
    let mut t = world.reads.begin().await?;
    let (id, token) = mint(&mut t, Some(maker), b.lasts.map_or(lifetimes::INVITE.as_secs_f64(), |l| l / 1000.0), b.max_uses.unwrap_or(1)).await?;
    for g in &b.grants {
        let place: Option<i64> =
            sqlx::query_scalar("select id from thing where key = $1 and can($2, 'invite', id)").bind(g.scope).bind(maker).fetch_optional(&mut *t).await?;
        let Some(place) = place else { return may_not("you can't invite anyone there") };
        sqlx::query("insert into server.invite_place values ($1, $2) on conflict do nothing").bind(id).bind(place).execute(&mut *t).await?;
        let Some(role) = g.role else { continue };
        let gave = sqlx::query(
            "insert into server.invite_role select $1, $2, r.thing, to_timestamp($5::float8 / 1000) from role r join thing t on t.id = r.thing join placed p on p.thing = r.thing
             where t.key = $3 and p.place = $2 and can($4, 'roles', $2) and r.rank > rank_of($4, $2)
             on conflict (invite, role) do update set until = excluded.until",
        )
        .bind(id)
        .bind(place)
        .bind(role)
        .bind(maker)
        .bind(g.until)
        .execute(&mut *t)
        .await?;
        if gave.rows_affected() == 0 {
            return may_not("you can't give that role there");
        }
    }
    t.commit().await?;
    Ok(Json(json!({"ok": true, "token": token, "link": address(&world.origin, &token), "id": id})))
}

#[derive(Deserialize)]
struct Token {
    token: String,
    r#as: Option<Uuid>,
}

/// What an invitation is to, for the page that opens it, without using it.
async fn about(State(world): State<Arc<World>>, Body(b): Body<Token>) -> Result<Json<Value>, No> {
    let found: Option<Value> = sqlx::query_scalar(
        "select jsonb_build_object('live', not i.revoked and i.until > now() and i.uses < i.max_uses,
           'to', (select string_agg(n.name, ', ' order by p.place) from server.invite_place p join named n on n.thing = p.place where p.invite = i.id))
         from server.invite i where i.token = $1",
    )
    .bind(session::hash(&b.token))
    .fetch_optional(&world.reads)
    .await?;
    Ok(Json(found.unwrap_or(json!({"live": false, "to": null}))))
}

/// Uses one for an account that's already there.
async fn accept(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Token>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    let person = match b.r#as {
        Some(key) => person(&world, s, key).await?,
        None => sqlx::query_scalar("select min(id) from server.people_of($1) p (id)").bind(&s.token).fetch_one(&world.reads).await?,
    };
    let Some(person) = person else { return no("this account has no being to join as") };
    let mut t = world.acts_db.begin().await?;
    let taken = take(&mut t, &b.token).await?;
    let got = give(&mut t, &taken, person).await?;
    t.commit().await?;
    Ok(Json(json!({"ok": true, "granted": got.granted, "refused": got.refused})))
}

async fn revoke(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Token>) -> Result<Json<Value>, No> {
    let s = asker.session()?;
    let done = sqlx::query("update server.invite set revoked = true where token = $1 and maker in (select server.people_of($2))")
        .bind(session::hash(&b.token))
        .bind(&s.token)
        .execute(&world.reads)
        .await?;
    if done.rows_affected() == 0 { may_not("not your invite") } else { Ok(ok()) }
}

/// Everything about an invitation but its token, for whoever looks after them. Goes before `where` on `i`.
pub const SHOWN: &str =
    "select jsonb_build_object('id', i.id, 'by', m.name, 'made', server.ms(i.made_at), 'expires', server.ms(i.until), 'uses', i.uses, 'maxUses', i.max_uses,
    'to', (select string_agg(n.name, ', ' order by p.place) from server.invite_place p join named n on n.thing = p.place where p.invite = i.id),
    'state', case when i.revoked then 'revoked' when i.until <= now() then 'expired' when i.uses >= i.max_uses then 'used up' else 'live' end)
  from server.invite i left join named m on m.thing = i.maker";

#[derive(Deserialize)]
struct Place {
    place: Uuid,
    /// An invitation.
    id: Option<Uuid>,
    /// Paused until then, in ms; not at all if null.
    until: Option<i64>,
}

/// The place, if one of the people the session may act as looks after it: they may send away whoever an invitation
/// brings, so they may stop the invitation too.
async fn looked_after(world: &World, asker: &Asker, place: Uuid) -> Result<i64, No> {
    let id: Option<i64> =
        sqlx::query_scalar("select t.id from thing t where t.key = $1 and exists (select 1 from server.people_of($2) p (id) where can(p.id, 'expel', t.id))")
            .bind(place)
            .bind(&asker.session()?.token)
            .fetch_optional(&world.reads)
            .await?;
    id.ok_or(No(StatusCode::FORBIDDEN, "only those who may send people away from a place look after its invites".into()))
}

async fn of_place(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Place>) -> Result<Json<Value>, No> {
    let place = looked_after(&world, &asker, b.place).await?;
    let sql = format!("{SHOWN} where exists (select 1 from server.invite_place p where p.invite = i.id and p.place = $1) order by i.id");
    let all: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql)).bind(place).fetch_all(&world.reads).await?;
    let paused: Option<i64> = sqlx::query_scalar("select server.ms(until) from server.invites_paused where place = $1 and until > now()")
        .bind(place)
        .fetch_optional(&world.reads)
        .await?;
    Ok(Json(json!({"ok": true, "invites": all, "paused": paused})))
}

async fn revoke_of_place(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Place>) -> Result<Json<Value>, No> {
    let place = looked_after(&world, &asker, b.place).await?;
    let done = sqlx::query(
        "update server.invite i set revoked = true where id = $1 and exists (select 1 from server.invite_place p where p.invite = i.id and p.place = $2)",
    )
    .bind(b.id)
    .bind(place)
    .execute(&world.reads)
    .await?;
    if done.rows_affected() == 0 { Err(No(StatusCode::NOT_FOUND, "no such invite".into())) } else { Ok(ok()) }
}

async fn pause(State(world): State<Arc<World>>, asker: Asker, Body(b): Body<Place>) -> Result<Json<Value>, No> {
    let place = looked_after(&world, &asker, b.place).await?;
    let sql = match b.until {
        Some(_) => "insert into server.invites_paused values ($1, to_timestamp($2::float8 / 1000)) on conflict (place) do update set until = excluded.until",
        None => "delete from server.invites_paused where place = $1 and $2::int8 is null",
    };
    sqlx::query(sql).bind(place).bind(b.until).execute(&world.reads).await?;
    Ok(ok())
}
