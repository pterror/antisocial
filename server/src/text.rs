//! Text that several people write at once: Yjs, by its Rust port. A client sends what it changed; it's merged
//! with what others did, and passed on as the change it is.
//!
//! The words are also changed by acts that know nothing of this (`change`). What such an act did is found by
//! comparing, and goes in as an edit of its own before the next one.
//!
//! What an edit costs goes by its own size. It's only added to the others (`said_edit`), and what the words are now is
//! written down a while later, the longer the text the later (`settle`). When the edits since the last time have grown as
//! long as all that was before them, one with everything in it takes their place. A client that was away for however
//! long can still go on from any of them: Yjs remembers of what was deleted that it was there.

use crate::World;
use crate::acts::{Got, Job};
use crate::query::{Refusal, bad, nothing};
use base64::Engine;
use quick_cache::sync::Cache;
use rustc_hash::FxHashMap;
use serde_json::{Value, json};
use sqlx::Row;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Mutex, Notify};
use tokio::time::{Instant, sleep_until};
use yrs::types::text::YChange;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, GetString, OffsetKind, Options, Out, ReadTxn, Text, TextRef, Transact, Update};

pub struct Texts {
    merged: Cache<i64, Arc<Mutex<Merged>>>,
    /// When to write down what these say.
    due: std::sync::Mutex<FxHashMap<i64, Instant>>,
    wake: Notify,
}

/// A text as merged up to a version. Lost with the process, and made again from the edits.
struct Merged {
    /// The last edit it has. Below 0, not even the words that edits begin with.
    version: i32,
    doc: Doc,
    text: TextRef,
    /// What each transaction changed, since it was last asked.
    changes: Changes,
    /// How long the last edit is that has all before it, and those after it together.
    whole: usize,
    since: usize,
}
type Changes = Arc<std::sync::Mutex<Vec<Vec<u8>>>>;

impl Merged {
    fn new() -> Self {
        let doc = Doc::with_options(Options { offset_kind: OffsetKind::Bytes, ..Default::default() });
        let text = doc.get_or_insert_text("body");
        let changes = Changes::default();
        let to = changes.clone();
        doc.observe_update_v1("changes", move |_, e| to.lock().unwrap().push(e.update.clone())).expect("nothing else has the document");
        Merged { version: -1, doc, text, changes, whole: 0, since: 0 }
    }
    fn take(&self, edit: &[u8]) -> bool {
        let Ok(u) = Update::decode_v1(edit) else { return false };
        // The transaction ends, and says what it changed, before the document is looked at.
        let ok = self.doc.transact_mut().apply_update(u).is_ok();
        ok && !self.doc.transact().has_missing_updates()
    }
    fn body(&self) -> String {
        self.text.get_string(&self.doc.transact())
    }
    /// Changes only what's between the parts both have at their ends, and nothing that isn't words.
    fn become_(&self, to: &str) {
        let from = self.body();
        if from == to {
            return;
        }
        let ends = |a: &str, b: &str| {
            let mut n = a.bytes().zip(b.bytes()).take_while(|(x, y)| x == y).count();
            while !a.is_char_boundary(n) || !b.is_char_boundary(n) {
                n -= 1;
            }
            n
        };
        let start = ends(&from, to);
        let (a, b) = (&from[start..], &to[start..]);
        let mut end = a.bytes().rev().zip(b.bytes().rev()).take_while(|(x, y)| x == y).count();
        while !a.is_char_boundary(a.len() - end) || !b.is_char_boundary(b.len() - end) {
            end -= 1;
        }
        let gone = start..start + a.len() - end;
        // Where the words stand. What's put between them (an embed) is one long, and no part of what a text says.
        let (mut at, mut words) = (0, 0);
        let mut stand: Vec<(usize, usize, usize)> = vec![];
        for d in self.text.diff(&self.doc.transact(), YChange::identity) {
            if let Out::Any(Any::String(s)) = &d.insert {
                stand.push((words, at, s.len()));
                (at, words) = (at + s.len(), words + s.len());
            } else {
                at += 1;
            }
        }
        let place = stand.iter().find(|w| w.0 + w.2 >= start).map_or(at, |w| w.1 + start - w.0);
        let mut t = self.doc.transact_mut();
        for (words, at, long) in stand.into_iter().rev() {
            let (from, to) = (gone.start.max(words), gone.end.min(words + long));
            if from < to {
                self.text.remove_range(&mut t, (at + from - words) as u32, (to - from) as u32);
            }
        }
        if b.len() > end {
            self.text.insert(&mut t, place as u32, &b[..b.len() - end]);
        }
    }
}

impl Texts {
    pub fn new(size: usize) -> Self {
        Texts { merged: Cache::new(size), due: Default::default(), wake: Notify::new() }
    }
    fn of(&self, thing: i64) -> Arc<Mutex<Merged>> {
        self.merged.get_or_insert_with(&thing, || Ok::<_, Infallible>(Arc::new(Mutex::new(Merged::new())))).unwrap_or_else(|e| match e {})
    }
    fn due(&self, thing: i64, after: Duration) {
        self.due.lock().unwrap().entry(thing).or_insert_with(|| Instant::now() + after);
        self.wake.notify_one();
    }
    /// One that's due, or when the next one is.
    fn next(&self) -> Result<i64, Option<Instant>> {
        let mut due = self.due.lock().unwrap();
        let (thing, at) = due.iter().min_by_key(|d| d.1).map(|d| (*d.0, *d.1)).ok_or(None)?;
        if at > Instant::now() {
            return Err(Some(at));
        }
        due.remove(&thing);
        Ok(thing)
    }
}

/// `{"thing": key, "edit": base64}`, where the edit is a Yjs update (v1) of a document whose text is `body`. Without
/// an edit, it makes sure the edits say what the words are, which is where a client starts from.
pub async fn merge(world: &World, job: &Job) -> Got {
    let key = job.args.get("thing").and_then(crate::query::uuid).ok_or_else(|| bad("merge needs \"thing\""))?;
    let edit = match job.args.get("edit") {
        None | Some(Value::Null) => None,
        Some(v) => Some(v.as_str().and_then(|s| base64::prelude::BASE64_STANDARD.decode(s).ok()).ok_or_else(|| bad("\"edit\" is base64"))?),
    };
    let thing = world.keys.id(key).await?.ok_or_else(nothing)?;
    // Before anything is spent on it, and so that a refusal doesn't tell what's there.
    let (may, sees): (Option<bool>, Option<bool>) =
        sqlx::query_as("select can($1, 'write', $2), can($1, 'see', $2)").bind(job.person).bind(thing).fetch_one(&world.reads).await?;
    if may != Some(true) {
        return Err(if sees == Some(true) { Refusal::No("AN403", "you may not write this".into()) } else { nothing() });
    }
    let slot = world.texts.of(thing);
    let mut m = slot.lock().await;
    let mut tries = 0;
    loop {
        let r = write(world, job, thing, &mut m, edit.as_deref()).await;
        if r.is_err() {
            // It has taken in what wasn't written.
            *m = Merged::new();
        }
        tries += 1;
        match r {
            Err(Refusal::No("AN409", _)) if tries < 5 => {}
            r => return r,
        }
    }
}

/// What a text is by now, besides what's in `Merged`.
struct Now {
    /// How many edits the words that are written down have.
    settled: i32,
    /// Something reads the words before they count.
    attended: bool,
}

/// Takes in what was written since. What an act did that knows nothing of edits is there as changes that aren't one yet.
async fn catch_up(world: &World, thing: i64, m: &mut Merged) -> Result<Now, Refusal> {
    // One statement, so that the words and the edits are of one moment.
    let rows = sqlx::query(
        "select s.version as settled, (select is_attended($1)) as attended,
           case when s.version > $2 and s.version > coalesce((select max(x.version) from said_edit x where x.thing = $1), -1) then s.body end as body,
           e.version, e.edit, e.whole
         from said s left join said_edit e on e.thing = s.thing and e.version > $2 and e.format = 'yjs' where s.thing = $1 order by e.version",
    )
    .bind(thing)
    .bind(m.version)
    .fetch_all(&world.reads)
    .await?;
    let Some(first) = rows.first() else { return Err(Refusal::No("AN404", "there are no words in it".into())) };
    let now = Now { settled: first.get("settled"), attended: first.get("attended") };
    for r in &rows {
        let (Some(version), Some(edit)) = (r.get::<Option<i32>, _>("version"), r.get::<Option<Vec<u8>>, _>("edit")) else { continue };
        if !m.take(&edit) {
            tracing::error!("an edit of a text can't be read");
        }
        m.version = version;
        (m.whole, m.since) = if r.get("whole") { (edit.len(), 0) } else { (m.whole, m.since + edit.len()) };
    }
    m.changes.lock().unwrap().clear();
    if let Some(body) = first.get::<Option<String>, _>("body") {
        m.become_(&body);
    }
    Ok(now)
}

async fn write(world: &World, job: &Job, thing: i64, m: &mut Merged, edit: Option<&[u8]>) -> Got {
    let now = catch_up(world, thing, m).await?;
    if let Some(e) = edit
        && !m.take(e)
    {
        return Err(bad("\"edit\" is not a Yjs update, or goes on from one that never came"));
    }
    let last = m.version.max(now.settled);
    let changes = std::mem::take(&mut *m.changes.lock().unwrap());
    let new = match &changes[..] {
        // All of it was there already.
        [] => {
            m.version = last;
            return Ok((Value::Null, 0));
        }
        [one] => one.clone(),
        more => yrs::merge_updates_v1(more).map_err(|_| bad("\"edit\" is not a Yjs update"))?,
    };
    let hex: String = new.iter().fold("\\x".to_owned(), |mut s, b| {
        use std::fmt::Write;
        let _ = write!(s, "{b:02x}");
        s
    });
    let body = now.attended.then(|| m.body());
    let args = json!({"thing": thing, "version": last + 1, "format": "yjs", "edit": hex, "body": body});
    let (done, _) = tokio::sync::mpsc::unbounded_channel();
    let take = Job { person: job.person, act: "take_edit".into(), args, request: job.request, token: None, done };
    let did = crate::acts::alone(world, &take).await?;
    m.version = last + 1;
    m.since += new.len();
    let long = m.text.len(&m.doc.transact());
    world.texts.due(thing, world.config.text_every + Duration::from_secs_f64(f64::from(long) / world.config.text_rate));
    Ok(did)
}

/// Writes down what a text says, and one edit in place of many when that's worth it.
async fn settle(world: &World, thing: i64) -> Result<(), Refusal> {
    let slot = world.texts.of(thing);
    let mut m = slot.lock().await;
    let now = catch_up(world, thing, &mut m).await?;
    if now.settled > m.version {
        // An act has written the words since, which is no edit yet.
        *m = Merged::new();
        return Ok(());
    }
    let all = (m.since > m.whole).then(|| m.doc.transact().encode_state_as_update_v1(&Default::default()));
    sqlx::query("select settle_text($1, $2, $3, 'yjs', $4)").bind(thing).bind(m.version).bind(m.body()).bind(&all).execute(&world.reads).await?;
    if let Some(all) = all {
        (m.whole, m.since) = (all.len(), 0);
    }
    Ok(())
}

/// Settles texts when they're due.
pub async fn settling(world: Arc<World>) {
    loop {
        match world.texts.next() {
            Ok(thing) => {
                if let Err(e) = settle(&world, thing).await {
                    // It's still in `text_due`, and found there later.
                    tracing::warn!("writing down what a text says: {}", e.words().1);
                }
            }
            Err(at) => tokio::select! {
                _ = world.texts.wake.notified() => {}
                _ = sleep_until(at.unwrap_or_else(Instant::now)), if at.is_some() => {}
            },
        }
    }
}

/// Looks for texts that a server that's gone left behind.
pub async fn left_behind(world: &World, since: Duration) -> sqlx::Result<()> {
    let things: Vec<i64> = sqlx::query_scalar("select thing from text_due where since < now() - make_interval(secs => $1) order by since limit 1000")
        .bind(since.as_secs_f64())
        .fetch_all(&world.reads)
        .await?;
    things.into_iter().for_each(|t| world.texts.due(t, Duration::ZERO));
    Ok(())
}

/// Settles all that's still to be, before the server ends.
pub async fn settle_all(world: &World) {
    let due: Vec<i64> = world.texts.due.lock().unwrap().drain().map(|d| d.0).collect();
    for thing in due {
        if let Err(e) = settle(world, thing).await {
            tracing::warn!("writing down what a text says: {}", e.words().1);
        }
    }
}

#[test]
fn text_changes_only_where_it_differs() {
    let m = Merged::new();
    m.become_("grüße an alle");
    m.become_("grüsse an alle hier");
    assert_eq!(m.body(), "grüsse an alle hier");
    m.become_("");
    m.become_("ü");
    m.become_("ö");
    assert_eq!(m.body(), "ö");
    m.become_("one two three");
    for at in [0, 4, 9, 16] {
        m.text.insert_embed(&mut m.doc.transact_mut(), at, true);
    }
    for words in ["one 2 three", "one 2 threes", "a one 2 threes", "a threes", "", "again"] {
        m.become_(words);
        assert_eq!((m.body().as_str(), m.text.len(&m.doc.transact()) as usize), (words, words.len() + 4));
    }
}
