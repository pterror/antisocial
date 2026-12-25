//! Doing what people ask, each act once, and those of one person in the order they asked.
//!
//! A place takes one transaction at a time, since what's put in it has an order. So the acts that go to one place
//! wait in one line, and all that are waiting go into one transaction, each able to fail by itself: the disk is
//! waited for once and not once for each. With nobody else in line, an act is a transaction of its own.

use crate::World;
use crate::catalog::{Answers, Catalog, INT8S};
use crate::query::{Refusal, bad, nothing, to_ids};
use rustc_hash::FxHashMap;
use serde_json::Value;
use sqlx::{Connection, PgConnection, Row};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::mpsc;
use uuid::Uuid;

pub struct Job {
    pub person: i64,
    pub act: String,
    pub args: Value,
    pub request: Uuid,
    /// The session it came by, as `Session::token`, for acts on accounts and the server.
    pub token: Option<Arc<[u8]>>,
    pub done: mpsc::UnboundedSender<Done>,
}

pub struct Done {
    pub request: Uuid,
    /// The log has it by here.
    pub lsn: u64,
    /// Its transaction, as the log names it. 0 if nothing was written.
    pub xid: u32,
    pub got: Result<Answer, (String, String)>,
}

/// What an act returned, and its transaction.
pub type Got = Result<(Value, u32), Refusal>;

#[derive(Default)]
pub struct Answer {
    pub thing: Option<Uuid>,
    pub value: Value,
}

#[derive(Default)]
pub struct Acts {
    lines: Mutex<FxHashMap<Uuid, VecDeque<Job>>>,
}

/// The line an act waits in: that of the place it goes to, or of whoever does it. One that runs somebody's own code can
/// take long, so nobody else waits behind it. Nor behind one that isn't known here yet, which is such a one.
pub fn line(world: &World, person: Uuid, act: &str, args: &Value, request: Uuid) -> Uuid {
    if act != "merge" && world.catalog.load().acts.get(act).is_none_or(|a| a.theirs) {
        return request;
    }
    let on = if act == "merge" { "thing" } else { "place" };
    args.get(on).and_then(crate::query::uuid).unwrap_or(person)
}

pub fn submit(world: &Arc<World>, line: Uuid, job: Job) {
    let mut lines = world.acts.lines.lock().unwrap();
    match lines.entry(line) {
        std::collections::hash_map::Entry::Occupied(mut l) => l.get_mut().push_back(job),
        std::collections::hash_map::Entry::Vacant(l) => {
            l.insert([job].into());
            tokio::spawn(work(world.clone(), line));
        }
    }
}

/// More wouldn't be faster: the disk is a small part of it by then, and Postgres keeps track of 64 nested ones at once.
const TOGETHER: usize = 50;

async fn work(world: Arc<World>, line: Uuid) {
    loop {
        let some: Vec<Job> = {
            let mut lines = world.acts.lines.lock().unwrap();
            let Some(l) = lines.get_mut(&line) else { return };
            if l.is_empty() {
                lines.remove(&line);
                return;
            }
            let n = l.len().min(TOGETHER);
            l.drain(..n).collect()
        };
        let mut group = vec![];
        for mut job in some {
            let keepers_ = crate::accounts::keepers::ACTS.contains(&&*job.act);
            if job.act == "merge" || keepers_ {
                all(&world, std::mem::take(&mut group)).await;
                let got = if keepers_ { crate::accounts::keepers::act(&world, &job).await } else { crate::text::merge(&world, &job).await };
                finish(&world, vec![(job, got)]).await;
                continue;
            }
            let mut ready = prepare(&world, &mut job).await;
            if ready.is_err() && !group.is_empty() {
                // It may be about something made by one that's still waiting.
                all(&world, std::mem::take(&mut group)).await;
                ready = prepare(&world, &mut job).await;
            }
            match ready {
                Ok(()) => group.push(job),
                Err(e) => finish(&world, vec![(job, Err(e))]).await,
            }
        }
        all(&world, group).await;
    }
}

async fn prepare(world: &World, job: &mut Job) -> Result<(), Refusal> {
    // This takes the words as given, so it's for the server alone, which has merged them.
    if job.act == "take_edit" {
        return Err(Refusal::No("AN403", "text written together is changed with \"merge\"".into()));
    }
    let mut catalog = world.catalog.load_full();
    if !catalog.acts.contains_key(&job.act) {
        // The log may be about to say that it was added.
        let there: bool =
            sqlx::query_scalar("select exists (select 1 from act where name = $1 and fn is not null)").bind(&job.act).fetch_one(&world.reads).await?;
        if !there {
            return Err(Refusal::No("AN404", "nobody knows how to do that".into()));
        }
        catalog = Arc::new(Catalog::read(&world.reads).await?);
        catalog.clone().renew(&world.catalog);
    }
    let act = catalog.acts.get(&job.act).ok_or_else(nothing)?;
    if act.args.iter().any(|a| a.1 == INT8S) {
        // On a copy, so that it can be tried again.
        let mut args = job.args.clone();
        to_ids(&mut args, &act.args, &world.keys, false).await?;
        job.args = args;
    } else if !job.args.is_object() {
        return Err(bad("the arguments are an object"));
    }
    Ok(())
}

async fn perform(db: &mut PgConnection, job: &Job) -> sqlx::Result<(Value, u32)> {
    let r = sqlx::query("select did, pg_current_xact_id_if_assigned()::text from (select perform_as($1, $2, $3, $4) as did offset 0) d")
        .bind(job.person)
        .bind(&job.act)
        .bind(&job.args)
        .bind(job.request)
        .fetch_one(db)
        .await?;
    // The log has the lower half of it.
    let xid = r.get::<Option<String>, _>(1).and_then(|x| x.parse::<u64>().ok()).map_or(0, |x| x as u32);
    Ok((r.get::<Option<Value>, _>(0).unwrap_or_default(), xid))
}

async fn all(world: &World, jobs: Vec<Job>) {
    if jobs.is_empty() {
        return;
    }
    let mut got: Vec<Option<Got>> = jobs.iter().map(|_| None).collect();
    if jobs.len() > 1
        && let Err(e) = together(world, &jobs, &mut got).await
    {
        tracing::debug!("a group of acts is done one by one: {e}");
        got.iter_mut().for_each(|g| *g = None);
    }
    for (job, got) in jobs.iter().zip(&mut got) {
        if got.is_none() {
            *got = Some(alone(world, job).await);
        }
    }
    finish(world, jobs.into_iter().zip(got.into_iter().flatten()).collect()).await;
}

async fn together(world: &World, jobs: &[Job], got: &mut [Option<Got>]) -> sqlx::Result<()> {
    let mut db = world.acts_db.acquire().await?;
    let mut t = db.begin().await?;
    for (job, got) in jobs.iter().zip(got) {
        let mut one = t.begin().await?;
        match perform(&mut one, job).await {
            Ok(v) => {
                one.commit().await?;
                *got = Some(Ok(v));
            }
            // Whatever it was, it's found out alone, where it can wait for others and be tried again.
            Err(sqlx::Error::Database(_)) => one.rollback().await?,
            Err(e) => return Err(e),
        }
    }
    t.commit().await
}

/// One act by itself, again as long as what stopped it was only somebody else at the same moment.
pub async fn alone(world: &World, job: &Job) -> Got {
    let mut tries = 0;
    loop {
        let theirs = world.catalog.load().acts.get(&job.act).is_some_and(|a| a.theirs);
        let e = match if theirs { &world.makers_db } else { &world.acts_db }.acquire().await {
            Ok(mut db) => match perform(&mut db, job).await {
                Ok(v) => return Ok(v),
                Err(e) => e,
            },
            Err(e) => e,
        };

        let again = match &e {
            // Deadlock, serialization, a lock not given.
            sqlx::Error::Database(d) => matches!(d.code().as_deref(), Some("40P01" | "40001" | "55P03")),
            // Somebody's code that didn't stop when told to takes its connection with it, and would do so again.
            sqlx::Error::Io(_) | sqlx::Error::PoolClosed | sqlx::Error::WorkerCrashed => !theirs,
            _ => false,
        };
        tries += 1;
        if !again || tries == 5 {
            return Err(refusal(e));
        }
        tokio::time::sleep(Duration::from_millis(1 << tries)).await;
    }
}

/// What to tell somebody about an error of the database's: what the schema said for them to read, and of anything
/// else only what sort it is.
pub fn refusal(e: sqlx::Error) -> Refusal {
    let Some(d) = e.as_database_error() else { return Refusal::Broken(e) };
    let known = ["AN400", "AN403", "AN404", "AN307", "AN409", "AN410"];
    let code = d.code().unwrap_or_default();
    if let Some(k) = known.iter().find(|k| **k == code) {
        return Refusal::No(k, d.message().to_owned());
    }
    match &code[..2.min(code.len())] {
        // Bad values, broken constraints, and arguments of the wrong type.
        "22" | "23" | "42" => {
            tracing::debug!("an act's arguments: {e}");
            Refusal::No("AN400", "that isn't possible with these values".into())
        }
        // What somebody's own code raises.
        "P0" | "AN" => Refusal::No("AN400", d.message().to_owned()),
        "57" => Refusal::No("AN503", "this took too long".into()),
        _ => Refusal::Broken(e),
    }
}

async fn finish(world: &World, jobs: Vec<(Job, Got)>) {
    let lsn = if jobs.iter().any(|j| j.1.is_ok()) {
        let sql = format!("select {}::text", world.about.lsn);
        crate::db::sql(&sql).fetch_one(&world.reads).await.map_or(0, |r| crate::db::parse_lsn(r.get(0)))
    } else {
        0
    };
    let catalog = world.catalog.load();
    for (job, got) in jobs {
        let xid = got.as_ref().map_or(0, |g| g.1);
        let got = match got {
            Ok((value, _)) => Ok(answer(world, &catalog, &job, value).await),
            Err(e) => {
                let (code, why) = e.words();
                Err((code.to_owned(), why))
            }
        };
        let _ = job.done.send(Done { request: job.request, lsn, xid, got });
    }
}

async fn answer(world: &World, catalog: &Catalog, job: &Job, value: Value) -> Answer {
    let answers = catalog.acts.get(&job.act).map_or(Answers::Other, |a| a.answers);
    let id = value.as_i64().filter(|_| answers != Answers::Other);
    let Some(id) = id else { return Answer { thing: None, value } };
    if answers == Answers::Maybe {
        let sees = sqlx::query_scalar::<_, Option<bool>>("select can($1, 'see', $2)").bind(job.person).bind(id).fetch_one(&world.reads).await;
        if !matches!(sees, Ok(Some(true))) {
            return Answer { thing: None, value };
        }
    }
    let thing = world.keys.keys([id]).await.ok().and_then(|k| k.get(&id).copied());
    Answer { thing, value: if answers == Answers::Maybe { value } else { Value::Null } }
}
