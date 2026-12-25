//! Who is where, who is around, and what passes between them and is gone: typing, cursors, anything a part of the
//! app wants to say that nobody will ask for later. Nothing that passes touches the database.
//!
//! One task owns it. Whether somebody may tell that a person is there is asked once and remembered until a rule
//! about it changes, since a cursor can't wait for a question.

use crate::World;
use crate::bus::{Bus, Heard};
use crate::hub;
use crate::wal::{Op, Row};
use axum::extract::ws::Utf8Bytes;
use rustc_hash::{FxHashMap, FxHashSet};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use serde_json::{Value, json};
use std::collections::BinaryHeap;
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::mpsc;
use uuid::Uuid;

type Person = (i64, Uuid);

pub enum Cmd {
    Online {
        conn: usize,
        id: Uuid,
        who: Person,
    },
    Offline {
        conn: usize,
    },
    Doing {
        conn: usize,
        doing: String,
    },
    /// A view of who is in a place or which of some people are around, which the hub has found they may have.
    Open {
        conn: usize,
        n: i64,
        who: Option<Person>,
        out: mpsc::Sender<Utf8Bytes>,
        place: Option<i64>,
        be: bool,
        tell: bool,
        people: Vec<i64>,
    },
    /// It's being looked at whether they still may.
    Pause {
        conn: usize,
        n: i64,
    },
    Close {
        conn: usize,
        n: i64,
    },
    Say {
        conn: usize,
        place: i64,
        what: String,
        value: Box<RawValue>,
    },
    /// Whether someone may tell that these are here may have changed; or that anyone is.
    Rights(Option<Vec<i64>>),
    /// A server is gone, and those who were on it.
    Died(String),
    /// What's written down about who is here was lost.
    Rewrite,
    Found {
        spots: Vec<(Spot, Vec<i64>, Vec<There>)>,
    },
    Verdicts {
        got: Option<Verdicts>,
    },
}

/// Somewhere to be: a place, or simply around, which is about one person.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Spot {
    Place(i64),
    Person(i64),
}
impl Spot {
    fn subject(&self) -> String {
        match self {
            Spot::Place(p) => format!("place.{p}"),
            Spot::Person(p) => format!("person.{p}"),
        }
    }
}

/// One connection's being somewhere.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct There {
    pub conn: Uuid,
    pub server: Arc<str>,
    pub who: Person,
    pub doing: Arc<str>,
    /// Microseconds since 1970.
    pub since: i64,
}

#[derive(Serialize, Deserialize)]
enum Message {
    Came(Spot, There),
    Went(Spot, Uuid, i64),
    Said(i64, Vec<Said>),
    Died(Arc<str>),
    /// Somebody came into a place or left it, which can be what a rule about them goes by. For wherever else they're connected.
    Stood(i64, i64, bool),
}

#[derive(Clone, Serialize, Deserialize)]
struct Said {
    who: Person,
    conn: Uuid,
    what: String,
    value: Box<RawValue>,
}

struct Conn {
    id: Uuid,
    who: Person,
    doing: Arc<str>,
    since: i64,
    /// Places it is in, and by how many views.
    at: FxHashMap<i64, At>,
    views: FxHashMap<i64, View>,
}

#[derive(Clone, Copy)]
struct At {
    views: usize,
    since: i64,
    paused: bool,
}

struct Watcher {
    person: i64,
    out: mpsc::Sender<Utf8Bytes>,
    views: usize,
    /// Wants to know who comes and goes, and not only what's said.
    tell: bool,
    /// Has been given who is there.
    told: bool,
}

#[derive(Default)]
struct Room {
    watchers: FxHashMap<usize, Watcher>,
    /// Who is there from other servers. This one's own are in `here`.
    others: FxHashMap<Uuid, There>,
    /// It and what it's in, the nearest first: someone's name in a community is theirs in its channels.
    up: Vec<i64>,
    ready: bool,
    /// Who left while it was still being found out who's there.
    went: FxHashSet<Uuid>,
    said: Vec<Said>,
    told: Option<Instant>,
    due: bool,
    /// When it was last told who came and went.
    announced: Option<Instant>,
}

/// What a person is called and looks like: everywhere, and where they're known otherwise.
#[derive(Default)]
pub struct Names {
    general: (Option<String>, Option<Uuid>),
    places: FxHashMap<i64, (Option<String>, Option<Uuid>)>,
}

enum Notice {
    Everyone(bool),
    Each(FxHashMap<i64, bool>),
}

struct View {
    spots: Vec<Spot>,
    be: bool,
}

pub struct Now {
    world: Arc<World>,
    cmds: mpsc::UnboundedReceiver<Cmd>,
    heard: mpsc::UnboundedReceiver<Heard>,
    write: mpsc::UnboundedSender<Write>,
    hub: mpsc::Sender<hub::Cmd>,
    conns: FxHashMap<usize, Conn>,
    /// The views of those who aren't signed in, who are nowhere.
    nobodies: FxHashMap<usize, FxHashMap<i64, View>>,
    /// Somewhere that somebody has just opened.
    opening: FxHashSet<Spot>,
    rooms: FxHashMap<Spot, Room>,
    /// Which of this server's connections are where.
    here: FxHashMap<Spot, FxHashMap<Uuid, There>>,
    notice: FxHashMap<i64, Notice>,
    names: FxHashMap<i64, Names>,
    /// Those whom not everyone may tell are here.
    particular: FxHashSet<i64>,
    /// Who asks about whom that isn't known yet.
    unsure: FxHashSet<(i64, i64)>,
    /// Who is connected here, and how often.
    connected: FxHashMap<i64, usize>,
    wake: Option<Instant>,
    /// What was so before a rule changed, for telling those it changed something for.
    before: FxHashMap<i64, Notice>,
    asking: bool,
    /// Asked about while a rule changed, so to be asked again.
    stale: FxHashSet<i64>,
    /// Whom something is to be told of, with their key: once they're gone, nothing else here may know it.
    changed: FxHashMap<(Spot, i64), Uuid>,
    due: BinaryHeap<std::cmp::Reverse<(Instant, i64)>>,
}

/// What's written down so that queries and rules can ask who is here, in tables that never reach the log.
enum Write {
    /// And whether they weren't there before.
    Came(Spot, There, bool),
    Went(Spot, Uuid, i64),
}

pub fn micros() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_micros() as i64)
}

impl Now {
    pub fn new(world: Arc<World>, cmds: mpsc::UnboundedReceiver<Cmd>, heard: mpsc::UnboundedReceiver<Heard>, hub: mpsc::Sender<hub::Cmd>) -> Self {
        let (write, writes) = mpsc::unbounded_channel();
        tokio::spawn(writer(world.clone(), writes, hub.clone()));
        Now {
            world,
            cmds,
            heard,
            write,
            hub,
            conns: Default::default(),
            nobodies: Default::default(),
            opening: Default::default(),
            rooms: Default::default(),
            here: Default::default(),
            notice: Default::default(),
            names: Default::default(),
            particular: Default::default(),
            unsure: Default::default(),
            connected: Default::default(),
            wake: None,
            before: Default::default(),
            asking: false,
            stale: Default::default(),
            changed: Default::default(),
            due: Default::default(),
        }
    }

    pub async fn run(mut self) {
        loop {
            let next = self.due.peek().map(|d| d.0.0).into_iter().chain(self.wake).min();
            tokio::select! {
                c = self.cmds.recv() => match c {
                    Some(c) => self.command(c),
                    None => return,
                },
                Some(h) = self.heard.recv() => self.hear(h),
                _ = tokio::time::sleep_until(next.unwrap_or_else(Instant::now).into()), if next.is_some() => {}
            }
            for _ in 0..1024 {
                let Ok(c) = self.cmds.try_recv() else { break };
                self.command(c);
            }
            for _ in 0..1024 {
                let Ok(h) = self.heard.try_recv() else { break };
                self.hear(h);
            }
            let now = Instant::now();
            while self.due.peek().is_some_and(|d| d.0.0 <= now) {
                let (_, place) = self.due.pop().unwrap().0;
                if let Some(r) = self.rooms.get_mut(&Spot::Place(place)) {
                    r.due = false;
                    self.pass_on(place);
                }
            }
            self.tell();
        }
    }

    fn command(&mut self, c: Cmd) {
        match c {
            Cmd::Online { conn, id, who } => {
                self.conns.insert(conn, Conn { id, who, doing: "here".into(), since: micros(), at: Default::default(), views: Default::default() });
                self.come(conn, Spot::Person(who.0), true);
                let n = self.connected.entry(who.0).or_default();
                *n += 1;
                if *n == 1 && !self.world.bus.alone() {
                    let bus = self.world.bus.clone();
                    tokio::spawn(async move { bus.hear(&format!("stood.{}", who.0)).await });
                }
            }
            Cmd::Offline { conn } => {
                let views: Vec<i64> = self.views(conn).map(|v| v.keys().copied().collect()).unwrap_or_default();
                views.into_iter().for_each(|n| self.close(conn, n));
                self.nobodies.remove(&conn);
                if let Some(who) = self.conns.get(&conn).map(|c| c.who.0) {
                    self.go(conn, Spot::Person(who));
                    self.conns.remove(&conn);
                    if let Some(n) = self.connected.get_mut(&who) {
                        *n -= 1;
                        if *n == 0 {
                            self.connected.remove(&who);
                            self.world.bus.stop(&format!("stood.{who}"));
                        }
                    }
                }
            }
            Cmd::Doing { conn, doing } => {
                let Some(c) = self.conns.get_mut(&conn) else { return };
                c.doing = doing.into();
                let spots: Vec<Spot> = c.at.keys().map(|p| Spot::Place(*p)).chain([Spot::Person(c.who.0)]).collect();
                spots.into_iter().for_each(|s| self.come(conn, s, false));
            }
            Cmd::Open { conn, n, who, out, place, be, tell, people } => {
                let spots: Vec<Spot> = place.map(Spot::Place).into_iter().chain(people.into_iter().map(Spot::Person)).collect();
                let person = who.map_or(0, |w| w.0);
                let old = self.views(conn).and_then(|v| v.remove(&n));
                for s in &spots {
                    self.watch(*s, conn, person, out.clone(), tell);
                }
                if let Some(old) = &old {
                    old.spots.iter().for_each(|s| self.unwatch(*s, conn));
                }
                let be = be && self.conns.contains_key(&conn);
                if let (Some(p), true) = (place, be) {
                    let c = self.conns.get_mut(&conn).unwrap();
                    let new = !c.at.contains_key(&p);
                    let at = c.at.entry(p).or_insert(At { views: 0, since: micros(), paused: false });
                    (at.views, at.paused) = (at.views + 1, false);
                    if new {
                        self.come(conn, Spot::Place(p), true);
                    }
                }
                let view = View { spots, be };
                match self.conns.get_mut(&conn) {
                    Some(c) => c.views.insert(n, view),
                    None => self.nobodies.entry(conn).or_default().insert(n, view),
                };
                if let Some(old) = old.filter(|o| o.be) {
                    self.no_longer(conn, &old.spots);
                }
            }
            Cmd::Pause { conn, n } => {
                // Whom they may tell is here is found out afresh as well.
                let person = self.conns.get(&conn).map_or(0, |c| c.who.0);
                for z in &self.particular {
                    if let Some(Notice::Each(m)) = self.notice.get_mut(z) {
                        m.remove(&person);
                    }
                }
                for s in self.views(conn).and_then(|v| v.get(&n)).map(|v| v.spots.clone()).unwrap_or_default() {
                    if let Some(w) = self.rooms.get_mut(&s).and_then(|r| r.watchers.get_mut(&conn)) {
                        w.told = false;
                    }
                    if let (Spot::Place(p), Some(c)) = (s, self.conns.get_mut(&conn)) {
                        c.at.entry(p).and_modify(|a| a.paused = true);
                    }
                }
            }
            Cmd::Close { conn, n } => self.close(conn, n),
            Cmd::Say { conn, place, what, value } => {
                let Some(c) = self.conns.get(&conn).filter(|c| c.at.get(&place).is_some_and(|a| !a.paused)) else { return };
                let said = Said { who: c.who, conn: c.id, what, value };
                self.say(place, vec![said]);
            }
            Cmd::Rights(who) => {
                let who = who.unwrap_or_else(|| self.notice.keys().copied().collect());
                for z in who {
                    if self.asking {
                        self.stale.insert(z);
                    }
                    let Some(old) = self.notice.remove(&z) else { continue };
                    self.particular.remove(&z);
                    self.before.entry(z).or_insert(old);
                    let spots: Vec<(Spot, Uuid)> = self.rooms.keys().filter_map(|s| Some((*s, self.everyone(*s).find(|t| t.who.0 == z)?.who.1))).collect();
                    self.changed.extend(spots.into_iter().map(|(s, key)| ((s, z), key)));
                }
            }
            Cmd::Died(server) => self.died(&server),
            Cmd::Rewrite => {
                let all: Vec<(Spot, There)> = self.here.iter().flat_map(|(s, h)| h.values().map(|t| (*s, t.clone()))).collect();
                let (people, places): (Vec<_>, Vec<_>) = all.into_iter().partition(|t| matches!(t.0, Spot::Person(_)));
                people.into_iter().chain(places).for_each(|(s, t)| drop(self.write.send(Write::Came(s, t, true))));
            }
            Cmd::Found { spots } => {
                for (spot, up, found) in spots {
                    let Some(r) = self.rooms.get_mut(&spot) else { continue };
                    r.up = up;
                    let went = std::mem::take(&mut r.went);
                    let before: Vec<(i64, Uuid)> = r.others.values().map(|t| t.who).collect();
                    // What was heard is newer than what was read.
                    let mut now: FxHashMap<Uuid, There> = found.into_iter().filter(|t| !went.contains(&t.conn)).map(|t| (t.conn, t)).collect();
                    if !r.ready {
                        now.extend(std::mem::take(&mut r.others));
                    }
                    let after: Vec<(i64, Uuid)> = now.values().map(|t| t.who).collect();
                    r.others = now;
                    r.ready = true;
                    self.changed.extend(before.into_iter().chain(after).map(|(z, key)| ((spot, z), key)));
                }
            }
            Cmd::Verdicts { got } => {
                self.asking = false;
                let stale = std::mem::take(&mut self.stale);
                let Some((simple, each)) = got else { return };
                for (z, all, names) in simple.into_iter().filter(|s| !stale.contains(&s.0)) {
                    if all.is_none() {
                        self.particular.insert(z);
                    }
                    self.notice.insert(z, all.map_or_else(|| Notice::Each(Default::default()), Notice::Everyone));
                    self.names.insert(z, names);
                }
                for (z, v, may) in each.into_iter().filter(|s| !stale.contains(&s.0)) {
                    if let Some(Notice::Each(m)) = self.notice.get_mut(&z) {
                        m.insert(v, may);
                    }
                }
                self.forget();
            }
        }
    }

    /// Drops what's known of people who aren't around any more, once that's most of it.
    fn forget(&mut self) {
        if self.notice.len() < 1024 + 4 * self.here.len() {
            return;
        }
        let around: FxHashSet<i64> =
            self.here.values().flat_map(|h| h.values()).chain(self.rooms.values().flat_map(|r| r.others.values())).map(|t| t.who.0).collect();
        self.notice.retain(|z, _| around.contains(z));
        self.names.retain(|z, _| around.contains(z));
        self.particular.retain(|z| around.contains(z));
    }

    fn hear(&mut self, h: Heard) {
        let m = match h {
            Heard::Back => return self.find(self.rooms.keys().copied().collect()),
            Heard::Said(m) => m,
        };
        match serde_json::from_slice(&m) {
            Ok(Message::Came(spot, t)) => {
                if *t.server == *self.world.server {
                    return;
                }
                let who = t.who;
                if let Some(r) = self.rooms.get_mut(&spot) {
                    r.went.remove(&t.conn);
                    r.others.insert(t.conn, t);
                    self.changed.insert((spot, who.0), who.1);
                }
            }
            Ok(Message::Went(spot, conn, who)) => {
                if let Some(r) = self.rooms.get_mut(&spot) {
                    if !r.ready {
                        r.went.insert(conn);
                    }
                    if let Some(t) = r.others.remove(&conn) {
                        self.changed.insert((spot, who), t.who.1);
                    }
                }
            }
            Ok(Message::Said(place, said)) => {
                if said.first().is_some_and(|s| !self.here.get(&Spot::Place(place)).is_some_and(|h| h.contains_key(&s.conn))) {
                    self.hold(place, said);
                }
            }
            Ok(Message::Died(server)) => self.died(&server),
            Ok(Message::Stood(place, who, there)) => stood(&self.world, &self.hub, place, who, there),
            Err(e) => tracing::warn!("another server said something this one doesn't know: {e}"),
        }
    }

    fn died(&mut self, server: &str) {
        for (spot, r) in &mut self.rooms {
            let gone: Vec<(i64, Uuid)> = r.others.values().filter(|t| *t.server == *server).map(|t| t.who).collect();
            r.others.retain(|_, t| *t.server != *server);
            self.changed.extend(gone.into_iter().map(|(z, key)| ((*spot, z), key)));
        }
    }

    fn come(&mut self, conn: usize, spot: Spot, new: bool) {
        let c = &self.conns[&conn];
        let since = if let Spot::Place(p) = spot { c.at.get(&p).map_or(c.since, |a| a.since) } else { c.since };
        let t = There { conn: c.id, server: self.world.server.clone(), who: c.who, doing: c.doing.clone(), since };
        self.here.entry(spot).or_default().insert(c.id, t.clone());
        self.changed.insert((spot, t.who.0), t.who.1);
        let _ = self.write.send(Write::Came(spot, t, new));
    }
    fn go(&mut self, conn: usize, spot: Spot) {
        let c = &self.conns[&conn];
        if let Some(h) = self.here.get_mut(&spot) {
            h.remove(&c.id);
            if h.is_empty() {
                self.here.remove(&spot);
            }
        }
        self.changed.insert((spot, c.who.0), c.who.1);
        let _ = self.write.send(Write::Went(spot, c.id, c.who.0));
    }
    fn no_longer(&mut self, conn: usize, spots: &[Spot]) {
        for s in spots {
            let Spot::Place(p) = s else { continue };
            let Some(at) = self.conns.get_mut(&conn).and_then(|c| c.at.get_mut(p)) else { continue };
            at.views -= 1;
            if at.views == 0 {
                self.go(conn, *s);
                self.conns.get_mut(&conn).unwrap().at.remove(p);
            }
        }
    }

    fn views(&mut self, conn: usize) -> Option<&mut FxHashMap<i64, View>> {
        match self.conns.get_mut(&conn) {
            Some(c) => Some(&mut c.views),
            None => self.nobodies.get_mut(&conn),
        }
    }

    fn watch(&mut self, spot: Spot, conn: usize, person: i64, out: mpsc::Sender<Utf8Bytes>, tell: bool) {
        let alone = self.world.bus.alone();
        let new = !self.rooms.contains_key(&spot);
        // A place is asked about in any case, for what it's in.
        let known = alone && matches!(spot, Spot::Person(_));
        let r = self.rooms.entry(spot).or_insert_with(|| Room { ready: known, ..Default::default() });
        let w = r.watchers.entry(conn).or_insert(Watcher { person, out, views: 0, tell, told: false });
        w.views += 1;
        w.tell |= tell;
        w.told = false;
        self.opening.insert(spot);
        if new && !known {
            self.find(vec![spot]);
        }
    }
    fn unwatch(&mut self, spot: Spot, conn: usize) {
        let Some(r) = self.rooms.get_mut(&spot) else { return };
        if let Some(w) = r.watchers.get_mut(&conn) {
            w.views -= 1;
            if w.views == 0 {
                r.watchers.remove(&conn);
            }
        }
        if r.watchers.is_empty() {
            self.rooms.remove(&spot);
            self.world.bus.stop(&spot.subject());
        }
    }
    fn close(&mut self, conn: usize, n: i64) {
        let Some(v) = self.views(conn).and_then(|v| v.remove(&n)) else { return };
        if self.nobodies.get(&conn).is_some_and(|v| v.is_empty()) {
            self.nobodies.remove(&conn);
        }
        v.spots.iter().for_each(|s| self.unwatch(*s, conn));
        if v.be {
            self.no_longer(conn, &v.spots);
        }
    }

    /// Finds out who is there from other servers, once it hears of whoever comes later.
    fn find(&self, spots: Vec<Spot>) {
        let world = self.world.clone();
        tokio::spawn(async move {
            for s in &spots {
                world.bus.hear(&s.subject()).await;
            }
            loop {
                match find(&world, &spots).await {
                    Ok(spots) => return drop(world.now.send(Cmd::Found { spots })),
                    Err(e) => tracing::warn!("finding who is here: {e}"),
                }
                tokio::time::sleep(std::time::Duration::from_secs(1)).await;
            }
        });
    }

    /// How somebody is there, over all their screens: here if they are on any of them, since the first.
    fn there(&self, spot: Spot, person: i64) -> Option<Value> {
        let mut all = self.everyone(spot).filter(|t| t.who.0 == person);
        let mut one = One::new(all.next()?);
        all.for_each(|t| one.add(t));
        Some(self.json(spot, &one))
    }
    fn all(&self, spot: Spot) -> FxHashMap<i64, Value> {
        let mut all: FxHashMap<i64, One> = FxHashMap::default();
        for t in self.everyone(spot) {
            all.entry(t.who.0).and_modify(|o| o.add(t)).or_insert_with(|| One::new(t));
        }
        all.into_iter().map(|(z, o)| (z, self.json(spot, &o))).collect()
    }
    fn json(&self, spot: Spot, one: &One) -> Value {
        let names = self.names.get(&one.last.who.0);
        let up = self.rooms.get(&spot).map(|r| &*r.up).unwrap_or_default();
        let here = names.and_then(|n| up.iter().find_map(|p| n.places.get(p)));
        let name = here.and_then(|h| h.0.as_ref()).or(names.and_then(|n| n.general.0.as_ref()));
        let picture = here.and_then(|h| h.1).or(names.and_then(|n| n.general.1));
        json!({"person": one.last.who.1, "name": name, "picture": picture, "doing": one.last.doing, "since": one.since})
    }
    fn everyone(&self, spot: Spot) -> impl Iterator<Item = &There> {
        let others = self.rooms.get(&spot).into_iter().flat_map(|r| r.others.values());
        self.here.get(&spot).into_iter().flat_map(|h| h.values()).chain(others)
    }

    /// Tells those who may know what changed. What can't be told yet for want of knowing who may is kept until then.
    fn tell(&mut self) {
        let (mut simple, mut each) = (FxHashSet::default(), std::mem::take(&mut self.unsure));
        let (now, pace) = (Instant::now(), self.world.config.counts_every);
        self.wake = None;
        let mut sends: Vec<(mpsc::Sender<Utf8Bytes>, Utf8Bytes)> = vec![];
        // Those who have just opened it get everyone who is there.
        let mut opening = std::mem::take(&mut self.opening);
        opening.retain(|spot| {
            let Some(r) = self.rooms.get(spot) else { return false };
            if !r.ready {
                return true;
            }
            let shown = if r.watchers.values().any(|w| !w.told && w.tell) { self.all(*spot) } else { Default::default() };
            let mut done = vec![];
            for (conn, w) in r.watchers.iter().filter(|w| !w.1.told) {
                let mut list = vec![];
                let mut known = true;
                for (z, v) in shown.iter().filter(|_| w.tell) {
                    match may(&self.notice, *z, w.person).filter(|_| self.names.contains_key(z)) {
                        Some(true) => list.push(v),
                        Some(false) => {}
                        None => {
                            known = false;
                            if self.notice.contains_key(z) {
                                each.insert((*z, w.person))
                            } else {
                                simple.insert(*z)
                            };
                        }
                    }
                }
                if !known {
                    continue;
                }
                done.push(*conn);
                if w.tell {
                    let m = match spot {
                        Spot::Place(p) => json!({"here": self.world.keys.cached(*p), "whole": true, "join": list}),
                        Spot::Person(p) if list.is_empty() => json!({"away": [self.world.keys.cached(*p)]}),
                        Spot::Person(_) => json!({"around": list}),
                    };
                    sends.push((w.out.clone(), m.to_string().into()));
                }
            }
            let r = self.rooms.get_mut(spot).unwrap();
            done.iter().for_each(|c| r.watchers.get_mut(c).unwrap().told = true);
            r.watchers.values().any(|w| !w.told)
        });
        self.opening = opening;

        let mut by_spot: FxHashMap<Spot, Vec<(i64, Uuid)>> = FxHashMap::default();
        self.changed.retain(|(spot, z), key| {
            let Some(r) = self.rooms.get(spot) else { return false };
            let mut known = r.ready;
            // Many coming at once are told of together.
            if let Some(next) = r.announced.map(|a| a + pace).filter(|n| *n > now) {
                self.wake = Some(self.wake.map_or(next, |w| w.min(next)));
                known = false;
            }
            match self.notice.get(z) {
                Some(Notice::Everyone(_)) => {}
                Some(Notice::Each(m)) => {
                    for w in r.watchers.values().filter(|w| w.tell && !m.contains_key(&w.person)) {
                        each.insert((*z, w.person));
                        known = false;
                    }
                }
                None => {
                    simple.insert(*z);
                    known = false;
                }
            }
            if known {
                by_spot.entry(*spot).or_default().push((*z, *key));
            }
            !known
        });
        for (spot, people) in by_spot {
            self.rooms.get_mut(&spot).unwrap().announced = Some(now);
            let r = &self.rooms[&spot];
            let mut all = if people.len() > 8 { self.all(spot) } else { Default::default() };
            let few = people.len() <= 8;
            let (mut join, mut left, mut apart) = (vec![], vec![], vec![]);
            for (z, key) in people {
                let v = if few { self.there(spot, z) } else { all.remove(&z) };
                let same = matches!((&self.notice[&z], self.before.get(&z)), (Notice::Everyone(true), None | Some(Notice::Everyone(true))));
                match v {
                    _ if !same => apart.push((z, key, v)),
                    Some(v) => join.push(v),
                    None => left.push(key),
                }
            }
            let message = |join: &[Value], left: &[Uuid]| -> Vec<Utf8Bytes> {
                match spot {
                    Spot::Place(p) => {
                        let mut m = json!({"here": self.world.keys.cached(p)});
                        if !join.is_empty() {
                            m["join"] = json!(join);
                        }
                        if !left.is_empty() {
                            m["left"] = json!(left);
                        }
                        vec![m.to_string().into()]
                    }
                    Spot::Person(_) => {
                        let around = (!join.is_empty()).then(|| json!({"around": join}));
                        around.into_iter().chain((!left.is_empty()).then(|| json!({"away": left}))).map(|m| m.to_string().into()).collect()
                    }
                }
            };
            if !join.is_empty() || !left.is_empty() {
                for m in message(&join, &left) {
                    sends.extend(r.watchers.values().filter(|w| w.told && w.tell).map(|w| (w.out.clone(), m.clone())));
                }
            }
            for (z, key, v) in apart {
                for w in r.watchers.values().filter(|w| w.told && w.tell) {
                    let may_now = may(&self.notice, z, w.person) == Some(true);
                    let could = match self.before.get(&z) {
                        Some(_) => may(&self.before, z, w.person).unwrap_or(false),
                        None => may_now,
                    };
                    let ms = match &v {
                        Some(v) if may_now => message(std::slice::from_ref(v), &[]),
                        _ if could => message(&[], &[key]),
                        _ => vec![],
                    };
                    sends.extend(ms.into_iter().map(|m| (w.out.clone(), m)));
                }
            }
        }
        // Once everyone it matters to has been told, what was before is of no use.
        let waiting: FxHashSet<i64> = self.changed.keys().map(|c| c.1).collect();
        self.before.retain(|z, _| waiting.contains(z));
        for (out, m) in sends {
            // One that's too far behind is closed by the hub, and starts anew.
            let _ = out.try_send(m);
        }
        if !self.asking && !(simple.is_empty() && each.is_empty()) {
            self.asking = true;
            let world = self.world.clone();
            tokio::spawn(async move {
                let got = verdicts(&world, simple.into_iter().collect(), each.into_iter().collect()).await;
                if let Err(e) = &got {
                    tracing::warn!("asking who may tell who is here: {e}");
                    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                }
                let _ = world.now.send(Cmd::Verdicts { got: got.ok() });
            });
        }
    }

    /// Something said by somebody connected here.
    fn say(&mut self, place: i64, said: Vec<Said>) {
        if self.world.bus.alone() && !self.rooms.contains_key(&Spot::Place(place)) {
            return;
        }
        self.hold(place, said);
    }

    /// Passes it on at once, unless something was a moment ago: then with whatever else is said until it's time,
    /// so that many cursors in one place cost each person a few messages and not one for every move of each.
    fn hold(&mut self, place: i64, said: Vec<Said>) {
        let every = self.world.config.now_every;
        let Some(r) = self.rooms.get_mut(&Spot::Place(place)) else { return };
        for s in said {
            match r.said.iter_mut().find(|x| x.conn == s.conn && x.what == s.what) {
                Some(x) => *x = s,
                None => r.said.push(s),
            }
        }
        match r.told {
            Some(t) if t.elapsed() < every => {
                if !r.due {
                    r.due = true;
                    self.due.push(std::cmp::Reverse((t + every, place)));
                }
            }
            _ => self.pass_on(place),
        }
    }

    fn pass_on(&mut self, place: i64) {
        let Some(r) = self.rooms.get_mut(&Spot::Place(place)) else { return };
        let said = std::mem::take(&mut r.said);
        if said.is_empty() {
            return;
        }
        r.told = Some(Instant::now());
        let key = self.world.keys.cached(place);
        let message = |some: &[&Said]| -> Utf8Bytes {
            let says: Vec<_> = some.iter().map(|s| (s.who.1, s.conn, &s.what, &s.value)).collect();
            #[derive(Serialize)]
            struct M<'a, T> {
                now: Option<Uuid>,
                says: &'a T,
            }
            serde_json::to_string(&M { now: key, says: &says }).unwrap_or_default().into()
        };
        let all: Vec<&Said> = said.iter().filter(|s| matches!(self.notice.get(&s.who.0), Some(Notice::Everyone(true)))).collect();
        let some: Vec<&Said> = said.iter().filter(|s| matches!(self.notice.get(&s.who.0), Some(Notice::Each(_)))).collect();
        let whole = message(&all);
        let half = self.world.config.queue / 2;
        for (conn, w) in r.watchers.iter().filter(|w| w.1.told) {
            // The next one says where the cursor is by then.
            if w.out.capacity() < half {
                continue;
            }
            // One not known about yet is left out this once.
            let mut extra = vec![];
            for s in &some {
                match may(&self.notice, s.who.0, w.person) {
                    Some(true) => extra.push(*s),
                    Some(false) => {}
                    None => drop(self.unsure.insert((s.who.0, w.person))),
                }
            }
            if extra.is_empty() {
                // Nobody needs to hear only from themselves.
                let own = all.len() == 1 && self.conns.get(conn).is_some_and(|c| c.id == all[0].conn);
                if !all.is_empty() && !own {
                    let _ = w.out.try_send(whole.clone());
                }
            } else {
                let both: Vec<&Said> = all.iter().copied().chain(extra).collect();
                let _ = w.out.try_send(message(&both));
            }
        }
        if let Bus::Nats(_) = &self.world.bus {
            let mine: Vec<Said> = said.into_iter().filter(|s| self.here.get(&Spot::Place(place)).is_some_and(|h| h.contains_key(&s.conn))).collect();
            if !mine.is_empty() {
                let (bus, m) = (self.world.bus.clone(), serde_json::to_vec(&Message::Said(place, mine)).unwrap_or_default());
                tokio::spawn(async move { bus.say(&Spot::Place(place).subject(), m.into()).await });
            }
        }
    }
}

struct One<'a> {
    since: i64,
    last: &'a There,
}
impl<'a> One<'a> {
    fn new(t: &'a There) -> Self {
        One { since: t.since, last: t }
    }
    fn add(&mut self, t: &'a There) {
        self.since = self.since.min(t.since);
        if (&*t.doing == "here", t.since) > (&*self.last.doing == "here", self.last.since) {
            self.last = t;
        }
    }
}

fn may(notice: &FxHashMap<i64, Notice>, whom: i64, who: i64) -> Option<bool> {
    if whom == who {
        return Some(true);
    }
    match notice.get(&whom)? {
        Notice::Everyone(m) => Some(*m),
        Notice::Each(m) => m.get(&who).copied(),
    }
}

pub fn stood(world: &World, hub: &mpsc::Sender<hub::Cmd>, place: i64, person: i64, there: bool) {
    let op = if there { Op::New } else { Op::Gone };
    let Some(table) = world.catalog.load().table("here").cloned() else { return };
    let things = [("place", place), ("person", person)].iter().filter_map(|(c, v)| Some((table.column(c)?, *v))).collect();
    let row = Row { table, op, things, texts: Default::default(), until: None };
    let hub = hub.clone();
    tokio::spawn(async move { hub.send(hub::Cmd::Rows(vec![row])).await });
}

async fn find(world: &World, spots: &[Spot]) -> sqlx::Result<Vec<(Spot, Vec<i64>, Vec<There>)>> {
    let (mut places, mut people) = (vec![], vec![]);
    spots.iter().for_each(|s| match s {
        Spot::Place(p) => places.push(*p),
        Spot::Person(p) => people.push(*p),
    });
    // Without a way to hear from others, any there are would never leave.
    let rows: Vec<(bool, i64, Uuid, String, i64, Uuid, String, i64)> = sqlx::query_as(
        "select true, h.place, c.id, c.server, h.person, t.key, c.doing, (extract(epoch from h.since) * 1000000)::bigint
           from here h join connection c on c.id = h.connection join thing t on t.id = h.person where h.place = any ($1) and c.server <> $3 and not $4
         union all select false, c.person, c.id, c.server, c.person, t.key, c.doing, (extract(epoch from c.since) * 1000000)::bigint
           from connection c join thing t on t.id = c.person where c.person = any ($2) and c.server <> $3 and not $4",
    )
    .bind(&places)
    .bind(people)
    .bind(&*world.server)
    .bind(world.bus.alone())
    .fetch_all(&world.reads)
    .await?;
    let mut up: FxHashMap<i64, Vec<i64>> =
        sqlx::query_as("select p, above(p) from unnest($1::bigint[]) p").bind(places).fetch_all(&world.reads).await?.into_iter().collect();
    let mut found: FxHashMap<Spot, Vec<There>> = spots.iter().map(|s| (*s, vec![])).collect();
    for (place, on, conn, server, person, key, doing, since) in rows {
        world.keys.learn(person, key);
        let spot = if place { Spot::Place(on) } else { Spot::Person(on) };
        found.entry(spot).or_default().push(There { conn, server: server.into(), who: (person, key), doing: doing.into(), since });
    }
    let mut up = |s| if let Spot::Place(p) = s { up.remove(&p).unwrap_or_default() } else { vec![] };
    Ok(found.into_iter().map(|(s, t)| (s, up(s), t)).collect())
}

pub type Verdicts = (Vec<(i64, Option<bool>, Names)>, Vec<(i64, i64, bool)>);
/// Whether anyone may tell that these are here, where no rule makes a difference between people; and for the pairs, one by one.
async fn verdicts(world: &World, simple: Vec<i64>, each: Vec<(i64, i64)>) -> sqlx::Result<Verdicts> {
    let mut found = Verdicts::default();
    if !simple.is_empty() {
        let rows: Vec<(i64, Option<bool>, Option<Value>)> = sqlx::query_as(
            "select z, case when exists (select 1 from refuses f where f.person = z and f.act in (select i.act from implies i where i.also = 'notice')) or exists (
                 with recursive up(t) as (select z union select p.place from up join placed p on p.thing = up.t and p.shares)
                 select 1 from (select t from up union select 1::bigint) u join may m on m.thing = u.t join implies i on i.act = m.act and i.also = 'notice'
                 where not (m.stand = 'anyone' or m.stand = 'self' and m.who = z or m.stand = 'author' and (select h.author from thing h where h.id = z) is null))
               then null else can(null, 'notice', z) end, server.called(z, null)
             from unnest($1::bigint[]) z",
        )
        .bind(&simple)
        .fetch_all(&world.reads)
        .await?;
        let known: Vec<(i64, i64, Option<Value>)> =
            sqlx::query_as("select person, place, server.called(person, place) from known_as where person = any ($1) and place <> 1")
                .bind(&simple)
                .fetch_all(&world.reads)
                .await?;
        let picture = |v: &Option<Value>| v.as_ref().and_then(|v| v["picture"].as_i64());
        let keys = world.keys.keys(rows.iter().filter_map(|r| picture(&r.2)).chain(known.iter().filter_map(|k| picture(&k.2)))).await?;
        let called = |v: &Option<Value>| (v.as_ref().and_then(|v| v["name"].as_str()).map(str::to_owned), picture(v).and_then(|p| keys.get(&p).copied()));
        let mut names: FxHashMap<i64, Names> = rows.iter().map(|r| (r.0, Names { general: called(&r.2), places: Default::default() })).collect();
        for (person, place, v) in known {
            names.entry(person).or_default().places.insert(place, called(&v));
        }
        found.0 = rows.into_iter().map(|r| (r.0, r.1, names.remove(&r.0).unwrap_or_default())).collect();
    }
    if !each.is_empty() {
        let (whom, who): (Vec<i64>, Vec<i64>) = each.into_iter().unzip();
        found.1 = sqlx::query_as("select z, v, can(nullif(v, 0), 'notice', z) from unnest($1::bigint[], $2::bigint[]) x(z, v)")
            .bind(whom)
            .bind(who)
            .fetch_all(&world.reads)
            .await?;
    }
    Ok(found)
}

async fn writer(world: Arc<World>, mut writes: mpsc::UnboundedReceiver<Write>, hub: mpsc::Sender<hub::Cmd>) {
    let mut some = vec![];
    while writes.recv_many(&mut some, 1000).await > 0 {
        // Runs of the same sort go together, in the order they came.
        let mut rest = &some[..];
        while let Some(first) = rest.first() {
            let sort = |w: &Write| match w {
                Write::Came(Spot::Person(_), ..) => 0,
                Write::Came(Spot::Place(_), _, true) => 1,
                Write::Came(Spot::Place(_), _, false) => 4,
                Write::Went(Spot::Place(_), ..) => 2,
                Write::Went(Spot::Person(_), ..) => 3,
            };
            let n = rest.iter().take_while(|w| sort(w) == sort(first)).count();
            let (now, later) = rest.split_at(n);
            rest = later;
            // Once it's stopping, all it wrote is deleted at once.
            if sort(first) < 4
                && !world.stop.is_cancelled()
                && let Err(e) = write(&world, now).await
            {
                tracing::warn!("writing down who is here: {e}");
            }
        }
        for w in some.drain(..) {
            let (spot, m) = match w {
                Write::Came(s, t, new) => {
                    if let (Spot::Place(p), true) = (s, new) {
                        told(&world, &hub, p, t.who.0, true).await;
                    }
                    (s, Message::Came(s, t))
                }
                Write::Went(s, c, who) => {
                    if let Spot::Place(p) = s {
                        told(&world, &hub, p, who, false).await;
                    }
                    (s, Message::Went(s, c, who))
                }
            };
            if !world.bus.alone() {
                let m: bytes::Bytes = serde_json::to_vec(&m).unwrap_or_default().into();
                world.bus.say(&spot.subject(), m).await;
            }
        }
    }
}

/// Lets every server that has them connected know that somebody came or left.
pub async fn told(world: &World, hub: &mpsc::Sender<hub::Cmd>, place: i64, person: i64, there: bool) {
    stood(world, hub, place, person, there);
    if !world.bus.alone() {
        let m = serde_json::to_vec(&Message::Stood(place, person, there)).unwrap_or_default();
        world.bus.say(&format!("stood.{person}"), m.into()).await;
    }
}

/// Tells the other servers that one is gone.
pub async fn died(world: &World, server: &str) {
    let _ = world.now.send(Cmd::Died(server.into()));
    let m = serde_json::to_vec(&Message::Died(server.into())).unwrap_or_default();
    world.bus.say("died", m.into()).await;
}

async fn write(world: &World, some: &[Write]) -> sqlx::Result<()> {
    let (mut conns, mut on, mut people, mut doing, mut since) = (vec![], vec![], vec![], vec![], vec![]);
    for w in some {
        match w {
            Write::Came(Spot::Place(p) | Spot::Person(p), t, _) => {
                conns.push(t.conn);
                on.push(*p);
                people.push(t.who.0);
                doing.push(t.doing.to_string());
                since.push(t.since);
            }
            Write::Went(Spot::Place(p) | Spot::Person(p), c, _) => {
                conns.push(*c);
                on.push(*p);
            }
        }
    }
    let at = "to_timestamp(x.since / 1000000.0)";
    let q = match some.first() {
        Some(Write::Came(Spot::Person(_), ..)) => format!(
            "insert into connection (id, server, person, since, doing) select distinct on (x.id) x.id, $6, x.person, {at}, x.doing
             from unnest($1::uuid[], $2::bigint[], $3::bigint[], $4::text[], $5::bigint[]) x(id, o, person, doing, since) on conflict (id) do update set doing = excluded.doing"),
        Some(Write::Came(..)) => format!(
            "insert into here (connection, place, person, since) select distinct on (x.id, x.place) x.id, x.place, x.person, {at}
             from unnest($1::uuid[], $2::bigint[], $3::bigint[], $4::text[], $5::bigint[]) x(id, place, person, doing, since) where $6::text is not null and exists (select 1 from connection c where c.id = x.id) on conflict do nothing"),
        Some(Write::Went(Spot::Place(_), ..)) => {
            return sqlx::query("delete from here h using unnest($1::uuid[], $2::bigint[]) x(id, place) where h.connection = x.id and h.place = x.place").bind(conns).bind(on).execute(&world.reads).await.map(drop);
        }
        Some(Write::Went(..)) => return sqlx::query("delete from connection where id = any ($1)").bind(conns).execute(&world.reads).await.map(drop),
        None => return Ok(()),
    };
    crate::db::sql(&q).bind(conns).bind(on).bind(people).bind(doing).bind(since).bind(&*world.server).execute(&world.reads).await.map(drop)
}
