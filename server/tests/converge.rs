//! Many people doing all sorts of things at once, some losing their connection or their rights in the middle. In the end,
//! what each client made of the messages has to be what the database says when asked anew.

mod common;
use common::model::Model;
use common::*;
use rand::{Rng, SeedableRng, rngs::StdRng, seq::IndexedRandom};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Default)]
struct Shared {
    things: Vec<Uuid>,
}

const VIEWS: usize = 10;
/// The one with what was removed and keeps its place.
const REMOVED: usize = 9;

fn views(place: Uuid, rooms: &[Uuid]) -> Vec<(&'static str, Value, Option<Uuid>)> {
    vec![
        ("place", json!({"place": rooms[0], "count": 1000}), Some(rooms[0])),
        ("place", json!({"place": rooms[1], "count": 1000}), Some(rooms[1])),
        ("place", json!({"place": rooms[2], "count": 1000}), Some(rooms[2])),
        ("holds", json!({"place": place}), Some(place)),
        ("feed", json!({"count": 1000}), None),
        ("members", json!({"place": place}), None),
        ("place", json!({"place": rooms[0], "count": 1000, "has": ["link|image"]}), Some(rooms[0])),
        ("feed", json!({"count": 1000, "has": ["image"]}), None),
        ("unread", json!({"places": rooms}), None),
        ("place", json!({"place": rooms[0], "count": 1000, "removed": true}), Some(rooms[0])),
    ]
}
/// What the view of this number takes, if not everything.
fn only(view: usize) -> Option<fn(&serde_json::Map<String, Value>) -> bool> {
    fn has(row: &serde_json::Map<String, Value>, some: &[&str]) -> bool {
        let has = row.get("item").and_then(|i| i.get("has")).and_then(Value::as_array);
        has.into_iter().flatten().any(|h| some.contains(&h.as_str().unwrap()))
    }
    match view {
        3 => Some(holds),
        6 => Some(|r| has(r, &["link", "image"])),
        7 => Some(|r| has(r, &["image"])),
        _ => None,
    }
}

/// What `holds` is of: channels, here.
fn holds(row: &serde_json::Map<String, Value>) -> bool {
    row.get("item").and_then(|i| i.pointer("/is/channel")).is_some()
}

/// Everyone's model takes whatever is waiting for its client.
struct Someone {
    c: Client,
    m: Model,
    /// The number each view is open under now.
    open: Vec<i64>,
}

impl Someone {
    async fn open(&mut self, place: Uuid, rooms: &[Uuid], have: bool) {
        let old: Vec<Option<common::model::View>> = (0..VIEWS).map(|i| self.open.get(i).and_then(|n| self.m.views.remove(n))).collect();
        self.open.clear();
        for (i, ((view, args, on), old)) in views(place, rooms).into_iter().zip(old).enumerate() {
            let old = old.filter(|_| have);
            // Only what a view's own answers said has a version, and a patch makes it not known.
            let versions = old.as_ref().map(|o| json!(o.versions)).unwrap_or(Value::Null);
            let n = self.c.begin_open(view, args, versions).await;
            self.m.open(n, on, only(i), old);
            self.m.views.get_mut(&n).unwrap().removed = i == REMOVED;
            self.open.push(n);
        }
        while self.open.iter().any(|n| !self.m.views[n].ready) {
            let m = self.c.find("an answer", |_| true).await;
            self.m.take(&m);
        }
    }
    fn take(&mut self) {
        while let Some(m) = self.c.waiting.pop_front() {
            self.m.take(&m);
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn everybody_ends_up_with_what_is_so() {
    let seed: u64 = std::env::var("SEED").ok().and_then(|s| s.parse().ok()).unwrap_or(1);
    let steps: usize = std::env::var("STEPS").ok().and_then(|s| s.parse().ok()).unwrap_or(60);
    let rights: u32 = std::env::var("RIGHTS").ok().and_then(|s| s.parse().ok()).unwrap_or(0);
    println!("SEED={seed} STEPS={steps} RIGHTS={rights}");
    let t = Test::new(&format!("converge_{seed}")).await;
    let mut config = t.config();
    config.keep = 5000;
    config.max_rows = 5000;
    config.queue = 20000;
    let s = Arc::new(world_server::start(config).await.unwrap());
    let mut ada = t.person(&s, "ada").await;
    let (place, room) = ada.community(&t, true).await;
    let role = ada.make("create_role", json!({"place": place, "name": "keepers", "rank": 5, "acts": ["moderate"]})).await;
    let secret = ada.make("create_channel", json!({"place": place, "name": "secret", "only": role})).await;
    let other = ada.make("create_channel", json!({"place": place, "name": "other"})).await;
    let rooms = vec![room, secret, other];
    t.run("insert into file values ('\\xab', 3, 'image/png', 3)").await;
    let mut whos = vec![ada.who.clone()];
    for n in 0..7 {
        let mut c = t.person(&s, &format!("p{n}")).await;
        c.act("join_in", json!({"place": place})).await;
        whos.push(c.who.clone());
    }
    for (i, w) in whos.iter().enumerate() {
        let mut c = w.connect(&s).await;
        c.act("follow", json!({"place": whos[(i + 1) % whos.len()].key})).await;
        c.act("follow", json!({"place": room})).await;
    }

    let shared = Arc::new(Mutex::new(Shared::default()));
    let mut tasks = vec![];
    for (i, w) in whos.iter().cloned().enumerate() {
        let (s, rooms, whos, shared) = (s.clone(), rooms.clone(), whos.clone(), shared.clone());
        let mut rng = StdRng::seed_from_u64(seed * 1000 + i as u64);
        tasks.push(tokio::spawn(async move {
            let mut me = Someone { c: w.connect(&s).await, m: Model { me: Some(w.key), ..Default::default() }, open: vec![] };
            me.open(place, &rooms, false).await;
            for step in 0..steps {
                let thing = shared.lock().unwrap().things.choose(&mut rng).copied();
                let on = *rooms.choose(&mut rng).unwrap();
                let whom = whos.choose(&mut rng).unwrap().key;
                let yes = rng.random_bool(0.5);
                let any = thing.unwrap_or(on);
                let key = Uuid::now_v7();
                // `RIGHTS=70`: that many in a hundred are about who may see what, which is where the races are.
                let nth = if rng.random_range(0..100) < rights { rng.random_range(76..96) } else { rng.random_range(0..100) };
                let (act, args) = match nth {
                    0..30 => ("say", json!({"place": on, "text": format!("{i} {step}"), "key": key, "reply_to": thing.filter(|_| yes)})),
                    30..32 => ("say", json!({"place": on, "text": "with things", "with": [any], "key": key})),
                    32..35 => {
                        let (picture, other) = (Uuid::now_v7(), Uuid::now_v7());
                        for k in [picture, other] {
                            me.c.act("add_media", json!({"file": "ab", "key": k})).await;
                        }
                        shared.lock().unwrap().things.push(picture);
                        if yes {
                            me.c.try_act("allow", json!({"thing": picture, "act": "see", "stand": "anyone", "yes": false})).await;
                        }
                        let with = if rng.random_bool(0.3) { vec![picture, other] } else { vec![picture] };
                        ("say", json!({"place": on, "text": "a picture", "with": with, "key": key}))
                    }
                    35..37 => ("copy", json!({"thing": any, "place": on, "key": key})),
                    37..38 => ("say", json!({"place": if yes { any } else { w.key }, "text": "on a page, or about something", "key": key})),
                    38..45 => ("change", json!({"thing": any, "text": if yes { format!("changed {i} {step}") } else { format!("look: https://example.org/{step}") }})),
                    45..47 => ("read_to", json!({"place": on, "pos": std::time::UNIX_EPOCH.elapsed().unwrap().as_micros() as i64 - rng.random_range(0..2_000_000)})),
                    47..57 => ("like", json!({"thing": any, "yes": yes})),
                    57..64 => ("emoji", json!({"thing": any, "emoji": "+", "yes": yes})),
                    64..68 => ("remove", json!({"thing": any})),
                    68..71 => ("put", json!({"thing": any, "place": on, "shares": yes})),
                    71..74 => ("take_out", json!({"thing": any, "place": on})),
                    74..76 => ("move", json!({"thing": any, "from": rooms[0], "to": rooms[2]})),
                    76..80 => ("give_role", json!({"role": role, "person": whom, "yes": yes})),
                    80..83 => ("allow", json!({"thing": any, "act": "see", "stand": if yes { "member" } else { "anyone" }, "who": if yes { json!(role) } else { json!("00000000-0000-0000-0000-000000000001") }, "yes": yes, "weight": yes as i32})),
                    83..85 => ("no_rule", json!({"thing": any, "act": "see", "stand": "anyone"})),
                    85..87 => ("allow", json!({"thing": on, "act": "see", "stand": "self", "who": whom, "yes": yes})),
                    87..88 => ("no_rule", json!({"thing": on, "act": "see", "stand": "self", "who": whom})),
                    88..90 => ("block", json!({"who": whom, "yes": yes, "shared": rng.random_bool(0.5)})),
                    90..92 => ("send_away", json!({"place": place, "person": whom, "ban": yes})),
                    92..95 => ("join_in", json!({"place": place})),
                    95..96 => ("follow", json!({"place": whom, "yes": yes})),
                    96..97 => ("go_private", json!({"yes": yes})),
                    _ => {
                        // Gone without a word, and back.
                        if yes {
                            me.take();
                            me.c = w.connect(&s).await;
                            me.open(place, &rooms, true).await;
                        }
                        continue;
                    }
                };
                let made = act == "say" || act == "copy";
                let r = me.c.try_act(act, args).await;
                if made && r.get("done").is_some() {
                    shared.lock().unwrap().things.push(key);
                }
                me.take();
            }
            me
        }));
    }
    let mut everyone = vec![];
    for t in tasks {
        everyone.push(t.await.unwrap());
    }

    let mut wrong = vec![];
    for me in &mut everyone {
        let mut fresh = me.c.who.connect(&s).await;
        for (i, (view, args, _)) in views(place, &rooms).into_iter().enumerate() {
            let n = me.open[i];
            // Counts come up to `counts_every` late.
            let mut tries = 0;
            let mut before = None;
            loop {
                me.c.settle_into(|m| me.m.take(m)).await;
                let (_, mut now) = fresh.open_with(view, args.clone(), Value::Null).await;
                let v = me.m.views.get_mut(&n).unwrap();
                if view == "unread" {
                    // How many is what a client counts on by itself.
                    let only = |r: &mut Value| *r = json!({"n": r["n"]});
                    now["rows"].as_array_mut().unwrap().iter_mut().for_each(|r| only(&mut r[2]));
                    let had = std::mem::take(&mut v.rows);
                    v.rows = had.clone();
                    v.rows.values_mut().for_each(only);
                    before = Some(had);
                }
                let differs = if now.get("refused").is_some() {
                    (!v.rows.is_empty()).then(|| format!("sees {} rows of what it may not", v.rows.len()))
                } else if v.refused {
                    // It would open it again.
                    None
                } else {
                    let now: std::collections::BTreeMap<String, Value> =
                        now["rows"].as_array().unwrap().iter().map(|r| (r[0].as_str().unwrap().to_owned(), r[2].clone())).collect();
                    let keys: std::collections::BTreeSet<_> = now.keys().chain(v.rows.keys()).collect();
                    let d: Vec<String> = keys
                        .into_iter()
                        .filter(|k| now.get(*k) != v.rows.get(*k))
                        .map(|k| format!("{k}\n    is  {}\n    has {}", now.get(k).unwrap_or(&Value::Null), v.rows.get(k).unwrap_or(&Value::Null)))
                        .collect();
                    (!d.is_empty()).then(|| d.join("\n  "))
                };
                if let Some(rows) = before.take() {
                    v.rows = rows;
                }
                let Some(d) = differs else { break };
                tries += 1;
                if tries == 20 {
                    let on = args.get("place").map(|p| p.as_str().unwrap().to_owned()).unwrap_or_else(|| me.c.key().to_string());
                    let d = if d.starts_with("sees") { format!("{on} {d}") } else { d };
                    let key = d.split_whitespace().next().unwrap().rsplit('/').next().unwrap().to_owned();
                    let of: Vec<String> =
                        me.c.log
                            .iter()
                            .map(|m| m.to_string())
                            .filter(|m| m.contains(&key) || m.contains("\"view\""))
                            .map(|m| {
                                let v: Value = serde_json::from_str(&m).unwrap();
                                if v.get("view").is_none() {
                                    return m;
                                }
                                let row = v["rows"]
                                    .as_array()
                                    .into_iter()
                                    .flatten()
                                    .find(|r| r[0] == *key)
                                    .map(|r| if v["view"] == n { r[2].clone() } else { json!(true) });
                                let gone = v["gone"].as_array().is_some_and(|g| g.contains(&json!(key)));
                                format!(
                                    "view {}{}: whole {}, gone {gone}, refused {}, {}",
                                    v["view"],
                                    if v["view"] == n { " (this)" } else { "" },
                                    v["whole"],
                                    v["refused"],
                                    json!(row)
                                )
                            })
                            .collect();
                    let id: i64 = t.one(format!("select coalesce((select id from thing where key = '{key}'), 0)")).await;
                    let who = t.id(me.c.key()).await;
                    let why: Value = t.one(format!("select jsonb_build_object('thing', {id}, 'who', {who}, 'placed', (select jsonb_agg(p) from placed p where thing = {id}), 'may', (select jsonb_agg(m) from may m where thing = {id}), 'refuses', (select jsonb_agg(r) from refuses r where r.who = {who}), 'up', (select jsonb_agg(m) from may m where m.thing <> 1 and m.thing <> {id} and m.thing = any (above({id}))), 'done', (select jsonb_agg(jsonb_build_array(d.did, d.at, d.place, d.who) order by d.id) from deed d where d.thing = {who}), 'member', (select jsonb_agg(m) from member m where m.person = {who}), 'at', (select jsonb_agg(jsonb_build_object('key', x.key, 'id', x.id, 'by', x.author, 'may', can({who}, 'see', x.id), 'placed', (select jsonb_agg(p) from placed p where p.thing = x.id), 'rules', (select jsonb_agg(m) from may m where m.thing = x.id), 'pointed', (select jsonb_agg(p) from pointed_at({who}, array[{id}::bigint], array[x.id]) p))) from refers f join thing x on x.id = f.target where f.thing = {id}))")).await;
                    wrong.push(format!("{} {view} {args}\n  {d}\n  {why}\n    {}", me.c.who.name, of.join("\n    ")));
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        }
    }
    assert!(wrong.is_empty(), "SEED={seed}\n{}", wrong.join("\n"));
    let rows: usize = everyone.iter().flat_map(|e| e.m.views.values()).map(|v| v.rows.len()).sum();
    assert!(rows > if rights > 0 { 0 } else { 100 }, "there is something to compare: {rows}");
}
