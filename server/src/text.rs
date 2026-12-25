//! Text that several people write at once: Yjs, by its Rust port. A client sends what it changed; it's merged
//! with what others did, and passed on as the change it is.
//!
//! The words are also changed by acts that know nothing of this (`change`). What such an act did is found by
//! comparing, and goes in as an edit of its own before the next one.

use crate::World;
use crate::acts::Job;
use crate::query::{Refusal, bad, nothing};
use base64::Engine;
use quick_cache::sync::Cache;
use serde_json::{Value, json};
use std::sync::Arc;
use tokio::sync::Mutex;
use yrs::updates::decoder::Decode;
use yrs::{Doc, GetString, OffsetKind, Options, ReadTxn, Text, TextRef, Transact, Update};

pub struct Texts(Cache<i64, Arc<Mutex<Merged>>>);

/// A text as merged up to a version. Lost with the process, and made again from the edits.
struct Merged {
    version: i32,
    doc: Doc,
    text: TextRef,
    /// What each transaction changed, since it was last asked.
    changes: Changes,
}
type Changes = Arc<std::sync::Mutex<Vec<Vec<u8>>>>;

impl Merged {
    fn new() -> Self {
        let doc = Doc::with_options(Options { offset_kind: OffsetKind::Bytes, ..Default::default() });
        let text = doc.get_or_insert_text("body");
        let changes = Changes::default();
        let to = changes.clone();
        doc.observe_update_v1("changes", move |_, e| to.lock().unwrap().push(e.update.clone())).expect("nothing else has the document");
        Merged { version: 0, doc, text, changes }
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
    /// Changes only what's between the parts both have at their ends.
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
        let mut t = self.doc.transact_mut();
        if a.len() > end {
            self.text.remove_range(&mut t, start as u32, (a.len() - end) as u32);
        }
        if b.len() > end {
            self.text.insert(&mut t, start as u32, &b[..b.len() - end]);
        }
    }
}

impl Texts {
    pub fn new(size: usize) -> Self {
        Texts(Cache::new(size))
    }
}

/// `{"thing": key, "edit": base64}`, where the edit is a Yjs update (v1) of a document whose text is `body`. Without
/// an edit, it makes sure the edits say what the words are, which is where a client starts from.
pub async fn merge(world: &World, job: &Job) -> Result<Value, Refusal> {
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
    let slot = world.texts.0.get_or_insert_with(&thing, || Ok::<_, Refusal>(Arc::new(Mutex::new(Merged::new()))))?;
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

async fn write(world: &World, job: &Job, thing: i64, m: &mut Merged, edit: Option<&[u8]>) -> Result<Value, Refusal> {
    // One statement, so that the words and the edits are of one moment.
    let rows: Vec<(String, i32, Option<i32>, Option<Vec<u8>>)> = sqlx::query_as(
        "select s.body, s.version, e.version, e.edit from said s left join said_edit e on e.thing = s.thing and e.version > $2 and e.format = 'yjs' where s.thing = $1 order by e.version",
    )
    .bind(thing)
    .bind(m.version)
    .fetch_all(&world.reads)
    .await?;
    let Some((body, version)) = rows.first().map(|r| (r.0.clone(), r.1)) else {
        return Err(Refusal::No("AN404", "there are no words in it".into()));
    };
    for r in &rows {
        if let (Some(v), Some(e)) = (r.2, &r.3) {
            if !m.take(e) {
                tracing::error!("an edit of a text can't be read");
            }
            m.version = v;
        }
    }
    m.changes.lock().unwrap().clear();
    m.become_(&body);
    if let Some(e) = edit
        && !m.take(e)
    {
        return Err(bad("\"edit\" is not a Yjs update, or goes on from one that never came"));
    }
    let changes = std::mem::take(&mut *m.changes.lock().unwrap());
    let new = match &changes[..] {
        // All of it was there already.
        [] => return Ok(Value::Null),
        [one] => one.clone(),
        more => yrs::merge_updates_v1(more).map_err(|_| bad("\"edit\" is not a Yjs update"))?,
    };
    let body = m.body();
    let hex: String = new.iter().fold("\\x".to_owned(), |mut s, b| {
        use std::fmt::Write;
        let _ = write!(s, "{b:02x}");
        s
    });
    let args = json!({"thing": thing, "version": version + 1, "format": "yjs", "edit": hex, "body": body});
    let (done, _) = tokio::sync::mpsc::unbounded_channel();
    let take = Job { person: job.person, act: "take_edit".into(), args, request: job.request, done };
    crate::acts::alone(world, &take).await?;
    m.version = version + 1;
    Ok(Value::Null)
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
}
