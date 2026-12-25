//! Who has what open, and what each change means to them.
//!
//! One task owns all of it and goes through the log in order, so nothing here is locked and everybody hears of
//! things in the order they happened. It never waits for one person: what has to be worked out for somebody alone
//! is done elsewhere, and what happened in the meantime is made up for when it's back.
//!
//! What clients get about a change is read once for everyone, from the tables, at a moment after it was committed.
//! By then somebody may have lost the right to see it. So before anything goes out, the log is read up to that
//! moment, and those whose rights it touches are set aside until it's known what they may still see.

use crate::World;
use crate::catalog::{Catalog, Column};
use crate::db::Seen;
use crate::now;
use crate::query::{Answer, AnswerRow, Asked, Asker, Item, Kind, Live, Query, Refusal, RowId, Side, Val};
use crate::wal::{Did, Op, Row, Wal};
use axum::extract::ws::Utf8Bytes;
use rustc_hash::{FxHashMap, FxHashSet, FxHasher};
use serde_json::{Map, Value, json};
use slab::Slab;
use sqlx::Row as _;
use std::collections::{BinaryHeap, VecDeque};
use std::fmt::Write;
use std::hash::BuildHasherDefault;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

type IndexMap<K, V> = indexmap::IndexMap<K, V, BuildHasherDefault<FxHasher>>;
type IndexSet<K> = indexmap::IndexSet<K, BuildHasherDefault<FxHasher>>;

pub struct NewConn {
    pub person: Option<(i64, Uuid)>,
    pub account: Option<Uuid>,
    /// As the log writes it.
    pub session: Option<String>,
    pub out: mpsc::Sender<Utf8Bytes>,
    pub kill: CancellationToken,
}

pub enum Cmd {
    Connect(NewConn, oneshot::Sender<usize>),
    Disconnect(usize),
    Open {
        conn: usize,
        n: i64,
        asked: Asked,
        have: Option<Vec<(RowId, u64)>>,
    },
    Close {
        conn: usize,
        n: i64,
    },
    /// An act of theirs is in the log by here.
    Acted {
        conn: usize,
        request: Uuid,
        lsn: u64,
        xid: u32,
    },
    /// Something that isn't in the log: a right that ended with time, or somebody arriving somewhere.
    Rows(Vec<Row>),
    Loaded {
        view: usize,
        gen_: u64,
        asks: u64,
        theirs: bool,
        got: Result<Box<Loaded>, Refusal>,
    },
    /// Who may look into a place, and whether there's something in it that not everyone who may does see.
    Checked {
        views: Vec<(usize, u64, u64)>,
        got: Option<(Arc<Seen>, FxHashSet<i64>, bool)>,
    },
}

/// A view's answer, ready to send.
pub struct Loaded {
    seen: Arc<Seen>,
    refusers: Vec<i64>,
    above: Vec<i64>,
    message: Utf8Bytes,
    /// It says nothing that the client doesn't have.
    same: bool,
    rows: Vec<Held>,
    names: Vec<i64>,
    when: Vec<(Column, i64)>,
    /// The places whose arrivals it hears of.
    places: Vec<i64>,
    floor: i64,
    tail: bool,
    /// What the client now has of it, to send only differences from.
    has: Vec<(RowId, u64)>,
    /// What it had before.
    had: Vec<(RowId, u64)>,
    whole: bool,
    /// What was asked, made anew for tables that are others by now.
    asked: Option<Asked>,
    /// Only some rows were asked for again; the rest of what's known stays.
    part: bool,
    lost: Vec<i64>,
    /// How much is new in each place, of which `message` says nothing yet: what the client counted meanwhile isn't known here.
    counts: Vec<Count>,
}

struct Count {
    place: i64,
    id: RowId,
    version: u64,
    json: String,
    /// Where the newest is that's counted.
    last: i64,
}

/// What a client counts on from in a place.
struct Counted {
    seen: Arc<Seen>,
    last: i64,
    /// It has counted something since.
    more: bool,
}

struct Held {
    thing: i64,
    place: i64,
    pos: i64,
    author: Option<i64>,
    owner: Option<i64>,
    /// Seen by whoever sees into its place.
    shared: bool,
    parts: Vec<i64>,
}

struct Conn {
    person: Option<i64>,
    key: Option<Uuid>,
    account: Option<Uuid>,
    session: Option<String>,
    out: mpsc::Sender<Utf8Bytes>,
    kill: CancellationToken,
    /// Whose things they may not see, and as of when.
    refusers: Vec<i64>,
    refusers_seen: Arc<Seen>,
    views: FxHashMap<i64, usize>,
    /// The last message that went to everyone concerned, so that it goes to each just once.
    stamp: u64,
    /// How many messages about changes it got.
    told: u64,
    loading: usize,
    /// Acts of theirs that everything they have open will show once it's loaded.
    waiting: Vec<Waiting>,
}

/// An act that a connection isn't told is shown yet.
struct Waiting {
    request: Uuid,
    /// How far had been passed on when it was.
    seq: u64,
    /// What was being worked out then: each view, and which of its `answered` will have it.
    views: Vec<(usize, u64, u64)>,
    /// When counts that it changed go out, if they were put off.
    counts: Option<Instant>,
}

struct View {
    gen_: u64,
    conn: usize,
    n: i64,
    asked: Arc<Asked>,
    /// Told of changes. Otherwise it's being worked out what they may see.
    live: bool,
    /// Something is being worked out for it since this point in `recent`.
    loading: Option<u64>,
    /// Goes up with everything that's asked for it, so that the answer to what's asked no longer is known.
    asks: u64,
    /// It waits for its turn, or is being read.
    queued: bool,
    reading: bool,
    /// What it's known by now already has everything this saw.
    seen: Arc<Seen>,
    /// It was known at this moment that the place it is of may be looked into, and no more than that.
    checked: Arc<Seen>,
    /// What had been put off and went out to others while it was set aside.
    owed: Vec<(i64, Aspects)>,
    things: IndexSet<i64>,
    above: Vec<i64>,
    names: Vec<i64>,
    when: Vec<(Column, i64)>,
    places: Vec<i64>,
    tail: bool,
    floor: i64,
    /// Whether some row of it can be seen or not for reasons of its own.
    ruled: bool,
    has: Vec<(RowId, u64)>,
    again: Again,
    ran: Instant,
    scheduled: bool,
    /// How many times it has been worked out what's in it.
    answered: u64,
    /// The first of what is about to be passed on to it that it had missed, in `recent`.
    missed: Option<u64>,
    /// It has been answered before.
    known: bool,
    /// What it was last answered with, and how much their connection had been told by then: a client takes what it's
    /// told for all its views that it concerns.
    last: Option<(u64, u64)>,
    /// Of `Live::Unread`, by place.
    counted: FxHashMap<i64, Counted>,
}

#[derive(Default, Clone, Debug, PartialEq)]
enum Again {
    #[default]
    No,
    /// These places' counts.
    Some(Vec<i64>),
    All,
}

/// A few views, or many.
#[derive(Default)]
struct Views(IndexSet<usize>, smallvec::SmallVec<[u32; 4]>);
impl Views {
    fn add(&mut self, v: usize) {
        if !self.0.is_empty() {
            self.0.insert(v);
        } else if !self.1.contains(&(v as u32)) {
            self.1.push(v as u32);
            if self.1.len() > 16 {
                self.0 = std::mem::take(&mut self.1).into_iter().map(|v| v as usize).collect();
            }
        }
    }
    fn remove(&mut self, v: usize) -> bool {
        self.0.swap_remove(&v);
        self.1.retain(|x| *x as usize != v);
        self.0.is_empty() && self.1.is_empty()
    }
    fn iter(&self) -> impl Iterator<Item = usize> + '_ {
        self.0.iter().copied().chain(self.1.iter().map(|v| *v as usize))
    }
}

struct Viewer {
    conn: usize,
    /// It shares what's kept about the place's newest things, from this position on.
    floor: i64,
    /// Hears of arrivals; otherwise only of what it has.
    tail: bool,
    /// Wants to know that there's something new, not what.
    counts: bool,
    /// Shows what was removed and keeps its place.
    removed: bool,
    only: Only,
}

/// What of a place's a view is of.
#[derive(Clone, PartialEq)]
enum Only {
    All,
    /// What has a rank.
    Arranged,
    /// What others can be in.
    Holds,
    /// What has all of this.
    Has(Arc<[String]>),
}

/// A place somebody has open.
#[derive(Default)]
struct Place {
    viewers: IndexMap<usize, Viewer>,
    /// Its newest things that whoever sees into it sees, so that not everyone who has it open needs their own list.
    rows: FxHashMap<i64, TailRow>,
}
struct TailRow {
    pos: i64,
    author: Option<i64>,
    owner: Option<i64>,
}

#[derive(Clone)]
struct Work {
    seq: u64,
    xid: u32,
    row: Row,
    only: Option<Arc<FxHashSet<usize>>>,
}

struct Recent {
    seq: u64,
    at: Instant,
    xid: u32,
    rows: Vec<Row>,
    /// What came of who stands how to what in these rows, once that has been looked up.
    came: Option<Relevant>,
}

/// Whom something is for.
#[derive(Clone, Debug)]
enum To {
    All,
    Only(FxHashSet<usize>),
}
impl To {
    fn of(w: &Work) -> To {
        w.only.as_ref().map_or(To::All, |o| To::Only((**o).clone()))
    }
    fn has(&self, v: usize) -> bool {
        match self {
            To::All => true,
            To::Only(o) => o.contains(&v),
        }
    }
    fn add(&mut self, other: To) {
        match (&mut *self, other) {
            (To::All, _) => {}
            (_, To::All) => *self = To::All,
            (To::Only(a), To::Only(b)) => a.extend(b),
        }
    }
}

/// Things, and for whom each is news. What a view missed is passed on together with what's new to everyone, and one may
/// have to do with a thing that the other is about as well.
#[derive(Default)]
struct News(FxHashMap<i64, To>);
impl News {
    fn add(&mut self, thing: i64, to: To) {
        self.0.entry(thing).or_insert_with(|| To::Only(Default::default())).add(to);
    }
    fn all(&mut self, things: impl IntoIterator<Item = i64>) {
        things.into_iter().for_each(|t| self.add(t, To::All));
    }
    fn has(&self, thing: i64, view: usize) -> bool {
        self.0.get(&thing).is_some_and(|to| to.has(view))
    }
    fn to_all(&self, thing: i64) -> bool {
        matches!(self.0.get(&thing), Some(To::All))
    }
}

/// What of a thing changed.
#[derive(Clone, Default, Debug)]
struct Aspects {
    counts: bool,
    refers: bool,
    parts: bool,
    sealed: bool,
    author: bool,
    has: bool,
    kinds: Vec<Arc<str>>,
}
impl Aspects {
    fn add(&mut self, o: Aspects) {
        self.counts |= o.counts;
        self.refers |= o.refers;
        self.parts |= o.parts;
        self.sealed |= o.sealed;
        self.author |= o.author;
        self.has |= o.has;
        for k in o.kinds {
            if !self.kinds.contains(&k) {
                self.kinds.push(k);
            }
        }
    }
    fn is_empty(&self) -> bool {
        !(self.counts || self.refers || self.parts || self.sealed || self.author || self.has) && self.kinds.is_empty()
    }
}

/// One change to a thing's place in something: by which transaction, whether it came to be there, and whom it's told.
type Turn = (u32, bool, To);

/// What some rows of the log come to.
#[derive(Default)]
struct Plan {
    arrivals: IndexMap<(i64, i64), To>,
    /// What happened to those in their places, in turn.
    placed: FxHashMap<(i64, i64), Vec<Turn>>,
    dirty: IndexMap<i64, (Aspects, To)>,
    mine: FxHashSet<(i64, i64)>,
    people: FxHashSet<i64>,
    /// Someone in a place where they're known otherwise, or were.
    known: FxHashSet<(i64, i64)>,
    /// Things with another name or picture than before, which people may appear as.
    renamed: FxHashSet<i64>,
    gone: FxHashSet<i64>,
    /// Things made just now.
    born: News,
    /// Things that may be seen by others than before.
    turned: News,
    texts: Vec<(i64, i32)>,
    /// What changes so often that it may be put off, and by which transaction.
    often: Vec<(i64, u32)>,
    files: Vec<String>,
    /// Things whose rules about groups changed: whether for seeing, or only for something else.
    rules: Vec<(u32, i64, bool)>,
    /// Things with rules of their own, or that had some.
    ruled: News,
    /// Things that came to be somewhere else.
    moved: Vec<(u32, i64)>,
    /// Those for whom something they may do changed.
    persons: Vec<(u32, i64)>,
    stands: Vec<(u32, String, i64, Option<i64>)>,
    /// What came of `stands`.
    came: Relevant,
    everyone: Option<u32>,
    again: FxHashSet<(u32, usize)>,
    /// Those of what's dirty of which something had been put off.
    late: FxHashSet<i64>,
    recount: Vec<(usize, Option<i64>)>,
    /// What says something else than before to a search.
    words: Vec<(i64, To)>,
    notice: FxHashSet<i64>,
    /// Tables that are others than before.
    reshaped: Vec<(Arc<crate::catalog::Table>, To)>,
}

pub struct Hub {
    world: Arc<World>,
    me: mpsc::Sender<Cmd>,
    wal: mpsc::Receiver<Wal>,
    conns: Slab<Conn>,
    views: Slab<View>,
    gen_: u64,
    stamp: u64,
    places: FxHashMap<i64, Place>,
    /// The places whose newest a thing is among.
    tail_of: FxHashMap<i64, smallvec::SmallVec<[i64; 1]>>,
    /// Whom somebody refuses, by connection, of those who are connected.
    refused: FxHashMap<i64, Views>,
    things: FxHashMap<i64, Views>,
    above: FxHashMap<i64, Views>,
    names: FxHashMap<i64, Views>,
    /// The places among whose newest is something of theirs, and how many.
    authors: FxHashMap<i64, FxHashMap<i64, u32>>,
    when: FxHashMap<(Column, i64), Views>,
    persons: FxHashMap<i64, Views>,
    sessions: FxHashMap<String, Views>,
    pending: Vec<Work>,
    recent: VecDeque<Recent>,
    /// Since when views are being worked out, and how many.
    loading: std::collections::BTreeMap<u64, (usize, Instant)>,
    /// Views to be read, and those of others' code. Everyone can open theirs at the same moment, as after a restart:
    /// that takes as long as it takes, and leaves some connections to what's quick, such as rights and signing in.
    turns: [Turns; 2],
    seq: u64,
    /// How far in `recent` it has been looked up what came of it.
    came: u64,
    /// How far the log has been read, and how far it has been passed on.
    read: u64,
    did: u64,
    /// Transactions read ahead and not yet passed on.
    ahead: VecDeque<Did>,
    acted: BinaryHeap<std::cmp::Reverse<(u64, usize, Uuid, u32)>>,
    /// Connections that may be told what's shown once what's waiting here has been passed on.
    unsettled: FxHashSet<usize>,
    /// Things whose counts went out lately, and what changed since.
    counted: FxHashMap<i64, (Instant, Option<Aspects>)>,
    /// Transactions of which something was put off, and until when; and connections that wait for such a moment.
    put_off: FxHashMap<u32, Instant>,
    counts_wait: Vec<(Instant, usize)>,
    /// What was due by then has been passed on.
    counts_upto: Instant,
    late: Vec<(i64, Aspects, To)>,
    count_due: VecDeque<(Instant, i64)>,
    due: BinaryHeap<std::cmp::Reverse<(Instant, usize, u64)>>,
    /// Something was put off, or waits to be ranked, and those who do that are yet to be told.
    wakes: (bool, bool),
}

static SHARED: LazyLock<Query> = LazyLock::new(|| {
    Query {
    name: "shared".into(),
    sql: "select x.thing, x.place, p.pos, p.rank, p.actor, p.shares, p.quiet, p.plain, p.held, nullif(p.until, '-infinity') as until, p.thing is not null as there, c.*
          from unnest($2::bigint[], $3::bigint[]) x(thing, place) left join placed p on p.thing = x.thing and p.place = x.place, lateral card($1, x.thing, x.place) c"
        .into(),
    args: vec![("things", Kind::Things, true), ("places", Kind::Things, true)],
    live: Live::Again,
    ids: vec!["thing".into()],
    things: ["thing", "place", "actor"].map(Into::into).to_vec(),
    items: true,
    within: "q.place",
    right: None,
    above: "",
    when: vec![],
    sorted: true,
    pieces: "false",
}
});
/// The same for one thing that not everyone who sees into its place may see, with who of `$4` may see that it's there,
/// who may see it, and who may see what's in it. Nobody signed in is 0.
static CHOOSY: LazyLock<Query> = LazyLock::new(|| {
    let mut q = SHARED.clone();
    q.args.push(("viewers", Kind::Things, true));
    q.when = vec![
        ("".into(), Side::Sql("array(select v from unnest($4::bigint[]) v, placed p where p.thing = ($2::bigint[])[1] and p.place = ($3::bigint[])[1]
            and (p.plain or ((not p.held or p.actor = nullif(v, 0)) and (p.until is null or p.until > now() or p.until = '-infinity'))) and (not p.shares and p.actor = nullif(v, 0) or can(nullif(v, 0), 'see', p.thing)))")),
        ("".into(), Side::Sql("array(select v from unnest($4::bigint[]) v where can(nullif(v, 0), 'see', ($2::bigint[])[1]))")),
        ("".into(), Side::Sql("array(select v from unnest($4::bigint[]) v where can(nullif(v, 0), 'see', ($2::bigint[])[1], true))")),
    ];
    q.pieces = "true";
    q.above = "$2::bigint[]";
    q
});

#[derive(Default)]
struct Turns {
    waiting: VecDeque<(usize, u64)>,
    taken: usize,
    most: usize,
}

/// Something about to be sent to everyone it concerns.
struct Arrival {
    row: Option<AnswerRow>,
    people: Vec<Value>,
    /// Who may see that it's there, who may see it, and who what's in it, where that isn't everyone.
    who: Option<[FxHashSet<i64>; 3]>,
    /// Those its author refuses who may see it all the same.
    spared: FxHashSet<i64>,
    /// Where that isn't everyone: itself and everything it's in, whose rules decide.
    above: Vec<i64>,
}

impl Hub {
    pub fn new(world: Arc<World>, me: mpsc::Sender<Cmd>, wal: mpsc::Receiver<Wal>) -> Self {
        let turns = [world.config.read_connections, world.config.maker_connections];
        Hub {
            turns: turns.map(|n| Turns { most: (n as usize * 3 / 4).max(1), ..Default::default() }),
            came: 0,
            world,
            me,
            wal,
            conns: Slab::new(),
            views: Slab::new(),
            gen_: 0,
            stamp: 0,
            places: Default::default(),
            tail_of: Default::default(),
            refused: Default::default(),
            things: Default::default(),
            above: Default::default(),
            names: Default::default(),
            authors: Default::default(),
            when: Default::default(),
            persons: Default::default(),
            sessions: Default::default(),
            pending: vec![],
            recent: VecDeque::new(),
            seq: 0,
            read: 0,
            did: 0,
            ahead: VecDeque::new(),
            acted: BinaryHeap::new(),
            unsettled: Default::default(),
            counted: Default::default(),
            put_off: Default::default(),
            counts_wait: vec![],
            counts_upto: Instant::now(),
            late: vec![],
            loading: Default::default(),
            count_due: VecDeque::new(),
            due: BinaryHeap::new(),
            wakes: (false, false),
        }
    }

    pub async fn run(mut self, mut cmds: mpsc::Receiver<Cmd>) {
        const AT_ONCE: usize = 1024;
        loop {
            let next = [self.count_due.front().map(|d| d.0), self.due.peek().map(|d| d.0.0)].into_iter().flatten().min();
            if self.pending.is_empty() && self.ahead.is_empty() && self.late.is_empty() {
                tokio::select! {
                    cmd = cmds.recv() => match cmd {
                        Some(cmd) => self.command(cmd),
                        None => return,
                    },
                    wal = self.wal.recv() => match wal {
                        Some(wal) => self.heard(wal),
                        None => return,
                    },
                    _ = tokio::time::sleep_until(next.unwrap_or_else(Instant::now).into()), if next.is_some() => {}
                }
            }
            for _ in 0..AT_ONCE {
                let Ok(cmd) = cmds.try_recv() else { break };
                self.command(cmd);
            }
            while self.ahead.len() < AT_ONCE {
                let Ok(wal) = self.wal.try_recv() else { break };
                self.heard(wal);
            }
            self.timers();
            for d in self.ahead.drain(..) {
                self.did = d.end;
                self.seq += 1;
                self.pending.extend(d.rows.iter().map(|r| Work { seq: self.seq, xid: d.xid, row: r.clone(), only: None }));
                self.recent.push_back(Recent { seq: self.seq, at: Instant::now(), xid: d.xid, rows: d.rows, came: None });
            }
            if !self.pending.is_empty() || !self.late.is_empty() {
                let work = std::mem::take(&mut self.pending);
                self.process(work).await;
            }
            if self.ahead.is_empty() {
                self.did = self.did.max(self.read);
            }
            for conn in std::mem::take(&mut self.unsettled) {
                if self.conns.contains(conn) {
                    self.made_up_for(conn);
                    self.settled(conn);
                }
            }
            while let Some(a) = self.acted.peek().filter(|a| a.0.0 <= self.did) {
                let (_, conn, request, xid) = a.0;
                self.acted.pop();
                self.shown(conn, request, xid);
            }
            self.forget_recent();
        }
    }

    fn heard(&mut self, wal: Wal) {
        match wal {
            Wal::Did(d) => {
                self.read = d.end;
                self.ahead.push_back(d);
            }
            Wal::Upto(lsn) => self.read = self.read.max(lsn),
            Wal::Missed => {
                // Whatever happened, everything open is looked at again, and only differences go out.
                self.ahead.clear();
                // It may have been about something that waits.
                self.world.clock.later.notify_one();
                self.world.clock.rank.notify_one();
                let all: Vec<usize> = self.views.iter().map(|v| v.0).collect();
                for v in all {
                    self.views[v].seen = Default::default();
                    self.set_aside(v);
                    self.load(v);
                }
            }
        }
    }

    /// What was passed on lately is kept while something that might not have seen it is being worked out. A commit can
    /// also reach the log a moment before others can see it, hence the second.
    fn forget_recent(&mut self) {
        let (oldest, since) = self.loading.first_key_value().map_or((u64::MAX, Instant::now()), |l| (*l.0, l.1.1));
        while self.recent.front().is_some_and(|r| r.seq < oldest && since.duration_since(r.at) > Duration::from_secs(1)) {
            self.recent.pop_front();
        }
    }

    fn timers(&mut self) {
        let now = Instant::now();
        while self.count_due.front().is_some_and(|d| d.0 <= now) {
            let (due, thing) = self.count_due.pop_front().unwrap();
            self.counts_upto = due;
            if let Some((_, Some(aspects))) = self.counted.remove(&thing) {
                self.late.push((thing, aspects, To::All));
            }
        }
        let upto = self.counts_upto;
        self.put_off.retain(|_, t| *t > upto);
        let unsettled = &mut self.unsettled;
        self.counts_wait.retain(|(t, conn)| {
            if *t <= upto {
                unsettled.insert(*conn);
            }
            *t > upto
        });
        while self.due.peek().is_some_and(|d| d.0.0 <= now) {
            let (_, v, gen_) = self.due.pop().unwrap().0;
            if let Some(view) = self.views.get_mut(v).filter(|w| w.gen_ == gen_) {
                view.scheduled = false;
                self.run_again(v);
            }
        }
    }
}

/// Opening, closing, and what comes back from being worked out.
impl Hub {
    fn command(&mut self, cmd: Cmd) {
        match cmd {
            Cmd::Connect(c, reply) => {
                let conn = self.conns.insert(Conn {
                    person: c.person.map(|p| p.0),
                    key: c.person.map(|p| p.1),
                    account: c.account,
                    session: c.session,
                    out: c.out,
                    kill: c.kill,
                    refusers: vec![],
                    refusers_seen: Default::default(),
                    views: Default::default(),
                    stamp: 0,
                    told: 0,
                    loading: 0,
                    waiting: vec![],
                });
                let c = &self.conns[conn];
                self.persons.entry(c.person.unwrap_or(0)).or_default().add(conn);
                if let Some(s) = &c.session {
                    self.sessions.entry(s.clone()).or_default().add(conn);
                }
                if reply.send(conn).is_err() {
                    self.disconnect(conn);
                }
            }
            Cmd::Disconnect(conn) => self.disconnect(conn),
            Cmd::Open { conn, n, asked, have } => {
                if !self.conns.contains(conn) {
                    return;
                }
                if let Some(old) = self.conns[conn].views.get(&n).copied() {
                    self.close(old);
                }
                if self.world.config.max_views.is_some_and(|m| self.conns[conn].views.len() >= m) {
                    return self.send(conn, json!({"view": n, "refused": {"code": "AN403", "why": "too many views are open"}}).to_string().into());
                }
                self.gen_ += 1;
                let view = self.views.insert(View {
                    gen_: self.gen_,
                    conn,
                    n,
                    asked: Arc::new(asked),
                    live: false,
                    loading: None,
                    seen: Default::default(),
                    checked: Default::default(),
                    owed: vec![],
                    things: Default::default(),
                    above: vec![],
                    names: vec![],
                    when: vec![],
                    places: vec![],
                    tail: false,
                    floor: i64::MAX,
                    ruled: false,
                    has: have.unwrap_or_default(),
                    again: Again::No,
                    ran: Instant::now(),
                    scheduled: false,
                    answered: 0,
                    missed: None,
                    known: false,
                    last: None,
                    counted: Default::default(),
                    asks: 0,
                    queued: false,
                    reading: false,
                });
                self.conns[conn].views.insert(n, view);
                self.load(view);
            }
            Cmd::Close { conn, n } => {
                if let Some(v) = self.conns.get(conn).and_then(|c| c.views.get(&n)).copied() {
                    self.close(v);
                }
            }
            Cmd::Acted { conn, request, lsn, xid } => self.acted.push(std::cmp::Reverse((lsn, conn, request, xid))),
            Cmd::Rows(rows) => {
                self.seq += 1;
                self.pending.extend(rows.iter().map(|row| Work { seq: self.seq, xid: 0, row: row.clone(), only: None }));
                self.recent.push_back(Recent { seq: self.seq, at: Instant::now(), xid: 0, rows, came: None });
            }
            Cmd::Loaded { view, gen_, asks, theirs, got } => {
                self.turns[usize::from(theirs)].taken -= 1;
                if let Some(v) = self.views.get_mut(view).filter(|v| v.gen_ == gen_) {
                    v.reading = false;
                    if v.asks == asks {
                        self.loaded(view, got);
                    } else {
                        // It was asked for again since, for a reason this may not have seen.
                        (v.has, v.known) = got.map_or((vec![], false), |g| (g.had, g.whole));
                        self.queue(view);
                    }
                }
                self.next(usize::from(theirs));
            }
            Cmd::Checked { views, got } => {
                // Those that something else was asked for since get that instead.
                let views = views.into_iter().filter(|v| self.views.get(v.0).is_some_and(|w| (w.gen_, w.asks) == (v.1, v.2))).map(|v| v.0).collect();
                self.checked(views, got);
            }
        }
    }

    fn disconnect(&mut self, conn: usize) {
        if !self.conns.contains(conn) {
            return;
        }
        let views: Vec<usize> = self.conns[conn].views.values().copied().collect();
        views.into_iter().for_each(|v| self.close(v));
        let c = self.conns.remove(conn);
        remove(&mut self.persons, c.person.unwrap_or(0), conn);
        c.refusers.into_iter().for_each(|p| remove(&mut self.refused, p, conn));
        if let Some(s) = c.session {
            remove(&mut self.sessions, s, conn);
        }
    }

    fn close(&mut self, view: usize) {
        self.stop_loading(view);
        self.unwatch(view);
        let v = self.views.remove(view);
        self.conns[v.conn].views.remove(&v.n);
        if matches!(v.asked.query.live, Live::Here | Live::People) {
            self.now(now::Cmd::Close { conn: v.conn, n: v.n });
        }
        self.settled(v.conn);
    }

    fn now(&self, cmd: now::Cmd) {
        let _ = self.world.now.send(cmd);
    }

    fn stop_loading(&mut self, view: usize) {
        let v = &mut self.views[view];
        if let Some(since) = v.loading.take() {
            self.conns[v.conn].loading -= 1;
            if let Some(n) = self.loading.get_mut(&since) {
                n.0 -= 1;
                if n.0 == 0 {
                    self.loading.remove(&since);
                }
            }
        }
    }
    fn start_loading(&mut self, view: usize) {
        self.start_loading_since(view, self.seq);
    }
    /// `since`: the last of what was passed on to it.
    fn start_loading_since(&mut self, view: usize, since: u64) {
        let v = &mut self.views[view];
        if v.loading.is_none() {
            v.loading = Some(since);
            self.conns[v.conn].loading += 1;
            self.loading.entry(since).or_insert((0, Instant::now())).0 += 1;
        }
    }

    /// Everything of theirs that was being worked out has arrived.
    fn settled(&mut self, conn: usize) {
        // What a view missed while it was worked out may still be about to be sent.
        if !self.pending.is_empty() || !self.late.is_empty() {
            self.unsettled.insert(conn);
        } else {
            let mut waiting = std::mem::take(&mut self.conns[conn].waiting);
            waiting.retain_mut(|w| {
                w.counts = w.counts.filter(|t| *t > self.counts_upto);
                w.views.retain(|(v, gen_, need)| {
                    let same = self.views.get(*v).filter(|v| v.gen_ == *gen_);
                    same.is_some_and(|v| v.answered < *need && (v.loading.is_some() || v.again != Again::No))
                });
                let done = w.views.is_empty() && w.counts.is_none();
                if done {
                    self.send(conn, json!({"shown": w.request}).to_string().into());
                }
                !done
            });
            self.conns[conn].waiting = waiting;
        }
    }
    fn shown(&mut self, conn: usize, request: Uuid, xid: u32) {
        let Some(c) = self.conns.get(conn) else { return };
        let views = c.views.values().filter_map(|v| self.needs(*v)).collect();
        let seq = self.seq;
        let counts = self.put_off.get(&xid).copied();
        self.counts_wait.extend(counts.map(|t| (t, conn)));
        self.conns[conn].waiting.push(Waiting { request, seq, views, counts });
        self.settled(conn);
    }
    /// The answer that a view will have everything in that was passed on until now. None if it has it.
    fn needs(&self, view: usize) -> Option<(usize, u64, u64)> {
        let v = &self.views[view];
        let more = u64::from(v.loading.is_some()) + u64::from(v.again != Again::No);
        (more > 0).then_some((view, v.gen_, v.answered + more))
    }
    /// What these views had missed has been passed on. Where that means reading one again, the acts among it wait for that.
    fn made_up_for(&mut self, conn: usize) {
        let views: Vec<usize> = self.conns[conn].views.values().copied().collect();
        for view in views {
            let Some(from) = self.views[view].missed.take() else { continue };
            let Some(need) = self.needs(view) else { continue };
            for w in self.conns[conn].waiting.iter_mut().filter(|w| w.seq >= from) {
                w.views.retain(|v| v.0 != view);
                w.views.push(need);
            }
        }
    }

    fn send(&mut self, conn: usize, m: Utf8Bytes) {
        let c = &self.conns[conn];
        if c.out.try_send(m).is_err() {
            // Too far behind, or gone. It comes back and catches up.
            c.kill.cancel();
        }
    }

    /// Works out a view, or what's asked for again of it, when it's its turn.
    fn load(&mut self, view: usize) {
        self.start_loading(view);
        let v = &mut self.views[view];
        v.asks += 1;
        if !v.queued && !v.reading {
            self.queue(view);
        }
    }
    fn queue(&mut self, view: usize) {
        let v = &mut self.views[view];
        v.queued = true;
        let which = usize::from(v.asked.theirs);
        self.turns[which].waiting.push_back((view, v.gen_));
        self.next(which);
    }
    fn next(&mut self, which: usize) {
        while self.turns[which].taken < self.turns[which].most
            && let Some((view, gen_)) = self.turns[which].waiting.pop_front()
        {
            // They may have left meanwhile, and the view with them.
            if self.views.get(view).is_some_and(|v| v.gen_ == gen_) {
                self.turns[which].taken += 1;
                self.begin(view);
            }
        }
    }
    fn begin(&mut self, view: usize) {
        // What was passed on while it waited is there to be read by now.
        self.stop_loading(view);
        self.start_loading(view);
        let v = &mut self.views[view];
        (v.queued, v.reading) = (false, true);
        v.ran = Instant::now();
        let again = std::mem::take(&mut v.again);
        let first = !v.known;
        let mut asked = (*v.asked).clone();
        if v.tail && !first {
            // It has grown since.
            let kept = v.places.iter().filter_map(|p| self.places.get(p)).flat_map(|p| p.rows.values()).filter(|r| r.pos >= v.floor);
            let held = (v.things.len() + kept.count()) as i64;
            asked.set_count(asked.count().max(held.min(self.world.config.keep as i64)));
        }
        let (gen_, conn, n, has) = (v.gen_, v.conn, v.n, std::mem::take(&mut v.has));
        let some = match again {
            Again::Some(p) if v.live => Some(p),
            _ => None,
        };
        let known = v.asked.query.live == Live::Unread && !first;
        let (asks, theirs) = (v.asks, asked.theirs);
        let (world, hub, me) = (self.world.clone(), self.me.clone(), self.conns[conn].person);
        tokio::spawn(async move {
            let got = if known { recount(&world, me, n, &asked, has, some).await } else { load(&world, me, n, &asked, has, !first).await };
            let _ = hub.send(Cmd::Loaded { view, gen_, asks, theirs, got: got.map(Box::new) }).await;
        });
    }

    /// Works a view out again soon, though no more often than it may.
    fn run_again(&mut self, view: usize) {
        let every = self.world.config.again_every;
        let v = &mut self.views[view];
        if v.loading.is_some() || v.scheduled || v.again == Again::No {
            return;
        }
        if v.ran.elapsed() < every {
            v.scheduled = true;
            self.due.push(std::cmp::Reverse((v.ran + every, view, v.gen_)));
            return;
        }
        self.load(view);
    }
    fn again(&mut self, view: usize, places: Option<i64>) {
        let v = &mut self.views[view];
        v.again = match (std::mem::take(&mut v.again), places) {
            (Again::No, Some(p)) => Again::Some(vec![p]),
            (Again::Some(mut ps), Some(p)) => {
                if !ps.contains(&p) {
                    ps.push(p);
                }
                Again::Some(ps)
            }
            _ => Again::All,
        };
        self.run_again(view);
    }

    fn loaded(&mut self, view: usize, got: Result<Box<Loaded>, Refusal>) {
        let got = match got {
            Ok(g) => g,
            Err(e) => {
                let (code, why) = e.words();
                let v = &self.views[view];
                let (conn, n) = (v.conn, v.n);
                self.close(view);
                return self.send(conn, json!({"view": n, "refused": {"code": code, "why": why}}).to_string().into());
            }
        };
        let conn = self.views[view].conn;
        let since = self.views[view].loading.unwrap_or(0);
        self.stop_loading(view);
        if got.part && !self.views[view].live {
            // What else it's of wasn't passed on meanwhile.
            (self.views[view].has, self.views[view].known) = (got.had, got.whole);
            return self.load(view);
        }
        if !got.part {
            self.unwatch(view);
        }
        if got.seen.after(&self.conns[conn].refusers_seen) {
            let old = std::mem::replace(&mut self.conns[conn].refusers, got.refusers);
            self.conns[conn].refusers_seen = got.seen.clone();
            old.into_iter().for_each(|p| remove(&mut self.refused, p, conn));
            for p in &self.conns[conn].refusers {
                self.refused.entry(*p).or_default().add(conn);
            }
        }
        let v = &mut self.views[view];
        if !got.part {
            v.seen = got.seen.clone();
        }
        if let Some(a) = got.asked {
            v.asked = Arc::new(a);
        }
        v.has = got.has;
        v.known = true;
        v.owed.clear();
        let kind = v.asked.query.live;
        let (mut message, mut same) = (got.message, got.same);
        let more = v.counted.values().any(|c| c.more);
        if kind == Live::Unread {
            let had = |c: &Count| got.had.iter().any(|h| h.0 == c.id && h.1 == c.version);
            let new: Vec<String> = got
                .counts
                .iter()
                .filter(|c| !had(c) || v.counted.get(&c.place).is_some_and(|c| c.more))
                .map(|c| format!("[{},\"{:016x}\",{}]", c.id.json(), c.version, c.json))
                .collect();
            let gone: Vec<Value> = got.had.iter().filter(|h| !v.has.iter().any(|x| x.0 == h.0)).map(|h| h.0.json()).collect();
            same = new.is_empty() && gone.is_empty();
            let gone = if gone.is_empty() { String::new() } else { format!(",\"gone\":{}", Value::Array(gone)) };
            message = format!("{{\"view\":{},\"rows\":[{}]{gone}}}", v.n, new.join(",")).into();
            if !got.part {
                v.counted.clear();
            }
            for p in &got.lost {
                v.counted.remove(p);
            }
            v.counted.extend(got.counts.iter().map(|c| (c.place, Counted { seen: got.seen.clone(), last: c.last, more: false })));
        }
        // The others are answered with differences, of which there may be none.
        let shares = matches!(kind, Live::Tail | Live::In | Live::Feed);
        if got.part {
            // Only counts, whose places are the same but for the ones that were lost.
            for p in got.lost {
                v.places.retain(|x| *x != p);
                leave(&mut self.places, &mut self.tail_of, &mut self.authors, p, view);
            }
        } else {
            (v.tail, v.floor) = (got.tail, got.floor);
            v.above = got.above;
            v.names = got.names;
            v.when = got.when;
            v.places = got.places;
            let has: Arc<[String]> = v.asked.has().into();
            // What a view of only some of a place has isn't what everyone who has the place open has.
            let picks = !has.is_empty() && kind != Live::Again;
            if picks {
                v.floor = i64::MAX;
            }
            v.ruled = picks || got.rows.iter().any(|r| !r.shared);
            for t in &v.above {
                self.above.entry(*t).or_default().add(view);
            }
            for p in &v.names {
                self.names.entry(*p).or_default().add(view);
            }
            for w in &v.when {
                self.when.entry(*w).or_default().add(view);
            }
            let only = match &*v.asked.query.name {
                "arranged" => Only::Arranged,
                "holds" => Only::Holds,
                _ if picks => Only::Has(has),
                _ => Only::All,
            };
            for p in &v.places {
                let viewer = Viewer {
                    conn,
                    floor: v.floor,
                    tail: v.tail || kind == Live::In,
                    counts: kind == Live::Unread,
                    removed: v.asked.removed(),
                    only: only.clone(),
                };
                self.places.entry(*p).or_default().viewers.insert(view, viewer);
            }
            // What's among a place's newest is kept once for all who have it open.
            let keep = self.world.config.keep;
            let share = v.tail && !picks && got.rows.len() <= keep;
            for r in got.rows {
                if share && r.shared {
                    self.keep(r.place, r.thing, r.pos, (r.author, r.owner), &r.parts);
                } else {
                    for t in std::iter::once(r.thing).chain(r.parts) {
                        self.views[view].things.insert(t);
                        self.things.entry(t).or_default().add(view);
                    }
                }
            }
        }
        let (n, seen) = (self.views[view].n, got.seen);
        // What it was worked out from may be from before something that was passed on since. If that took a right away,
        // this is not theirs to see any more.
        // What ended by itself is in no transaction: it was seen if it ended before this was asked.
        let missed = |r: &Recent| if r.xid == 0 { r.seq > since } else { !seen.has(r.xid) };
        let mut plan = Plan::default();
        let only = Some(Arc::new(FxHashSet::from_iter([view])));
        let mut unsure = false;
        // One that only had some counted again was told of everything meanwhile.
        for r in self.recent.iter().filter(|r| !got.part && missed(r)) {
            for row in &r.rows {
                self.sort(&Work { seq: r.seq, xid: r.xid, row: row.clone(), only: only.clone() }, &mut plan);
            }
            // Others come and go all the time, and what they may do is nothing to this one. Whoever wasn't connected
            // wasn't looked at.
            let me = self.conns[conn].person;
            unsure |= plan.stands.drain(..).any(|(xid, _, _, p)| match (&r.came, p) {
                (Some(c), Some(p)) => me == Some(p) && !c.asked.contains(&(xid, p)),
                (Some(_), None) => false,
                (None, p) => p.is_none() || me == p,
            });
            if let Some(c) = &r.came {
                plan.persons.extend(&c.persons);
                plan.rules.extend(&c.rules);
            }
        }
        if unsure || self.concerned(&plan).iter().any(|v| v.1 == view) {
            self.views[view].has = got.had;
            // What they've counted on by themselves since they were told isn't what they were told.
            if more {
                self.views[view].has.iter_mut().for_each(|h| h.1 = 0);
            }
            self.views[view].known = got.whole;
            return self.load(view);
        }
        self.views[view].live = true;
        self.views[view].answered += 1;
        let last = Some((xxhash_rust::xxh3::xxh3_64(message.as_bytes()), self.conns[conn].told));
        // Somebody whom nothing is new to isn't told that there was something for others, such as a vote that's kept from them.
        if if shares { self.views[view].last != last } else { !same || self.views[view].answered == 1 } {
            self.send(conn, message);
        }
        self.views[view].last = last;
        if matches!(kind, Live::Here | Live::People) {
            let c = &self.conns[conn];
            let who = c.person.zip(c.key);
            let asked = self.views[view].asked.clone();
            let things = if kind == Live::People { asked.things(0).to_vec() } else { vec![] };
            self.now(now::Cmd::Open {
                conn,
                n,
                who,
                out: c.out.clone(),
                place: asked.thing(0),
                be: asked.yes("be"),
                tell: kind == Live::People || asked.yes("tell"),
                people: things,
            });
        }
        // What was passed on in the meantime that this hadn't seen.
        let counted: FxHashSet<i64> = got.counts.iter().map(|c| c.place).collect();
        let about = |r: &Row| !got.part || &*r.table.name == "placed" && r.thing("place").is_some_and(|p| counted.contains(&p));
        self.replay(&[view], missed, about);
        self.settled(conn);
        self.run_again(view);
    }

    fn replay(&mut self, views: &[usize], which: impl Fn(&Recent) -> bool, about: impl Fn(&Row) -> bool) {
        let mut only = None;
        let which = |r: &Recent| which(r) && r.rows.iter().any(&about);
        if let Some(first) = self.recent.iter().find(|r| which(r)) {
            for v in views {
                self.views[*v].missed.get_or_insert(first.seq);
            }
        }
        for r in self.recent.iter().filter(|r| which(r)) {
            let only = only.get_or_insert_with(|| Arc::new(views.iter().copied().collect::<FxHashSet<usize>>()));
            self.pending.extend(r.rows.iter().filter(|r| about(r)).map(|row| Work { seq: r.seq, xid: r.xid, row: row.clone(), only: Some(only.clone()) }));
        }
    }

    /// Nothing goes to it until it's known again what they may see.
    fn set_aside(&mut self, view: usize) {
        let v = &mut self.views[view];
        v.live = false;
        if matches!(v.asked.query.live, Live::Here | Live::People) {
            let (conn, n) = (v.conn, v.n);
            self.now(now::Cmd::Pause { conn, n });
        }
    }

    /// Their rights may have changed: sets these aside, and works out what they may see now. Where it's one question
    /// for everybody who has a place open, it's asked for all of them at once.
    /// `from`: the last of what had been passed on before what is being passed on now, which these don't get any more;
    /// `since`: the same for those that are being made up to.
    fn check(&mut self, views: Vec<(u32, usize, bool)>, from: u64, since: &FxHashMap<usize, u64>) {
        let mut together: FxHashMap<(&'static str, i64, bool), (i64, Vec<usize>)> = FxHashMap::default();
        let mut anew: FxHashSet<usize> = views.iter().filter(|v| v.2).map(|v| v.1).collect();
        for (xid, view, anew_) in views {
            let v = &self.views[view];
            // Already looked at since, or being looked at: then this is replayed if it came too late for that.
            if !v.live || (xid != 0 && (v.seen.has(xid) || !anew_ && v.checked.has(xid))) {
                continue;
            }
            self.set_aside(view);
            let v = &self.views[view];
            match (v.asked.query.right, v.asked.query.live) {
                (Some((act, arg, inside)), Live::Tail | Live::In | Live::Here) if !v.ruled && v.loading.is_none() && !anew.remove(&view) => {
                    let on = v.asked.thing(arg).unwrap_or(0);
                    let floor = if v.tail { v.floor } else { 0 };
                    self.start_loading_since(view, since.get(&view).copied().unwrap_or(from));
                    self.views[view].asks += 1;
                    let e = together.entry((act, on, inside)).or_insert((i64::MAX, vec![]));
                    e.0 = e.0.min(floor);
                    e.1.push(view);
                }
                // What is on its way for it is looked over when it arrives.
                _ if v.loading.is_some() => {}
                _ => self.load(view),
            }
        }
        const AT_ONCE: usize = 250;
        for ((act, on, inside), (floor, views)) in together {
            for some in views.chunks(AT_ONCE) {
                let views: Vec<(usize, u64, u64)> = some.iter().map(|v| (*v, self.views[*v].gen_, self.views[*v].asks)).collect();
                let people: FxHashSet<i64> = some.iter().map(|v| self.conns[self.views[*v].conn].person.unwrap_or(0)).collect();
                let (world, hub) = (self.world.clone(), self.me.clone());
                tokio::spawn(async move {
                    let got = who_may(&world, act, on, inside, floor, people.into_iter().collect()).await;
                    let got = got.inspect_err(|e| tracing::warn!("checking rights: {e}")).ok();
                    let _ = hub.send(Cmd::Checked { views, got }).await;
                });
            }
        }
    }

    fn checked(&mut self, views: Vec<usize>, got: Option<(Arc<Seen>, FxHashSet<i64>, bool)>) {
        let mut back: FxHashMap<u64, Vec<usize>> = FxHashMap::default();
        for v in views {
            let conn = self.views[v].conn;
            let person = self.conns[conn].person.unwrap_or(0);
            let may = got.as_ref().is_some_and(|g| g.1.contains(&person));
            if !may {
                // Also when it couldn't be found out.
                let no = if got.is_some() { crate::query::nothing() } else { Refusal::Broken(sqlx::Error::WorkerCrashed) };
                self.loaded(v, Err(no));
                continue;
            }
            if got.as_ref().is_some_and(|g| g.2) && self.views[v].asked.query.live != Live::Here {
                self.load(v);
                continue;
            }
            let since = self.views[v].loading.unwrap_or(0);
            self.stop_loading(v);
            let w = &mut self.views[v];
            w.live = true;
            w.answered += 1;
            back.entry(since).or_default().push(v);
            if w.asked.query.live == Live::Here {
                let (n, c, place) = (w.n, &self.conns[conn], w.asked.thing(0));
                let (be, tell) = (w.asked.yes("be"), w.asked.yes("tell"));
                self.now(now::Cmd::Open { conn, n, who: c.person.zip(c.key), out: c.out.clone(), place, be, tell, people: vec![] });
            }
        }
        // Everything since is made up for, and what had been put off before that. Of what changed rights, only what the
        // check hadn't seen.
        if let Some((seen, ..)) = got {
            for (since, views) in back {
                // What a place's newest are to everyone may have changed without these being told, who then can't be
                // told by what's kept about it.
                // A rule on the place itself, or on what it's in, changes nothing about what's in there.
                let rows = || self.recent.iter().filter(|r| r.seq > since).flat_map(|r| &r.rows);
                let apart = rows().any(|r| r.op != Op::New && matches!(&*r.table.name, "placed" | "thing"));
                let ruled: FxHashSet<i64> = rows().filter(|r| &*r.table.name == "may").filter_map(|r| r.thing("thing")).collect();
                let (views, anew): (Vec<usize>, Vec<usize>) = views.into_iter().partition(|v| !apart && ruled.iter().all(|t| self.views[*v].above.contains(t)));
                for v in anew {
                    self.views[v].live = false;
                    self.load(v);
                }
                if views.is_empty() {
                    continue;
                }
                for v in &views {
                    self.views[*v].checked = seen.clone();
                }
                self.replay(&views, |r| r.seq > since, |_| true);
                for v in views {
                    for (thing, aspects) in std::mem::take(&mut self.views[v].owed) {
                        self.late.push((thing, aspects, To::Only(FxHashSet::from_iter([v]))));
                    }
                    self.settled(self.views[v].conn);
                    self.run_again(v);
                }
            }
        }
    }

    /// Keeps a thing among its place's newest.
    fn keep(&mut self, place: i64, thing: i64, pos: i64, (author, owner): (Option<i64>, Option<i64>), parts: &[i64]) {
        let keep = self.world.config.keep;
        let Some(p) = self.places.get_mut(&place) else { return };
        for t in std::iter::once(&thing).chain(parts) {
            if p.rows.insert(*t, TailRow { pos, author, owner }).is_none() {
                self.tail_of.entry(*t).or_default().push(place);
                if let Some(a) = author {
                    *self.authors.entry(a).or_default().entry(place).or_default() += 1;
                }
            }
        }
        if p.rows.len() > keep * 2 + 64 {
            let mut by: Vec<(i64, i64)> = p.rows.iter().map(|(t, r)| (r.pos, *t)).collect();
            by.sort_unstable();
            let old: Vec<i64> = by[..by.len() - keep - 32].iter().map(|r| r.1).collect();
            for t in old {
                let_go(p, &mut self.tail_of, &mut self.authors, place, t);
            }
        }
    }

    fn unwatch(&mut self, view: usize) {
        let v = &mut self.views[view];
        for t in std::mem::take(&mut v.things) {
            remove(&mut self.things, t, view);
        }
        for t in std::mem::take(&mut v.above) {
            remove(&mut self.above, t, view);
        }
        for t in std::mem::take(&mut v.names) {
            remove(&mut self.names, t, view);
        }
        for w in std::mem::take(&mut v.when) {
            remove(&mut self.when, w, view);
        }
        for p in std::mem::take(&mut v.places) {
            leave(&mut self.places, &mut self.tail_of, &mut self.authors, p, view);
        }
    }
}

fn remove<K: std::hash::Hash + Eq>(m: &mut FxHashMap<K, Views>, k: K, view: usize) {
    if let std::collections::hash_map::Entry::Occupied(mut e) = m.entry(k)
        && e.get_mut().remove(view)
    {
        e.remove();
    }
}

type Authors = FxHashMap<i64, FxHashMap<i64, u32>>;
type TailOf = FxHashMap<i64, smallvec::SmallVec<[i64; 1]>>;

fn let_go(p: &mut Place, tail_of: &mut TailOf, authors: &mut Authors, place: i64, thing: i64) {
    let Some(row) = p.rows.remove(&thing) else { return };
    if let Some(ps) = tail_of.get_mut(&thing) {
        ps.retain(|x| *x != place);
        if ps.is_empty() {
            tail_of.remove(&thing);
        }
    }
    if let Some(a) = row.author
        && let Some(ps) = authors.get_mut(&a)
    {
        if let Some(n) = ps.get_mut(&place) {
            *n -= 1;
            if *n == 0 {
                ps.remove(&place);
            }
        }
        if ps.is_empty() {
            authors.remove(&a);
        }
    }
}

/// A view no longer has a place open. The last one takes along what's kept about it.
fn leave(places: &mut FxHashMap<i64, Place>, tail_of: &mut TailOf, authors: &mut Authors, place: i64, view: usize) {
    let Some(p) = places.get_mut(&place) else { return };
    p.viewers.swap_remove(&view);
    if !p.viewers.values().any(|v| !v.counts) {
        for t in p.rows.keys().copied().collect::<Vec<_>>() {
            let_go(p, tail_of, authors, place, t);
        }
    }
    if p.viewers.is_empty() {
        places.remove(&place);
    }
}

fn asker<'a>(world: &'a World, catalog: &'a Catalog, db: &'a sqlx::PgPool) -> Asker<'a> {
    Asker { db, makers: &world.makers_db, keys: &world.keys, catalog, lsn: world.about.lsn, parts: world.config.parts }
}

/// The tables as they are now, when the log hasn't yet said that they changed.
async fn fresher(world: &World) -> sqlx::Result<Arc<Catalog>> {
    Arc::new(Catalog::read(&world.reads).await?).renew(&world.catalog);
    Ok(world.catalog.load_full())
}

/// What's for everybody, by the tables as they are.
async fn ask_now(world: &World, db: &sqlx::PgPool, asked: &Asked) -> Result<Answer, Refusal> {
    let mut catalog = world.catalog.load_full();
    loop {
        let a = asker(world, &catalog, db).ask(None, asked).await?;
        if !a.stale {
            return Ok(a);
        }
        catalog = fresher(world).await?;
    }
}

async fn load(world: &World, me: Option<i64>, n: i64, asked: &Asked, has: Vec<(RowId, u64)>, whole: bool) -> Result<Loaded, Refusal> {
    let mut catalog = world.catalog.load_full();
    let mut renewed = asked.renewed(&catalog, &world.keys, &world.config).await?;
    let a = loop {
        let a = asker(world, &catalog, &world.reads).ask(me, renewed.as_ref().unwrap_or(asked)).await?;
        if !a.stale {
            break a;
        }
        catalog = fresher(world).await?;
        renewed = asked.renewed(&catalog, &world.keys, &world.config).await?;
    };
    let asked = renewed.as_ref().unwrap_or(asked);
    let q = &asked.query;
    if !a.ok {
        return Err(if a.sees { Refusal::No("AN403", format!("you may not look at \"{}\" here", q.name)) } else { crate::query::nothing() });
    }
    let kind = q.live;
    if let ("ranked", Some(place), Some(Val::Text(Some(ranking)))) = (&*q.name, asked.thing(0), asked.vals.get(1)) {
        // From now on it's kept, so that the next to ask needn't wait for it to be worked out, and all of the place is in it.
        let asked = sqlx::query("select rank_asked($1, $2)").bind(place).bind(ranking).execute(&world.reads).await;
        if let Err(e) = asked {
            tracing::warn!("having a ranking kept: {e}");
        }
    }
    // A view that shares its newest things with others doesn't know what the client has of it by now.
    let shares = matches!(kind, Live::Tail | Live::In | Live::Feed);
    let known = whole;
    let whole = shares && whole;
    let full = a.rows.len() as i64 >= asked.count();
    let tail = match kind {
        Live::Tail => {
            if q.name == "from" {
                !full
            } else {
                !asked.given("before")
            }
        }
        Live::Feed => !asked.given("before"),
        _ => false,
    };
    let mut m = format!("{{\"view\":{n}");
    if whole {
        m.push_str(",\"whole\":true");
    }
    if shares {
        write!(m, ",\"tail\":{tail}").unwrap();
    }
    // What's followed and may be seen: the last thing its query is asked for.
    let followed = if kind == Live::Feed { a.follows.last().cloned().unwrap_or_default() } else { vec![] };
    if kind == Live::Feed {
        // Whose arrivals belong in it.
        let keys = world.keys.keys(followed.iter().copied()).await?;
        write!(m, ",\"places\":{}", json!(followed.iter().filter_map(|p| keys.get(p)).collect::<Vec<_>>())).unwrap();
    }
    if let (Live::Text, Some(key)) = (kind, asked.thing(0).and_then(|t| world.keys.cached(t))) {
        write!(m, ",\"text\":{}", json!(key)).unwrap();
    }
    m.push_str(",\"rows\":[");
    let old: FxHashMap<&RowId, u64> = has.iter().map(|h| (&h.0, h.1)).collect();
    let mut first = true;
    for r in &a.rows {
        if whole || old.get(&r.id) != Some(&r.version) {
            write!(m, "{}[{},\"{:016x}\",{}]", if first { "" } else { "," }, r.id.json(), r.version, r.json).unwrap();
            first = false;
        }
    }
    m.push(']');
    let bare = m.len();
    if !whole && !old.is_empty() {
        let now: FxHashSet<&RowId> = a.rows.iter().map(|r| &r.id).collect();
        let gone: Vec<Value> = has.iter().filter(|h| !now.contains(&h.0)).map(|h| h.0.json()).collect();
        if !gone.is_empty() {
            write!(m, ",\"gone\":{}", Value::Array(gone)).unwrap();
        }
        if q.sorted && !has.iter().map(|h| &h.0).eq(a.rows.iter().map(|r| &r.id)) {
            write!(m, ",\"order\":{}", Value::Array(a.rows.iter().map(|r| r.id.json()).collect())).unwrap();
        }
    }
    let same = !whole && first && m.len() == bare;
    if !a.people.is_empty() {
        write!(m, ",\"people\":{}", Value::Array(a.people.iter().map(|p| p.json.clone()).collect())).unwrap();
    }
    m.push('}');

    let mut when = vec![];
    for (i, (column, side)) in q.when.iter().enumerate() {
        let Some(c) = catalog.column(column) else {
            // Any row of the table.
            when.extend(catalog.table(column).map(|t| (Column(t.oid, 0), 0)));
            continue;
        };
        match side {
            Side::Arg(n) => when.extend(asked.things(*n).iter().map(|t| (c, *t))),
            Side::Row(name) => when.extend(a.rows.iter().flat_map(|r| &r.columns).filter(|x| x.0 == *name).map(|x| (c, x.1))),
            Side::Me | Side::Sql(_) => when.extend(a.follows[i].iter().map(|t| (c, *t))),
        }
    }
    let counts = if kind == Live::Unread { counts(&a) } else { vec![] };
    // So that it's known at once whether anybody follows this at all.
    if let ("search_in", Some(c)) = (&*q.name, catalog.column("words.thing")) {
        when.push((c, 0));
    }
    // Whoever refuses them may still let them see what's in places that both are in, which is each thing's own question.
    let refuses = |r: &AnswerRow| r.item.as_ref().is_some_and(|i| [i.owner, i.author].into_iter().flatten().any(|w| a.refusers.contains(&w)));
    let mut above = a.above;
    let mut apart: Vec<i64> = a.rows.iter().filter(|r| shares && refuses(r)).filter_map(|r| r.thing).collect();
    // Who may see what something here points at can change without anything here changing.
    apart.extend(a.rows.iter().filter_map(|r| r.item.as_ref()).flat_map(|i| &i.apart));
    if !apart.is_empty() {
        above.extend(
            sqlx::query_scalar::<_, i64>("select distinct u from unnest($1::bigint[]) t, unnest(above(t)) u").bind(apart).fetch_all(&world.reads).await?,
        );
    }
    let place = asked.thing(0).unwrap_or(0);
    let places = match kind {
        Live::Tail | Live::In => vec![place],
        Live::Feed => followed,
        Live::Unread => a.rows.iter().filter_map(|r| r.place.or(r.thing)).collect(),
        _ => vec![],
    };
    let rows = a.rows.iter().filter(|r| q.items && r.item.is_some() || shares).filter_map(|r| {
        let item = r.item.as_ref();
        Some(Held {
            thing: r.thing?,
            place: if kind == Live::Feed { r.place? } else { place },
            pos: r.pos,
            author: item.and_then(|i| i.author),
            owner: item.and_then(|i| i.owner),
            shared: r.plain && r.shares && !item.is_none_or(|i| i.ruled) && !refuses(r),
            parts: item.map(|i| i.parts.iter().map(|p| p.0).collect()).unwrap_or_default(),
        })
    });
    let mut names: Vec<i64> = a.people.iter().map(|p| p.who).collect();
    names.sort_unstable();
    names.dedup();
    let floor = match kind {
        Live::Tail | Live::Feed if tail => {
            // With all there is, whatever comes to light later belongs to it as well.
            let from = if let (true, Some(Val::Int(Some(p)))) = (q.name == "from", asked.vals.get(1)) { *p } else { 0 };
            if full { a.rows.iter().map(|r| r.pos).min().unwrap_or(0) } else { from }
        }
        _ => i64::MAX,
    };
    Ok(Loaded {
        counts,
        rows: rows.collect(),
        seen: Arc::new(a.seen),
        refusers: a.refusers,
        above,
        message: m.into(),
        same,
        names,
        when,
        places,
        floor,
        tail,
        has: if shares || matches!(kind, Live::Here) { vec![] } else { a.rows.into_iter().map(|r| (r.id, r.version)).collect() },
        had: has,
        whole: known,
        asked: renewed,
        part: false,
        lost: vec![],
    })
}

fn counts(a: &Answer) -> Vec<Count> {
    let last = |r: &AnswerRow| r.rest.get("last").and_then(Value::as_i64).unwrap_or(i64::MIN);
    a.rows.iter().filter_map(|r| Some(Count { place: r.place?, id: r.id.clone(), version: r.version, json: r.json.clone(), last: last(r) })).collect()
}

/// How much is new in some of the places of a view that counts, or in those that came to be seen since.
async fn recount(world: &World, me: Option<i64>, n: i64, asked: &Asked, has: Vec<(RowId, u64)>, some: Option<Vec<i64>>) -> Result<Loaded, Refusal> {
    if some.is_none() {
        return load(world, me, n, asked, has, false).await;
    }
    let mut catalog = world.catalog.load_full();
    let mut asked = asked.clone();
    let some = some.unwrap_or_default();
    asked.vals[0] = Val::Things(some.clone());
    // It has nothing that goes by which tables there are, but doesn't answer either while they're others than was thought.
    let a = loop {
        let a = asker(world, &catalog, &world.reads).ask(me, &asked).await?;
        if !a.stale {
            break a;
        }
        catalog = fresher(world).await?;
    };
    let still: FxHashSet<i64> = a.rows.iter().filter_map(|r| r.place).collect();
    let lost: Vec<i64> = some.into_iter().filter(|p| !still.contains(p)).collect();
    let gone: Vec<Value> = lost.iter().filter_map(|p| world.keys.cached(*p)).map(|k| json!(k)).collect();
    let had = has.clone();
    let mut has = has;
    for r in &a.rows {
        match has.iter_mut().find(|h| h.0 == r.id) {
            Some(h) => h.1 = r.version,
            None => has.push((r.id.clone(), r.version)),
        }
    }
    has.retain(|h| !gone.contains(&h.0.json()));
    Ok(Loaded {
        counts: counts(&a),
        seen: Arc::new(a.seen),
        refusers: a.refusers,
        above: vec![],
        message: Default::default(),
        same: false,
        rows: vec![],
        names: vec![],
        when: vec![],
        places: vec![],
        floor: 0,
        tail: false,
        has,
        had,
        whole: true,
        asked: None,
        part: true,
        lost,
    })
}

async fn who_may(world: &World, act: &str, on: i64, inside: bool, floor: i64, people: Vec<i64>) -> sqlx::Result<(Arc<Seen>, FxHashSet<i64>, bool)> {
    let sql = format!(
        "select array(select v from unnest($1::bigint[]) v where can(nullif(v, 0), $2, $3, $4)) as may, pg_current_snapshot()::text as snapshot, {}::text as lsn,
           exists (select 1 from placed p where p.place = $3 and p.pos >= $5 and (not p.shares or exists (select 1 from may m where m.thing = p.thing))) as ruled",
        world.about.lsn
    );
    let r = crate::db::sql(&sql).bind(people).bind(act).bind(on).bind(inside).bind(floor).fetch_one(&world.reads).await?;
    Ok((Arc::new(Seen::parse(r.get("snapshot"), r.get("lsn"))), r.get::<Vec<i64>, _>("may").into_iter().collect(), r.get("ruled")))
}

/// What a change means.
impl Hub {
    fn watched(&self, thing: i64) -> bool {
        self.things.contains_key(&thing) || self.tail_of.contains_key(&thing)
    }

    /// Those of these views of a place that are only of what has something.
    fn picks(&self, place: i64, to: &To) -> FxHashSet<usize> {
        let viewers = self.places.get(&place).into_iter().flat_map(|p| &p.viewers);
        viewers.filter(|(n, v)| matches!(v.only, Only::Has(_)) && to.has(**n)).map(|v| *v.0).collect()
    }
    /// Whether some row has someone's name.
    fn named(&self, person: i64) -> bool {
        self.names.contains_key(&person) || self.authors.contains_key(&person)
    }

    /// The live views that have a thing.
    fn holders(&self, thing: i64) -> FxHashSet<usize> {
        let mut found = self.all_holders(thing);
        found.retain(|v| self.views[*v].live);
        found
    }
    fn all_holders(&self, thing: i64) -> FxHashSet<usize> {
        let mut found: FxHashSet<usize> = self.things.get(&thing).into_iter().flat_map(|v| v.iter()).collect();
        for place in self.tail_of.get(&thing).into_iter().flatten() {
            let p = &self.places[place];
            let row = &p.rows[&thing];
            found.extend(p.viewers.iter().filter(|(_, v)| !v.counts && v.floor <= row.pos && !self.refused(v.conn, [row.owner, row.author])).map(|v| *v.0));
        }
        found
    }
    /// Those connected whom somebody refuses.
    fn refused_by(&self, person: i64) -> impl Iterator<Item = i64> {
        self.refused.get(&person).into_iter().flat_map(|c| c.iter()).filter_map(|c| self.conns[c].person)
    }
    /// Whether somebody whose it is, or who wrote it, refuses them.
    fn refused(&self, conn: usize, by: [Option<i64>; 2]) -> bool {
        let r = &self.conns[conn].refusers;
        !r.is_empty() && by.into_iter().flatten().any(|a| r.contains(&a))
    }

    /// Sorts one row of the log by what it means here. Most rows mean nothing: nobody has what they're about open.
    fn sort(&self, w: &Work, plan: &mut Plan) {
        let (r, xid) = (&w.row, w.xid);
        let connected = |p: i64| self.persons.contains_key(&p);
        if r.op == Op::Reshaped {
            let has = |c: &str| c == r.table.name || c.rsplit_once('.').is_some_and(|c| c.0 == r.table.name);
            let goes_by = |v: &View| v.asked.query.when.iter().any(|(c, _)| has(c));
            let views = self.views.iter().filter(|(n, v)| w.only.as_ref().is_none_or(|o| o.contains(n)) && goes_by(v));
            plan.again.extend(views.map(|(n, _)| (xid, n)));
            match plan.reshaped.iter_mut().find(|t| t.0.oid == r.table.oid) {
                Some(t) => t.1.add(To::of(w)),
                None => plan.reshaped.push((r.table.clone(), To::of(w))),
            }
            return;
        }
        let dirty = |plan: &mut Plan, thing: i64, a: Aspects| {
            if self.watched(thing) {
                let e = plan.dirty.entry(thing).or_insert_with(|| (Aspects::default(), To::Only(Default::default())));
                e.0.add(a);
                e.1.add(To::of(w));
            }
        };
        match &*r.table.name {
            "placed" => {
                let (Some(thing), Some(place)) = (r.thing("thing"), r.thing("place")) else { return };
                let points = r.text("shares") == Some("f");
                if !points {
                    plan.turned.add(thing, To::of(w));
                }
                if self.places.contains_key(&place) {
                    plan.arrivals.entry((thing, place)).or_insert_with(|| To::Only(Default::default())).add(To::of(w));
                    plan.placed.entry((thing, place)).or_default().push((xid, r.op == Op::New, To::of(w)));
                }
                // A piece is placed quietly. One that goes may be known only as being there.
                if r.op != Op::New || r.text("quiet") == Some("t") {
                    dirty(plan, place, Aspects { parts: true, ..Default::default() });
                }
                // Who points at it from where is theirs to know.
                if let Some(p) = r.thing("actor").filter(|p| points && connected(*p) && (self.watched(thing) || plan.born.0.contains_key(&thing))) {
                    plan.mine.insert((p, thing));
                }
                // Something that only points here opens nothing.
                if self.above.contains_key(&thing) && !points {
                    plan.moved.push((xid, thing));
                }
            }
            "thing" => {
                let Some(thing) = r.thing("id") else { return };
                match r.op {
                    Op::Gone => {
                        if self.watched(thing) {
                            plan.gone.insert(thing);
                        }
                        if self.above.contains_key(&thing) {
                            plan.moved.push((xid, thing));
                        }
                    }
                    Op::Changed => {
                        // Someone who went, of whom only a number is left, so that what they exchanged adds up.
                        if r.text("made_at").and_then(crate::wal::moment) == Some(0) {
                            plan.gone.insert(thing);
                        }
                        dirty(plan, thing, Aspects { author: true, ..Default::default() });
                    }
                    Op::New => {
                        plan.born.add(thing, To::of(w));
                    }
                    Op::Reshaped => {}
                }
            }
            // Whose name is on it.
            "copied" => {
                let Some(thing) = r.thing("thing") else { return };
                dirty(plan, thing, Aspects { author: true, ..Default::default() });
                // Those whom the author refuses may see it now, or not any more.
                if let Some(a) = r.thing("author") {
                    plan.persons.extend(self.refused_by(a).map(|p| (xid, p)));
                }
            }
            "may" => {
                let (Some(thing), Some(who)) = (r.thing("thing"), r.thing("who")) else { return };
                let catalog = self.world.catalog.load();
                let has = |acts: &[String]| r.text("act").is_none_or(|a| acts.iter().any(|x| x == a));
                plan.ruled.add(thing, To::of(w));
                if has(&catalog.notices) {
                    plan.notice.insert(thing);
                }
                if r.text("stand") == Some("self") {
                    if connected(who) {
                        plan.persons.push((xid, who));
                    }
                } else {
                    plan.rules.push((xid, thing, has(&catalog.sees)));
                }
            }
            // It says nothing about what may be seen.
            "may_with" => plan.rules.extend(r.thing("thing").map(|t| (xid, t, false))),
            "refuses" => {
                if let Some(who) = r.thing("who").filter(|w| connected(*w)) {
                    plan.persons.push((xid, who));
                }
                plan.notice.extend(r.thing("person"));
            }
            // Others are in this group now, or not any more.
            "includes" => plan.stands.extend(r.thing("of").map(|of| (xid, "member".into(), of, None))),
            "implies" => {
                if matches!(r.text("also"), Some("see" | "notice")) {
                    plan.everyone = Some(xid);
                }
            }
            "tally" => {
                if let Some(t) = r.thing("thing") {
                    plan.often.push((t, xid));
                    dirty(plan, t, Aspects { counts: true, ..Default::default() });
                }
            }
            "refers" => {
                if let Some(t) = r.thing("thing") {
                    dirty(plan, t, Aspects { refers: true, ..Default::default() });
                }
            }
            "sealed" => {
                if let Some(t) = r.thing("thing") {
                    dirty(plan, t, Aspects { sealed: true, ..Default::default() });
                }
            }
            "words" if r.op != Op::Gone && !self.when.is_empty() => {
                if let (Some(t), Some(c)) = (r.thing("thing"), r.table.column("thing"))
                    && self.when.contains_key(&(Column(r.table.oid, c), 0))
                {
                    plan.words.push((t, To::of(w)));
                }
            }
            "has_in" => {
                let (Some(thing), Some(place)) = (r.thing("thing"), r.thing("place")) else { return };
                dirty(plan, thing, Aspects { has: true, ..Default::default() });
                // For those who want only what has something, it may be there now, or not any more.
                let picks = self.picks(place, &To::of(w));
                if !picks.is_empty() {
                    plan.arrivals.entry((thing, place)).or_insert_with(|| To::Only(Default::default())).add(To::Only(picks));
                }
            }
            "said_edit" => {
                // One that takes the place of others says nothing new.
                if let (Some(t), Some(v), Op::New, Some("f")) = (r.thing("thing"), r.text("version").and_then(|v| v.parse().ok()), r.op, r.text("whole")) {
                    plan.often.push((t, xid));
                    plan.texts.push((t, v));
                }
            }
            "file" => plan.files.extend(r.text("hash").map(str::to_owned)),
            // What others' code reads can't be known.
            "shaped" if r.op == Op::New => {
                let views = self.views.iter().filter(|(n, v)| v.asked.theirs && w.only.as_ref().is_none_or(|o| o.contains(n)));
                plan.again.extend(views.map(|(n, _)| (xid, n)));
            }
            _ => {}
        }
        if (r.table.kind || r.table.shown)
            && let Some(t) = r.about()
        {
            dirty(plan, t, Aspects { kinds: vec![r.table.name.as_str().into()], ..Default::default() });
        }
        if let "named" | "known_as" | "pictured" | "handle" | "detail" | "known_detail" = &*r.table.name
            && let Some(p) = r.thing("thing").or_else(|| r.thing("person"))
        {
            plan.notice.insert(p);
            if self.named(p) {
                plan.people.insert(p);
            }
            if let ("known_as" | "known_detail", Some(place)) = (&*r.table.name, r.thing("place")) {
                plan.known.insert((p, place));
            } else if matches!(&*r.table.name, "handle" | "detail") {
                // How they are everywhere shows through where they're known otherwise.
                plan.known.insert((p, 0));
            } else if r.table.name != "named" || r.op != Op::New {
                plan.renamed.insert(p);
            }
        }
        if r.table.mark
            && let (Some(t), Some(p)) = (r.about(), r.thing("person"))
            && connected(p)
            && self.watched(t)
        {
            plan.mine.insert((p, t));
        }
        for (stand, who, person) in &r.table.stands {
            let person = r.thing(person);
            // Whoever refuses somebody may let them see what's in places that both are in.
            plan.persons.extend(person.into_iter().flat_map(|p| self.refused_by(p)).map(|p| (xid, p)));
            if let Some(who) = r.thing(who)
                && person.is_none_or(connected)
            {
                plan.stands.push((xid, stand.clone(), who, person));
                if let Some(p) = person.filter(|p| self.persons.get(p).is_some_and(|c| c.iter().any(|c| !self.conns[c].refusers.is_empty()))) {
                    plan.persons.push((xid, p));
                }
            }
        }
        let any = (Column(r.table.oid, 0), 0);
        for (column, key) in r.things.iter().map(|(c, id)| (*c, (Column(r.table.oid, *c), *id))).chain([(0, any)]) {
            let Some(views) = self.when.get(&key) else { continue };
            for v in views.iter().filter(|v| w.only.as_ref().is_none_or(|o| o.contains(v))) {
                // It's followed for what's only pointed at. The places in it are in `inner_place`.
                if &*r.table.name == "placed"
                    && r.text("shares") == Some("t")
                    && self.views[v].asked.query.name == "pages"
                    && r.table.column("place") == Some(column)
                {
                    continue;
                }
                let one = (&*r.table.name == "seen" && column != 0).then(|| r.thing("place")).flatten();
                match (self.views[v].asked.query.live, one) {
                    (Live::Unread, Some(p)) => {
                        if self.views[v].places.contains(&p) {
                            plan.recount.push((v, Some(p)));
                        }
                    }
                    _ => {
                        plan.again.insert((xid, v));
                    }
                }
            }
        }
    }

    /// The views in which something may be seen or not that couldn't, or could, before, by what's known without asking;
    /// and whether more of them can have changed than that the whole place is open or not.
    fn concerned(&self, plan: &Plan) -> Vec<(u32, usize, bool)> {
        let mut found = vec![];
        for (xid, thing, sees) in &plan.rules {
            if *thing == 1 {
                found.extend(self.views.iter().map(|v| (*xid, v.0, false)));
            }
            let views = self.above.get(thing).into_iter().flat_map(|v| v.iter());
            found.extend(views.filter(|v| *sees || self.views[*v].asked.query.live == Live::Again).map(|v| (*xid, v, false)));
        }
        for (xid, thing) in &plan.moved {
            found.extend(self.above.get(thing).into_iter().flat_map(|v| v.iter()).map(|v| (*xid, v, false)));
        }
        for (xid, person) in &plan.persons {
            for c in self.persons.get(person).into_iter().flat_map(|c| c.iter()) {
                found.extend(self.conns[c].views.values().map(|v| (*xid, *v, true)));
            }
        }
        if let Some(xid) = plan.everyone {
            found.extend(self.views.iter().map(|v| (xid, v.0, false)));
        }
        found
    }

    async fn process(&mut self, work: Vec<Work>) {
        // Should it fail, nothing says what came of these.
        let from = std::mem::replace(&mut self.came, self.seq);
        let mut plan = Plan::default();
        let mut restrict: Option<FxHashSet<usize>> = Some(Default::default());
        // What's made up for to some may be missed again, if they're set aside again.
        let mut since: FxHashMap<usize, u64> = FxHashMap::default();
        let mut last = 0;
        for w in &work {
            self.sort(w, &mut plan);
            // They come together, the first of them first.
            if let Some(o) = w.only.as_ref().filter(|o| Arc::as_ptr(o) as usize != last) {
                for v in o.iter() {
                    let s = since.entry(*v).or_insert(from);
                    *s = (*s).min(w.seq - 1);
                }
                last = Arc::as_ptr(o) as usize;
            }
            match (&mut restrict, &w.only) {
                (Some(r), Some(o)) => r.extend(o.iter()),
                _ => restrict = None,
            }
            if w.only.is_none() {
                self.housekeeping(&w.row);
            }
        }
        for (thing, aspects, to) in std::mem::take(&mut self.late) {
            if self.watched(thing) {
                plan.late.insert(thing);
                let e = plan.dirty.entry(thing).or_insert_with(|| (Aspects::default(), To::Only(Default::default())));
                e.0.add(aspects);
                e.1.add(to);
            }
        }
        let mut xids: Vec<u32> = work.iter().map(|w| w.xid).filter(|x| *x != 0).collect();
        xids.dedup();
        drop(work);

        // Counts change all the time on what's popular. One message says as much as a hundred.
        let (now, every) = (Instant::now(), self.world.config.counts_every);
        let mut waits: FxHashMap<i64, Instant> = FxHashMap::default();
        plan.dirty.retain(|thing, (aspects, to)| {
            // Text written together changes as often.
            let often = plan.texts.iter().any(|t| t.0 == *thing);
            if !matches!(to, To::All) || !(aspects.counts || often) {
                return true;
            }
            let said = |k: &Arc<str>| often && &**k == "said";
            match self.counted.get_mut(thing) {
                Some((due, wait)) => {
                    waits.insert(*thing, *due);
                    let mut put_off = Aspects { counts: aspects.counts, ..Default::default() };
                    put_off.kinds = aspects.kinds.iter().filter(|k| said(k)).cloned().collect();
                    aspects.counts = false;
                    aspects.kinds.retain(|k| !said(k));
                    wait.get_or_insert_default().add(put_off);
                }
                None => {
                    self.counted.insert(*thing, (now + every, None));
                    self.count_due.push_back((now + every, *thing));
                }
            }
            !aspects.is_empty()
        });
        for (thing, xid) in &plan.often {
            if let Some(due) = waits.get(thing) {
                let t = self.put_off.entry(*xid).or_insert(*due);
                *t = (*t).max(*due);
            }
        }

        let mut upto = 0;
        let facts = match self.look_up(&xids, &mut plan, &mut upto).await {
            Ok(f) => f,
            Err(e) => {
                tracing::error!("reading what changed: {e}");
                // Nobody can be told, so everybody is looked at again.
                self.heard(Wal::Missed);
                return;
            }
        };

        // Whoever looks for what waits, or asks who may be told, asks once. They're to find what the log has brought.
        if self.wakes != (false, false) || !plan.notice.is_empty() {
            let sql = "select pg_current_snapshot()::text";
            let saw = |s: &str| xids.iter().all(|x| Seen::parse(s, "").has(*x));
            loop {
                match sqlx::query_scalar::<_, String>(sql).fetch_one(&self.world.hub_db).await {
                    Ok(s) if !saw(&s) => tokio::time::sleep(Duration::from_micros(200)).await,
                    Ok(_) => break,
                    Err(e) => {
                        tracing::warn!("waiting for what was committed: {e}");
                        break;
                    }
                }
            }
            let (later, rank) = std::mem::take(&mut self.wakes);
            if later {
                self.world.clock.later.notify_one();
            }
            if rank {
                self.world.clock.rank.notify_one();
            }
        }

        // Up to the moment that was read at, the log may hold something that took a right away.
        while self.read < upto {
            match self.wal.recv().await {
                Some(Wal::Missed) | None => {
                    self.heard(Wal::Missed);
                    return;
                }
                Some(w) => self.heard(w),
            }
        }
        // For views that are being read, which may not have seen it.
        for r in self.recent.iter_mut().rev().take_while(|r| r.seq > from) {
            let mut came = Relevant { asked: plan.came.asked.iter().filter(|p| p.0 == r.xid).copied().collect(), ..Default::default() };
            came.persons.extend(plan.came.persons.iter().filter(|p| p.0 == r.xid));
            came.rules.extend(plan.came.rules.iter().filter(|p| p.0 == r.xid));
            r.came = Some(came);
        }
        let mut later = Plan::default();
        for d in &self.ahead {
            for row in &d.rows {
                self.sort(&Work { seq: 0, xid: d.xid, row: row.clone(), only: None }, &mut later);
            }
        }
        if !later.stands.is_empty() {
            match self.relevant(&later.stands).await {
                Ok(more) => {
                    later.persons.extend(more.persons);
                    later.rules.extend(more.rules);
                }
                Err(_) => later.everyone = Some(0),
            }
        }
        let mut concerned = self.concerned(&plan);
        if let Some(r) = &restrict {
            concerned.retain(|v| r.contains(&v.1));
        }
        concerned.extend(self.concerned(&later));
        self.check(concerned, from, &since);
        plan.notice.extend(later.notice);
        if !plan.notice.is_empty() || !plan.persons.is_empty() || plan.everyone.is_some() {
            let mut people: Vec<i64> = plan.notice.drain().collect();
            people.extend(plan.persons.iter().map(|p| p.1));
            self.now(now::Cmd::Rights(plan.everyone.is_none().then_some(people)));
        }

        self.deliver(plan, facts);
    }

    /// What isn't about anybody's views.
    fn housekeeping(&mut self, r: &Row) {
        match &*r.table.name {
            "later" => self.wakes.0 = true,
            "rank_due" | "ranks_by" if r.op == Op::New => self.wakes.1 = true,
            "server.session" if r.op == Op::Gone => {
                for c in r.text("token").and_then(|t| self.sessions.get(t)).into_iter().flat_map(|v| v.iter()) {
                    self.conns[c].kill.cancel();
                }
            }
            "acts_as" if r.op == Op::Gone => {
                let (account, person) = (r.text("account").and_then(|a| Uuid::parse_str(a).ok()), r.thing("person"));
                for c in person.and_then(|p| self.persons.get(&p)).into_iter().flat_map(|v| v.iter()) {
                    if self.conns[c].account == account {
                        self.conns[c].kill.cancel();
                    }
                }
            }
            _ => {}
        }
        if let (Some(at), true) = (r.until, r.op != Op::Gone) {
            let _ = self.world.clock.until.send((at, r.clone()));
        }
    }
}

/// A thing, and whether this is about what's in it; what that points at; and who is asked about.
type Pointing = ((i64, bool), Vec<i64>, FxHashSet<i64>);
type Whole = FxHashMap<(i64, bool), FxHashMap<i64, bool>>;
/// What had to be asked about a batch of changes, all of it read after they were committed.
#[derive(Default)]
struct Facts {
    arrivals: Vec<((i64, i64), Arrival)>,
    dirty: FxHashMap<i64, (Item, Vec<Value>)>,
    /// Who may see what a thing points at, where it was left out of what everyone gets, and whether all of it.
    /// Of each thing, and of whether that's what is in it.
    fuller: Whole,
    mine: Vec<(i64, i64, Value)>,
    people: Vec<(i64, Option<i64>, Value)>,
    edits: Vec<(i64, i32, String)>,
}

#[derive(Default, Clone)]
struct Relevant {
    /// Whose standings were looked at.
    asked: FxHashSet<(u32, i64)>,
    persons: Vec<(u32, i64)>,
    rules: Vec<(u32, i64, bool)>,
}

/// Asks until the answer has seen every one of these transactions, which is nearly always the first time: the log can
/// bring a commit just before others can see it. A macro, as the compiler can't yet tell that an async closure is `Send`.
macro_rules! after {
    ($xids:expr, $ask:block) => {
        loop {
            let (seen, t): (Seen, _) = $ask;
            if $xids.iter().all(|x| seen.has(*x)) {
                break (seen, t);
            }
            tokio::time::sleep(Duration::from_micros(200)).await;
        }
    };
}

/// Reading what's needed to say what changed.
impl Hub {
    /// Which of these ways to stand to something any rule goes by.
    async fn relevant(&self, stands: &[(u32, String, i64, Option<i64>)]) -> sqlx::Result<Relevant> {
        let (names, whos): (Vec<&str>, Vec<i64>) = stands.iter().map(|s| (&*s.1, s.2)).unzip();
        let mut found = Relevant { asked: stands.iter().filter_map(|s| Some((s.0, s.3?))).collect(), ..Default::default() };
        // Who stands so may be in a group by that, and in others by being in that one.
        for (n, things) in sqlx::query_as::<_, (i64, Vec<i64>)>(
            "with recursive g(n, stand, who) as (
               select s.n, s.stand, s.who from unnest($1::text[], $2::bigint[]) with ordinality s(stand, who, n)
               union select g.n, 'member', i.of from g join includes i on i.who = g.who and i.stand = g.stand)
             select g.n, array_agg(distinct m.thing) from g join may m on m.who = g.who and m.stand = g.stand group by g.n",
        )
        .bind(names)
        .bind(whos)
        .fetch_all(&self.world.hub_db)
        .await?
        {
            let (xid, _, _, person) = &stands[n as usize - 1];
            match person {
                Some(p) => found.persons.push((*xid, *p)),
                // Whose it was isn't in the log, so it may have been anybody's.
                None => found.rules.extend(things.into_iter().map(|t| (*xid, t, true))),
            }
        }
        Ok(found)
    }

    async fn look_up(&self, xids: &[u32], plan: &mut Plan, upto: &mut u64) -> Result<Facts, sqlx::Error> {
        let world = self.world.clone();
        let (db, lsn) = (&world.hub_db, world.about.lsn);
        let mut facts = Facts::default();
        let mut saw = |s: &Seen| *upto = (*upto).max(s.lsn);

        if !plan.stands.is_empty() {
            let sql = format!("select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn");
            let (seen, ()) = after!(xids, {
                let r = crate::db::sql(&sql).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), ())
            });
            saw(&seen);
            let more = self.relevant(&plan.stands).await?;
            plan.came = more.clone();
            plan.persons.extend(more.persons);
            // For those it's allowed to now, it's as if it had just come.
            plan.ruled.all(more.rules.iter().map(|r| r.1));
            plan.rules.extend(more.rules);
        }
        if !plan.ruled.0.is_empty() || !plan.files.is_empty() || !plan.persons.is_empty() {
            let ruled: Vec<i64> = plan.ruled.0.keys().copied().collect();
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn,
                   (select jsonb_agg(jsonb_build_array(p.thing, p.place)) from placed p where p.thing = any ($1)) as places,
                   (select jsonb_agg(jsonb_build_array(p.place, q.place)) from placed p join placed q on q.thing = p.place where p.thing = any ($1) and p.quiet) as within,
                   (select array_agg(m.thing) from media m where m.file = any (select decode(substr(h, 3), 'hex') from unnest($2::text[]) h)) as media"
            );
            let (seen, r) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&ruled).bind(&plan.files).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r)
            });
            saw(&seen);
            // What has rules of its own may now be there for some it wasn't there for.
            for p in r.get::<Option<Value>, _>("places").iter().filter_map(Value::as_array).flatten() {
                let (Some(thing), Some(place)) = (p[0].as_i64(), p[1].as_i64()) else { continue };
                let to = &plan.ruled.0[&thing];
                if self.places.contains_key(&place) {
                    plan.arrivals.entry((thing, place)).or_insert_with(|| to.clone()).add(to.clone());
                }
                // A piece with rules of its own isn't shown with what it's in.
                if self.watched(place) {
                    let e = plan.dirty.entry(place).or_insert_with(|| (Aspects::default(), to.clone()));
                    e.0.parts = true;
                    e.1.add(to.clone());
                }
            }
            // What it's in may have a picture now for some it had none for, who then don't have it in what's only of pictures.
            for p in r.get::<Option<Value>, _>("within").iter().filter_map(Value::as_array).flatten() {
                let (Some(thing), Some(place)) = (p[0].as_i64(), p[1].as_i64()) else { continue };
                let picks = self.picks(place, &To::All);
                if !picks.is_empty() {
                    plan.arrivals.entry((thing, place)).or_insert_with(|| To::Only(Default::default())).add(To::Only(picks));
                }
            }
            for m in r.get::<Option<Vec<i64>>, _>("media").unwrap_or_default() {
                if self.watched(m) {
                    let e = plan.dirty.entry(m).or_insert_with(|| (Aspects::default(), To::All));
                    e.0.add(Aspects { kinds: vec!["media".into()], ..Default::default() });
                    e.1 = To::All;
                }
            }
        }

        // Being somewhere else too may show something, where it was already, to those it was kept from there: by a rule of its
        // own, or because its author refuses them, which goes by both being in the same places.
        let elsewhere: Vec<i64> = plan.turned.0.keys().filter(|t| !plan.born.to_all(**t)).copied().collect();
        if !elsewhere.is_empty() {
            let refusing: Vec<i64> = self.refused.keys().copied().collect();
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn,
                   (select jsonb_agg(jsonb_build_array(p.thing, p.place)) from placed p join thing t on t.id = p.thing where p.thing = any ($1) and p.shares
                     and (exists (select 1 from may m where m.thing = p.thing) or t.author = any ($2))) as places"
            );
            let (seen, r) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&elsewhere).bind(&refusing).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r)
            });
            saw(&seen);
            for p in r.get::<Option<Value>, _>("places").iter().filter_map(Value::as_array).flatten() {
                let (Some(thing), Some(place)) = (p[0].as_i64(), p[1].as_i64()) else { continue };
                if self.places.contains_key(&place) {
                    let to = plan.turned.0[&thing].clone();
                    plan.arrivals.entry((thing, place)).or_insert_with(|| to.clone()).add(to);
                }
            }
        }

        // Of whatever has a row in a table that's another now, nobody has it as it is.
        for (table, to) in std::mem::take(&mut plan.reshaped) {
            let Some(about) = table.about.as_ref().filter(|_| table.kind || table.shown || table.mark) else { continue };
            let watched: Vec<i64> = self.things.keys().chain(self.tail_of.keys()).copied().collect();
            let (tbl, about) = (crate::query::dotted(&table.name), crate::query::quoted(about));
            let person = if table.mark { "x.person" } else { "null::bigint" };
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn, (select jsonb_agg(distinct jsonb_build_array(x.{about}, {person})) from {tbl} x where x.{about} = any ($1)) as those"
            );
            let (seen, those) = after!(xids, {
                match crate::db::sql(&sql).bind(&watched).fetch_one(db).await {
                    Ok(r) => (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Option<Value>, _>("those")),
                    // It has changed again already, which the log will say.
                    Err(sqlx::Error::Database(e)) if e.code().is_some_and(|c| c.starts_with("42")) => break (Seen::default(), None),
                    Err(e) => return Err(e),
                }
            });
            saw(&seen);
            for r in those.iter().filter_map(Value::as_array).flatten() {
                let Some(thing) = r[0].as_i64() else { continue };
                if table.kind || table.shown {
                    let e = plan.dirty.entry(thing).or_insert_with(|| (Aspects::default(), To::Only(Default::default())));
                    e.0.add(Aspects { kinds: vec![table.name.as_str().into()], ..Default::default() });
                    e.1.add(to.clone());
                }
                if let Some(p) = r[1].as_i64().filter(|p| self.persons.contains_key(p)) {
                    plan.mine.insert((p, thing));
                }
            }
        }

        // A search looks at any depth.
        if !plan.words.is_empty()
            && let Some(c) = world.catalog.load().column("words.thing")
        {
            let things: Vec<i64> = plan.words.iter().map(|w| w.0).collect();
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn, (select jsonb_agg(jsonb_build_array(t, u)) from unnest($1::bigint[]) t, unnest(above(t)) u) as within"
            );
            let (seen, within) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&things).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Option<Value>, _>("within"))
            });
            saw(&seen);
            for w in within.iter().filter_map(Value::as_array).flatten() {
                let (Some(thing), Some(place)) = (w[0].as_i64(), w[1].as_i64()) else { continue };
                for v in self.when.get(&(c, place)).into_iter().flat_map(|v| v.iter()) {
                    if plan.words.iter().any(|w| w.0 == thing && w.1.has(v)) {
                        plan.again.insert((0, v));
                    }
                }
            }
        }

        // What points at something that others may see now is there otherwise for some of those who have it.
        // Those to whom it's new get what points at it after it, as it is now.
        let turned: Vec<i64> = plan.turned.0.keys().chain(plan.ruled.0.keys()).filter(|t| !plan.born.to_all(**t)).copied().collect();
        if !turned.is_empty() {
            // And so is the thing itself where it points at others: seeing them went by both being in the same places.
            let from: Vec<(i64, i64)> = sqlx::query_as(
                "select r.thing, r.target from refers r where r.target = any ($1) union select r.thing, r.thing from refers r where r.thing = any ($1)",
            )
            .bind(&turned)
            .fetch_all(db)
            .await?;
            for (thing, to) in from.into_iter().filter(|f| self.watched(f.0)) {
                let news = |v: &usize| (plan.turned.has(to, *v) || plan.ruled.has(to, *v)) && !plan.born.has(to, *v);
                let some: Vec<usize> = self.all_holders(thing).into_iter().filter(news).collect();
                plan.again.extend(some.into_iter().map(|v| (0, v)));
            }
        }

        let catalog = world.catalog.load_full();
        let ask = asker(&world, &catalog, db);
        if !plan.arrivals.is_empty() || !plan.dirty.is_empty() {
            let (mut things, mut places): (Vec<i64>, Vec<i64>) = plan.arrivals.keys().copied().unzip();
            things.extend(plan.dirty.keys());
            places.resize(things.len(), 0);
            let asked = Asked { query: Arc::new(SHARED.clone()), vals: vec![Val::Things(things), Val::Things(places)], theirs: false, made: None };
            let (seen, a) = after!(xids, {
                let mut a: Answer = ask_now(&world, db, &asked).await.map_err(broken)?;
                (std::mem::take(&mut a.seen), a)
            });
            saw(&seen);
            let people = |a: &Answer, item: Option<&Item>, actor: Option<&Value>| -> Vec<Value> {
                let who: Vec<i64> = item.and_then(|i| i.author).into_iter().collect();
                let copier = item.and_then(|i| i.value.get("copied")).map(|c| &c["by"]);
                a.people
                    .iter()
                    .filter(|p| who.contains(&p.who) || copier.is_some_and(|x| p.json["person"] == *x) || actor.is_some_and(|x| p.json["person"] == *x))
                    .map(|p| p.json.clone())
                    .collect()
            };
            let mut choosy = vec![];
            let mut rows: FxHashMap<(i64, i64), AnswerRow> = FxHashMap::default();
            let mut a = a;
            let all = std::mem::take(&mut a.rows);
            for r in all {
                let thing = r.thing.unwrap_or(0);
                match r.place.filter(|p| *p != 0) {
                    Some(p) => {
                        rows.insert((thing, p), r);
                    }
                    // It came without a place, so it was asked for because it changed.
                    None => {
                        if let Some(i) = r.item {
                            let who = people(&a, Some(&i), None);
                            facts.dirty.insert(thing, (i, who));
                        }
                    }
                }
            }
            for pair in plan.arrivals.keys() {
                let row = rows.remove(pair).filter(|r| r.rest.get("there") == Some(&Value::Bool(true)));
                if row.as_ref().is_some_and(|r| !r.plain || !r.shares || r.item.as_ref().is_none_or(|i| i.ruled)) {
                    choosy.push(*pair);
                    continue;
                }
                let people = row.as_ref().map(|r| people(&a, r.item.as_ref(), r.rest.get("actor"))).unwrap_or_default();
                facts.arrivals.push((*pair, Arrival { row, people, who: None, spared: Default::default(), above: vec![] }));
            }
            for (thing, place) in choosy {
                let viewers: FxHashSet<i64> = self.places[&place].viewers.values().map(|v| self.conns[v.conn].person.unwrap_or(0)).collect();
                let vals = vec![Val::Things(vec![thing]), Val::Things(vec![place]), Val::Things(viewers.into_iter().collect())];
                let asked = Asked { query: Arc::new(CHOOSY.clone()), vals, theirs: false, made: None };
                let (seen, mut b) = after!(xids, {
                    let mut a: Answer = ask_now(&world, db, &asked).await.map_err(broken)?;
                    (std::mem::take(&mut a.seen), a)
                });
                saw(&seen);
                let row = b.rows.pop().filter(|r| r.rest.get("there") == Some(&Value::Bool(true)));
                let who: Vec<FxHashSet<i64>> = std::mem::take(&mut b.follows).into_iter().map(FxHashSet::from_iter).collect();
                // When it couldn't be told, nobody may.
                let who = Some(who.try_into().unwrap_or_default());
                let people = row.as_ref().map(|r| people(&b, r.item.as_ref(), r.rest.get("actor"))).unwrap_or_default();
                if let Some(i) = row.as_ref().and_then(|r| r.item.as_ref()).filter(|i| !i.apart.is_empty()) {
                    b.above.extend(
                        sqlx::query_scalar::<_, i64>("select distinct u from unnest($1::bigint[]) t, unnest(above(t)) u").bind(&i.apart).fetch_all(db).await?,
                    );
                }
                // Something new said in it may have made it known by more than what the first look had.
                a.people.append(&mut b.people);
                facts.arrivals.push(((thing, place), Arrival { row, people, who, spared: Default::default(), above: std::mem::take(&mut b.above) }));
            }
            let mut refused = FxHashSet::default();
            for ((thing, place), a) in &facts.arrivals {
                let by = a.row.as_ref().and_then(|r| r.item.as_ref()).map_or([None; 2], |i| [i.owner, i.author]);
                let viewers = self.places[place].viewers.values().filter(|v| self.refused(v.conn, by));
                refused.extend(viewers.filter_map(|v| Some((self.conns[v.conn].person?, *thing))));
            }
            if !refused.is_empty() {
                let (who, what): (Vec<i64>, Vec<i64>) = refused.into_iter().unzip();
                let sql = format!(
                    "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn,
                       (select jsonb_agg(jsonb_build_array(w, t, above(t))) from unnest($1::bigint[], $2::bigint[]) x(w, t) where can(w, 'see', t)) as spared"
                );
                let (seen, spared) = after!(xids, {
                    let r = crate::db::sql(&sql).bind(&who).bind(&what).fetch_one(db).await?;
                    (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Option<Value>, _>("spared"))
                });
                saw(&seen);
                for s in spared.iter().filter_map(Value::as_array).flatten() {
                    let (Some(person), Some(thing)) = (s[0].as_i64(), s[1].as_i64()) else { continue };
                    facts.arrivals.iter_mut().filter(|a| a.0.0 == thing).for_each(|a| {
                        a.1.spared.insert(person);
                        a.1.above.extend(s[2].as_array().into_iter().flatten().filter_map(Value::as_i64));
                    });
                }
            }
        }

        let mut pointing: Vec<Pointing> = vec![];
        let person = |v: &usize| self.person_of(*v);
        for ((_, place), a) in &facts.arrivals {
            for f in a.row.as_ref().and_then(|r| r.item.as_ref()).into_iter().flat_map(|i| &i.fuller) {
                pointing.push(((f.thing, f.within), f.those.clone(), self.places[place].viewers.keys().map(person).collect()));
            }
        }

        for (which, those, who) in pointing {
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn,
                   (select jsonb_agg(jsonb_build_array(v, n)) from (select v, (select count(*) from unnest($2::bigint[]) t where can(nullif(v, 0), 'see', t)) as n
                      from unnest($1::bigint[]) v) x where n > 0) as who"
            );
            let all = those.len() as i64;
            let who: Vec<i64> = who.into_iter().collect();
            let (seen, who) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&who).bind(&those).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Option<Value>, _>("who"))
            });
            saw(&seen);
            let e = facts.fuller.entry(which).or_default();
            e.extend(who.iter().filter_map(Value::as_array).flatten().filter_map(|w| Some((w[0].as_i64()?, w[1].as_i64()? == all))));
        }

        // Something that was there before may be something a person already said something about.
        let mut mine: FxHashSet<(i64, i64)> = plan.mine.clone();
        // What only points at it isn't counted. Of those who have none, nothing need be said.
        let mut perhaps: FxHashSet<(i64, i64)> = FxHashSet::default();
        for ((thing, place), a) in &facts.arrivals {
            let Some(item) = a.row.as_ref().and_then(|r| r.item.as_ref()) else { continue };
            let counted = counted(item, true);
            let old: Vec<i64> =
                std::iter::once(*thing).chain(item.parts.iter().map(|p| p.0)).filter(|t| !counted.contains(t) && !plan.born.to_all(*t)).collect();
            if !old.is_empty() {
                let to = &plan.arrivals[&(*thing, *place)];
                let viewers = self.places[place].viewers.iter().filter(|(n, v)| !v.counts && v.tail && to.has(**n));
                perhaps.extend(viewers.filter_map(|(_, v)| self.conns[v.conn].person).flat_map(|p| old.iter().map(move |t| (p, *t))));
            }
            if !counted.is_empty() {
                let to = &plan.arrivals[&(*thing, *place)];
                let viewers = self.places[place].viewers.iter().filter(|(n, v)| !v.counts && v.tail && to.has(**n));
                mine.extend(viewers.filter_map(|(_, v)| self.conns[v.conn].person).flat_map(|p| counted.iter().map(move |t| (p, *t))));
            }
        }
        for (thing, (item, _)) in &facts.dirty {
            let counted = if plan.dirty.get(thing).is_some_and(|d| d.0.parts) { counted(item, false) } else { vec![] };
            if !counted.is_empty() {
                let holders = self.holders(*thing);
                mine.extend(holders.iter().filter_map(|v| self.conns[self.views[*v].conn].person).flat_map(|p| counted.iter().map(move |t| (p, *t))));
            }
        }
        for ((thing, _), a) in &facts.arrivals {
            for f in a.row.as_ref().and_then(|r| r.item.as_ref()).into_iter().flat_map(|i| &i.fuller).filter(|f| f.within && !plan.born.to_all(*thing)) {
                let who = facts.fuller.get(&(f.thing, true)).into_iter().flatten().filter(|w| *w.1 && *w.0 != 0);
                perhaps.extend(who.flat_map(|w| f.those.iter().map(move |t| (*w.0, *t))));
            }
        }
        perhaps.retain(|p| !mine.contains(p));
        mine.extend(&perhaps);
        if !mine.is_empty() {
            let (who, what): (Vec<i64>, Vec<i64>) = mine.into_iter().unzip();
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn, (select jsonb_agg(jsonb_build_array(w.person, w.thing,
                   marks_of(w.person, w.thing, array(select distinct y.what from tally y where y.thing = w.thing)))) from unnest($1::bigint[], $2::bigint[]) w(person, thing)) as marks"
            );
            let (seen, marks) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&who).bind(&what).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Option<Value>, _>("marks"))
            });
            saw(&seen);
            let mut marks = marks.unwrap_or_default();
            let mut ids = vec![];
            for m in marks.as_array_mut().into_iter().flatten() {
                ask.marks(&mut m[2], &mut |v| ids.extend(v.as_i64()));
            }
            let keys = world.keys.keys(ids).await?;
            for m in marks.as_array_mut().into_iter().flatten() {
                ask.marks(&mut m[2], &mut |v| *v = v.as_i64().and_then(|i| keys.get(&i)).map_or(Value::Null, |k| json!(k)));
                if let (Some(p), Some(t)) = (m[0].as_i64(), m[1].as_i64())
                    && !(m[2].is_null() && perhaps.contains(&(p, t)))
                {
                    facts.mine.push((p, t, if m[2].is_null() { json!([]) } else { m[2].take() }));
                }
            }
        }

        if !plan.renamed.is_empty() {
            let as_: Vec<i64> = plan.renamed.iter().copied().collect();
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn, array(select distinct k.person from known_as k where k.profile = any ($1)) as people"
            );
            let (seen, people) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&as_).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Vec<i64>, _>("people"))
            });
            saw(&seen);
            plan.notice.extend(people.iter());
            plan.people.extend(people.into_iter().filter(|p| self.named(*p)));
        }
        if !plan.people.is_empty() {
            let who: Vec<i64> = plan.people.iter().copied().collect();
            // What they go by in each place they're shown in, since which name that is may come from any of what it's in.
            let mut at: FxHashSet<(i64, i64)> = FxHashSet::default();
            for p in &who {
                at.extend(self.names.get(p).into_iter().flat_map(|v| v.iter()).flat_map(|v| self.views[v].places.iter().map(|x| (*p, *x))));
                at.extend(self.authors.get(p).into_iter().flat_map(|a| a.keys()).map(|x| (*p, *x)));
            }
            let (known, at): (Vec<i64>, Vec<i64>) = at.into_iter().unzip();
            let changed: Vec<i64> = plan.known.iter().filter(|k| k.1 != 1).map(|k| k.0).collect();
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn, (select jsonb_agg(x) from (
                   select jsonb_build_array(w, null, server.called(w, null)) as x from unnest($1::bigint[]) w
                   union all select jsonb_build_array(k.person, k.place, server.called(k.person, k.place)) from unnest($2::bigint[], $3::bigint[]) k(person, place)
                     where k.person = any ($4) or known_at(k.person, k.place) is not null) y) as people"
            );
            let (seen, people) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&who).bind(&known).bind(&at).bind(&changed).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Option<Value>, _>("people"))
            });
            saw(&seen);
            let people = people.unwrap_or_default();
            let people = people.as_array().map(Vec::as_slice).unwrap_or_default();
            let keys = world.keys.keys(people.iter().flat_map(|p| [&p[0], &p[1], &p[2]["picture"], &p[2]["profile"]]).filter_map(Value::as_i64)).await?;
            let key = |v: &Value| v.as_i64().and_then(|i| keys.get(&i));
            for p in people {
                facts.people.push((p[0].as_i64().unwrap_or(0), p[1].as_i64(), crate::query::called(key(&p[0]), key(&p[1]), &p[2], &key)));
            }
        }

        plan.texts.retain(|t| self.things.contains_key(&t.0) || self.above.contains_key(&t.0));
        if !plan.texts.is_empty() {
            let (things, versions): (Vec<i64>, Vec<i32>) = plan.texts.iter().copied().unzip();
            let sql = format!(
                "select pg_current_snapshot()::text as snapshot, {lsn}::text as lsn,
                   (select jsonb_agg(jsonb_build_array(e.thing, e.version, translate(encode(e.edit, 'base64'), E'\\n', '')) order by e.thing, e.version)
                    from said_edit e join unnest($1::bigint[], $2::int[]) x(thing, version) using (thing, version) where not e.whole) as edits"
            );
            let (_, edits) = after!(xids, {
                let r = crate::db::sql(&sql).bind(&things).bind(&versions).fetch_one(db).await?;
                (Seen::parse(r.get("snapshot"), r.get("lsn")), r.get::<Option<Value>, _>("edits"))
            });
            // What an edit says never changes, so having read past these transactions doesn't matter.
            facts.edits = edits.map(serde_json::from_value).transpose().map_err(|e| sqlx::Error::Decode(e.into()))?.unwrap_or_default();
            // Another has taken its place already.
            let there: FxHashSet<(i64, i32)> = facts.edits.iter().map(|e| (e.0, e.1)).collect();
            for (t, _) in plan.texts.iter().filter(|t| !there.contains(t)) {
                let views = self.above.get(t).into_iter().flat_map(|v| v.iter()).filter(|v| self.views[*v].asked.query.live == Live::Text);
                plan.again.extend(views.map(|v| (0, v)));
            }
        }
        Ok(facts)
    }
}

/// The things in an item, and it itself, that anything is counted about, which are those people can have said something about.
fn counted(item: &Item, itself: bool) -> Vec<i64> {
    let own = (itself && item.value.contains_key("counts")).then_some(item.id);
    let parts = item.value.get("parts").and_then(Value::as_array).into_iter().flatten().filter(|p| p.pointer("/item/counts").is_some());
    own.into_iter().chain(parts.filter_map(|p| item.parts.iter().find(|(_, k)| p["thing"] == json!(k)).map(|p| p.0))).collect()
}

fn broken(r: Refusal) -> sqlx::Error {
    match r {
        Refusal::Broken(e) => e,
        Refusal::No(code, why) => sqlx::Error::Protocol(format!("{code} {why}")),
    }
}

/// Sending.
impl Hub {
    /// 0 for nobody signed in.
    fn person_of(&self, view: usize) -> i64 {
        self.conns[self.views[view].conn].person.unwrap_or(0)
    }
    fn each_once(&mut self, views: impl IntoIterator<Item = usize>, m: &Utf8Bytes) {
        self.stamp += 1;
        let stamp = self.stamp;
        for v in views {
            let conn = self.views[v].conn;
            if self.conns[conn].stamp != stamp {
                self.conns[conn].stamp = stamp;
                self.conns[conn].told += 1;
                self.send(conn, m.clone());
            }
        }
    }

    fn deliver(&mut self, plan: Plan, facts: Facts) {
        for (pair, arrival) in facts.arrivals {
            let to = plan.arrivals.get(&pair).cloned().unwrap_or(To::All);
            self.arrive(pair, arrival, to, plan.placed.get(&pair).map_or(&[], Vec::as_slice), &facts.fuller);
        }
        for (thing, (aspects, to)) in &plan.dirty {
            let Some((item, people)) = facts.dirty.get(thing) else { continue };
            if plan.late.contains(thing) {
                for v in self.all_holders(*thing) {
                    if !self.views[v].live && to.has(v) {
                        self.views[v].owed.push((*thing, aspects.clone()));
                    }
                }
            }
            self.changed(*thing, aspects, to, item, people);
        }
        for (person, thing, marks) in facts.mine {
            let holders = self.holders(thing);
            let holders: Vec<usize> = holders.into_iter().filter(|v| self.conns[self.views[*v].conn].person == Some(person)).collect();
            if let Some(key) = self.world.keys.cached(thing).filter(|_| !holders.is_empty()) {
                self.each_once(holders, &json!({"mine": key, "marks": marks}).to_string().into());
            }
        }
        for who in &plan.people {
            for (_, place, named) in facts.people.iter().filter(|p| p.0 == *who) {
                // Another name in a place concerns those who have the place open.
                let mut views: FxHashSet<usize> =
                    self.names.get(who).into_iter().flat_map(|v| v.iter()).filter(|v| place.is_none_or(|p| self.views[*v].places.contains(&p))).collect();
                for p in self.authors.get(who).into_iter().flat_map(|p| p.keys()).filter(|p| place.is_none_or(|x| x == **p)) {
                    views.extend(self.places[p].viewers.iter().filter(|v| !v.1.counts).map(|v| *v.0));
                }
                views.retain(|v| self.views[*v].live);
                self.each_once(views, &json!({"people": [named]}).to_string().into());
            }
        }
        for thing in &plan.gone {
            let holders = self.holders(*thing);
            match self.world.keys.cached(*thing) {
                Some(key) => self.each_once(holders, &json!({"gone": key}).to_string().into()),
                None => self.look_again(holders),
            }
            for p in self.tail_of.get(thing).cloned().unwrap_or_default() {
                if let Some(place) = self.places.get_mut(&p) {
                    let_go(place, &mut self.tail_of, &mut self.authors, p, *thing);
                }
            }
            for v in self.things.remove(thing).into_iter().flat_map(|v| v.iter().collect::<Vec<_>>()) {
                self.views[v].things.swap_remove(thing);
            }
        }
        for (thing, version, edit) in facts.edits {
            let views: Vec<usize> = self
                .above
                .get(&thing)
                .into_iter()
                .flat_map(|v| v.iter())
                .filter(|v| {
                    let v = &self.views[*v];
                    v.live && v.asked.query.live == Live::Text && v.asked.thing(0) == Some(thing)
                })
                .collect();
            if let Some(key) = self.world.keys.cached(thing) {
                self.each_once(views, &json!({"text": key, "version": version, "edit": edit.replace('\n', "")}).to_string().into());
            }
        }
        for (v, place) in plan.recount {
            if self.views.contains(v) {
                self.again(v, place);
            }
        }
        for (xid, v) in plan.again {
            if self.views.get(v).is_some_and(|w| xid == 0 || !w.seen.has(xid)) {
                self.again(v, None);
            }
        }
    }

    /// Nobody here knows any more by which key these have something that went, so they get what they have now instead.
    fn look_again(&mut self, views: FxHashSet<usize>) {
        for v in views {
            self.set_aside(v);
            self.load(v);
        }
    }

    /// Something came to be in a place, or is there in another way than before, or not any more.
    fn arrive(&mut self, (thing, place): (i64, i64), a: Arrival, to: To, placed: &[Turn], fuller: &Whole) {
        let Some(p) = self.places.get(&place) else { return };
        let holders = self.holders(thing);
        let (Some(key), Some(place_key)) = (self.world.keys.cached(thing), self.world.keys.cached(place)) else { return self.look_again(holders) };
        let item = a.row.as_ref().and_then(|r| r.item.as_ref());
        let (author, owner) = (item.and_then(|i| i.author), item.and_then(|i| i.owner));
        let ranked = a.row.as_ref().is_some_and(|r| r.rest.get("rank").is_some_and(|r| !r.is_null()));
        let holds = item.is_some_and(|i| i.holds);
        let removed = item.is_some_and(|i| i.value.contains_key("removed"));
        let within = |i: &Item| i.fuller.iter().filter(|f| f.within && f.thing == thing).map(|f| f.rest.clone()).next();
        let whole = item.and_then(within);
        let pieces = whole.is_some() || item.is_some_and(|i| i.value.contains_key("parts") || i.value.contains_key("has"));
        let has = item.and_then(|i| i.value.get("has"));
        let mut anew = vec![];
        // Those who get it with what's in it, without that, only that it's there, that there's something new, and that it's gone.
        let (mut full, mut outside, mut bare, mut counts, mut out) = (vec![], vec![], vec![], vec![], vec![]);
        let mut kept_from = vec![];
        let pos = a.row.as_ref().map_or(0, |r| r.pos);
        for (view, v) in p.viewers.iter().filter(|(n, _)| self.views[**n].live && to.has(**n)) {
            let person = self.conns[v.conn].person.unwrap_or(0);
            let is = match &v.only {
                Only::All => true,
                Only::Arranged => ranked,
                Only::Holds => holds,
                Only::Has(wanted) => {
                    let inside = a.who.as_ref().is_none_or(|w| w[2].contains(&person));
                    let is = inside && crate::query::has_all(has, wanted);
                    // It may be one by what not everybody sees.
                    if !is && inside && whole.as_ref().is_some_and(|w| crate::query::has_all(w.get("has"), wanted)) {
                        anew.push((*view, None));
                        continue;
                    }
                    // One that has it hears how it is now, and takes it out by that: other views of theirs keep it.
                    is || holders.contains(view)
                }
            };
            let there = a.row.is_some()
                && is
                && (!removed || v.removed)
                && a.who.as_ref().is_none_or(|w| w[0].contains(&person))
                && (!self.refused(v.conn, [owner, author]) || a.spared.contains(&person));
            if v.counts {
                if a.who.is_some() {
                    kept_from.push(*view);
                }
                let Some(c) = self.views[*view].counted.get(&place) else { continue };
                let since = |p: &&Turn| p.2.has(*view) && (p.0 == 0 || !c.seen.has(p.0));
                match placed.iter().find(since) {
                    // It wasn't there when it was counted. A client counts from the newest it knows of on.
                    Some((_, true, _)) if !there || pos > c.last => counts.extend(there.then_some(*view)),
                    None if placed.iter().any(|p| p.2.has(*view)) => {}
                    // Whether it was among the unread isn't known here.
                    _ => anew.push((*view, Some(place))),
                }
            } else if !there {
                if holders.contains(view) {
                    out.push(*view);
                } else if v.tail && a.row.is_some() {
                    kept_from.push(*view);
                }
            } else if v.tail || holders.contains(view) {
                match &a.who {
                    Some(w) if !w[1].contains(&person) => bare.push(*view),
                    Some(w) if pieces && !w[2].contains(&person) => outside.push(*view),
                    _ => full.push(*view),
                }
            }
        }
        if removed && !out.is_empty() {
            // Whoever has it in another view hears how it is now, and takes it out of this one by that.
            let still: FxHashSet<usize> = [&full, &outside, &bare].into_iter().flatten().map(|v| self.views[*v].conn).collect();
            anew.extend(out.extract_if(.., |v| still.contains(&self.views[*v].conn)).map(|v| (v, None)));
        }
        if let Some(r) = a.row {
            let mut m = r.rest;
            for k in ["there", "place", "thing"] {
                m.remove(k);
            }
            let mut message = Map::new();
            message.insert("in".into(), json!(place_key));
            message.insert("thing".into(), json!(key));
            let refers = r.item.as_ref().and_then(|i| i.value.get("refers")).cloned();
            message.extend(m);
            let mut new = json!({"new": place_key, "thing": key, "pos": message["pos"], "actor": message["actor"], "quiet": message["quiet"]});
            if let (true, Some(refers)) = (r.shares, refers) {
                new["refers"] = refers;
            }
            if !a.people.is_empty() {
                message.insert("people".into(), Value::Array(a.people));
            }
            if !bare.is_empty() {
                self.each_once(bare.iter().copied(), &Value::Object(message.clone()).to_string().into());
            }
            if let Some(i) = &r.item {
                if !outside.is_empty() {
                    let mut item = i.value.clone();
                    item.remove("parts");
                    item.remove("has");
                    message.insert("item".into(), Value::Object(item));
                    self.each_once(outside.iter().copied(), &Value::Object(message.clone()).to_string().into());
                }
                message.insert("item".into(), Value::Object(i.value.clone()));
            }
            // Whoever gets the thing itself needn't hear that there is one.
            let whole: Utf8Bytes = Value::Object(message).to_string().into();
            self.each_once(full.iter().copied(), &whole);
            let stamp = self.stamp;
            for v in &counts {
                if let Some(c) = self.views[*v].counted.get_mut(&place) {
                    (c.last, c.more) = (r.pos, true);
                }
            }
            counts.retain(|v| self.conns[self.views[*v].conn].stamp != stamp);
            self.each_once(counts, &new.to_string().into());
            for f in r.item.as_ref().into_iter().flat_map(|i| &i.fuller) {
                let Some(who) = fuller.get(&(f.thing, f.within)) else { continue };
                let mut rest = f.rest.clone();
                rest.insert("thing".into(), json!(f.key));
                // What's in it isn't for those who only get what it's in.
                let (all, some): (Vec<_>, Vec<_>) = full
                    .iter()
                    .chain(outside.iter().filter(|_| f.thing == thing && !f.within))
                    .filter_map(|v| Some((*v, *who.get(&self.person_of(*v))?)))
                    .partition(|v| v.1);
                for (v, _) in all.iter().filter(|_| f.within) {
                    for t in &f.those {
                        if self.views[*v].things.insert(*t) {
                            self.things.entry(*t).or_default().add(*v);
                        }
                    }
                }
                self.each_once(all.into_iter().map(|v| v.0), &Value::Object(rest).to_string().into());
                // Some of it, and not all, is an answer of their own.
                for (v, _) in some {
                    self.again(v, None);
                }
            }

            let parts: Vec<i64> = r.item.as_ref().map(|i| i.parts.iter().map(|p| p.0).collect()).unwrap_or_default();
            let everyones = a.who.is_none();
            // Whether it has it by its place's newest, which all who have the place open share.
            let shares = |v: &View| v.tail && v.floor < i64::MAX;
            if everyones && full.iter().any(|v| shares(&self.views[*v])) {
                self.keep(place, thing, r.pos, (author, owner), &parts);
            }
            let within = full.len();
            for (n, v) in full.into_iter().chain(outside).chain(bare).enumerate() {
                let everyones = everyones && !self.refused(self.views[v].conn, [owner, author]);
                if everyones && shares(&self.views[v]) {
                    continue;
                }
                self.views[v].ruled |= !everyones;
                for t in std::iter::once(thing).chain(parts.iter().copied().filter(|_| n < within)) {
                    if self.views[v].things.insert(t) {
                        self.things.entry(t).or_default().add(v);
                    }
                }
                for t in a.above.iter().filter(|_| !everyones) {
                    if !self.views[v].above.contains(t) {
                        self.views[v].above.push(*t);
                        self.above.entry(*t).or_default().add(v);
                    }
                }
                if let Some(a) = author.filter(|a| !self.views[v].names.contains(a)) {
                    self.views[v].names.push(a);
                    self.names.entry(a).or_default().add(v);
                }
            }
            // No longer for everyone who sees the place.
            if !everyones {
                self.each_its_own(place, thing, &a.above);
            }
        } else {
            self.each_its_own(place, thing, &[]);
        }
        if !out.is_empty() {
            self.each_once(out.iter().copied(), &json!({"out": place_key, "thing": key}).to_string().into());
            for v in out {
                if self.views[v].things.swap_remove(&thing) {
                    remove(&mut self.things, thing, v);
                }
            }
        }
        // It may come to be there for them by what becomes of it elsewhere.
        for v in kept_from {
            for t in &a.above {
                if !self.views[v].above.contains(t) {
                    self.views[v].above.push(*t);
                    self.above.entry(*t).or_default().add(v);
                }
            }
        }
        for (v, place) in anew {
            self.again(v, place);
        }
    }

    /// Something is no longer among what's kept once for all who have the place open. Those who had it by that have it
    /// each for themselves: this may be told to only some of them, for whom it was read after something that the others
    /// are yet to hear of.
    fn each_its_own(&mut self, place: i64, thing: i64, above: &[i64]) {
        let Some(p) = self.places.get_mut(&place) else { return };
        let Some(pos) = p.rows.get(&thing).map(|r| r.pos) else { return };
        let had: Vec<usize> = p.viewers.iter().filter(|(_, v)| !v.counts && v.floor <= pos).map(|v| *v.0).collect();
        let_go(p, &mut self.tail_of, &mut self.authors, place, thing);
        for v in had {
            let view = &mut self.views[v];
            view.ruled = true;
            if view.things.insert(thing) {
                self.things.entry(thing).or_default().add(v);
            }
            for t in above {
                if !view.above.contains(t) {
                    view.above.push(*t);
                    self.above.entry(*t).or_default().add(v);
                }
            }
        }
    }

    /// A thing that's there already is different from what it was.
    fn changed(&mut self, thing: i64, aspects: &Aspects, to: &To, item: &Item, people: &[Value]) {
        let mut holders = self.holders(thing);
        holders.retain(|v| to.has(*v));
        if holders.is_empty() {
            return;
        }
        // Where it points at something that not all of them may see, each gets an answer of their own.
        let points = |k: &str| !item.apart.is_empty() && !matches!(k, "said" | "named");
        if aspects.refers && points("refers") || aspects.kinds.iter().any(|k| points(k)) {
            holders.iter().for_each(|v| self.again(*v, None));
        }
        // So may what it has be.
        let apart = aspects.has && (item.ruled || item.fuller.iter().any(|f| f.within));
        if apart {
            holders.iter().for_each(|v| self.again(*v, None));
        }
        let mut m = Map::new();
        m.insert("thing".into(), json!(item.key));
        let get = |k: &str| item.value.get(k).cloned();
        if aspects.counts {
            m.insert("counts".into(), get("counts").unwrap_or_else(|| json!({})));
        }
        if aspects.refers && !points("refers") {
            m.insert("refers".into(), get("refers").unwrap_or_else(|| json!([])));
        }
        if aspects.has && !apart {
            m.insert("has".into(), get("has").unwrap_or_else(|| json!([])));
        }
        if aspects.sealed {
            m.insert("sealed".into(), get("sealed").unwrap_or_else(|| json!({})));
        }
        if aspects.author {
            m.insert("author".into(), item.value["author"].clone());
            m.insert("made_at".into(), item.value["made_at"].clone());
            m.insert("copied".into(), get("copied").unwrap_or_else(|| json!({})));
            m.insert("removed".into(), get("removed").unwrap_or(Value::Null));
            if !people.is_empty() {
                m.insert("people".into(), Value::Array(people.to_vec()));
            }
        }
        // In something with rules of its own, who may see what's in it is each one's own question.
        if aspects.parts && item.ruled && !item.holds {
            holders.iter().for_each(|v| self.again(*v, None));
        } else if aspects.parts && !item.holds {
            m.insert("parts".into(), get("parts").unwrap_or_else(|| json!([])));
            for (part, _) in &item.parts {
                for v in &holders {
                    if self.views[*v].things.insert(*part) {
                        self.things.entry(*part).or_default().add(*v);
                    }
                }
            }
            if !people.is_empty() {
                m.insert("people".into(), Value::Array(people.to_vec()));
            }
        }
        if aspects.kinds.iter().any(|k| !points(k)) {
            let is: Map<String, Value> =
                aspects.kinds.iter().filter(|k| !points(k)).map(|k| (k.to_string(), item.value["is"].get(&**k).cloned().unwrap_or(Value::Null))).collect();
            m.insert("is".into(), Value::Object(is));
        }

        if m.len() > 1 {
            self.each_once(holders, &Value::Object(m).to_string().into());
        }
    }
}
