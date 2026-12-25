//! Whoever isn't signed in gets what the rules let nobody in particular see: all of it, and nothing else.

mod common;
use common::*;
use std::collections::{BTreeMap, BTreeSet, VecDeque};
use world_server::Running;
use world_server::config::Config;
use world_server::query::{Kind, QUERIES};

async fn visitor(s: &Running) -> Client {
    let (ws, _) = tokio_tungstenite::connect_async(format!("ws://{}/live", s.addr)).await.unwrap();
    let who = Who { key: Uuid::nil(), token: String::new(), name: "a visitor".into() };
    let mut c = Client { ws, who, waiting: VecDeque::new(), log: vec![], n: 0, connection: Uuid::nil() };
    let hello = c.find("hello", |m| m.get("hello").is_some()).await;
    assert_eq!(hello["hello"]["person"], Value::Null);
    c
}

/// Every key anywhere in it.
fn keys(v: &Value, into: &mut BTreeSet<Uuid>) {
    match v {
        Value::String(s) => into.extend(s.parse::<Uuid>()),
        Value::Array(a) => a.iter().for_each(|v| keys(v, into)),
        Value::Object(o) => o.iter().for_each(|(k, v)| {
            into.extend(k.parse::<Uuid>());
            keys(v, into);
        }),
        _ => {}
    }
}

struct Pond {
    hall: Uuid,
    secret: Uuid,
    closed_room: Uuid,
    media: [Uuid; 2],
}

/// Something of every sort, both where all may look and where they may not.
async fn fill(t: &Test, s: &Running, ada: &mut Client, bo: &mut Client) -> Pond {
    let (open, hall) = ada.community(t, true).await;
    let (closed, closed_room) = ada.community(t, false).await;
    let role = ada.make("create_role", json!({"place": open, "name": "keepers", "rank": 1})).await;
    let secret = ada.make("create_channel", json!({"place": open, "name": "secret", "only": role})).await;
    bo.act("join_in", json!({"place": open})).await;
    let (a, b) = (ada.key(), bo.key());
    ada.act("take_handle", json!({"name": "adahandle", "thing": a})).await;
    ada.act("take_handle", json!({"name": "closedhandle", "thing": closed})).await;
    ada.make("create_profile", json!({"name": "another ada", "about": "a frog"})).await;
    for place in [hall, secret, closed_room, a] {
        let first = ada.make("say", json!({"place": place, "text": "a frog #pond"})).await;
        ada.make("say", json!({"place": place, "text": "a frog again", "reply_to": first, "mentions": [b]})).await;
        ada.make("open_poll", json!({"place": place, "question": "which frog?", "options": ["green", "brown"]})).await;
        ada.make("say", json!({"place": place, "name": "a frog walk", "dated": "2030-01-01T00:00:00Z"})).await;
        ada.act("like", json!({"thing": first})).await;
        ada.act("pin", json!({"place": place, "thing": first})).await;
        // The same thing in one more place, that not all may look into.
        let both = ada.say(place, "a frog in two places").await;
        ada.act("put", json!({"thing": both, "place": if place == closed_room { secret } else { closed_room }})).await;
        let kept = ada.say(place, "a frog for bo alone").await;
        ada.act("allow", json!({"thing": kept, "act": "see", "stand": "anyone", "yes": false})).await;
        ada.act("allow", json!({"thing": kept, "act": "see", "stand": "self", "who": b})).await;
    }
    bo.say(b, "a frog of bo's, before going private").await;
    bo.act("go_private", json!({})).await;
    ada.make("converse", json!({"with": [b]})).await;

    let http = reqwest::Client::new();
    let mut media = vec![];
    for (n, place) in [hall, secret].into_iter().enumerate() {
        use sha2::Digest;
        let bytes = format!("picture {n}");
        let hash: String = sha2::Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
        let at = |path: &str| format!("http://{}/files{path}", s.addr);
        http.post(at(""))
            .bearer_auth(&ada.who.token)
            .json(&json!({"hash": hash, "size": bytes.len(), "type": "text/plain"}))
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap();
        http.patch(at(&format!("/{hash}")))
            .bearer_auth(&ada.who.token)
            .header("upload-offset", 0)
            .body(bytes)
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap();
        let m = ada.make("add_media", json!({"file": hash})).await;
        ada.act("say", json!({"place": place, "text": "a picture", "with": [m]})).await;
        media.push(m);
    }
    ada.settle().await;
    Pond { hall, secret, closed_room, media: [media[0], media[1]] }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_visitor_gets_exactly_what_the_rules_let_nobody_see() {
    let t = Test::new("signed_out").await;
    assert!(Config::new("postgres://").signed_out, "it's so unless it's turned off");
    let s = t.serve().await;
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let pond = fill(&t, &s, &mut ada, &mut bo).await;

    let all: Vec<(Uuid, bool, bool)> =
        sqlx::query_as("select key, can(null, 'see', id), can(null, 'see', id, true) from thing").fetch_all(&t.db).await.unwrap();
    let all: BTreeMap<Uuid, (bool, bool)> = all.into_iter().map(|(k, own, inside)| (k, (own, inside))).collect();
    let seen: BTreeSet<Uuid> = all.iter().filter(|x| x.1.0).map(|x| *x.0).collect();
    for (k, may) in [(pond.hall, true), (pond.secret, false), (pond.closed_room, false), (pond.media[0], true), (pond.media[1], false), (ada.key(), true)] {
        assert_eq!(seen.contains(&k), may);
    }

    let mut v = visitor(&s).await;
    // Everything asked for at once: exactly those things come.
    let (_, m) = v.open("thing", json!({"things": all.keys().collect::<Vec<_>>()})).await;
    assert_eq!(ids(&m).into_iter().collect::<BTreeSet<_>>(), seen);

    // Each view of each thing there is tells of nothing else.
    let mut leaks = BTreeSet::new();
    let mut broken = BTreeSet::new();
    for (name, q) in QUERIES.iter() {
        for thing in all.keys() {
            let mut args = serde_json::Map::new();
            let mut about = false;
            for (arg, kind, needed) in &q.args {
                let value = match kind {
                    Kind::Thing if *needed => json!(thing),
                    Kind::Things => json!([thing]),
                    _ if !needed => continue,
                    Kind::Text => json!(match *name {
                        "ranked" => "new",
                        "find" => "",
                        _ => "frog",
                    }),
                    Kind::Texts => json!(["see", "say"]),
                    Kind::Time => json!("2020-01-01T00:00:00Z"),
                    _ => json!(3),
                };
                about |= matches!(kind, Kind::Thing | Kind::Things);
                args.insert((*arg).into(), value);
            }
            let (_, m) = v.open_with(name, args.clone().into(), Value::Null).await;
            assert_ne!(m["refused"]["code"], "AN400", "{name} {args:?}: {m}");
            if m["refused"]["code"] == "AN503" {
                broken.insert(*name);
            }
            let mut told = BTreeSet::new();
            m.get("rows").inspect(|rows| keys(rows, &mut told));
            // What they asked about, they knew of.
            leaks.extend(told.into_iter().filter(|k| k != thing && all.contains_key(k) && !seen.contains(k)).map(|k| (*name, k)));
            if !about {
                break;
            }
        }
    }
    assert!(broken.is_empty(), "{broken:?}");
    assert!(leaks.is_empty(), "{leaks:?}");

    // What's in a place comes if it's open to all, and all that is.
    let http = reqwest::Client::new();
    for (place, (own, inside)) in &all {
        let (_, m) = v.open_with("place", json!({"place": place}), Value::Null).await;
        if !*inside {
            assert_eq!(m["refused"]["code"], "AN404");
            continue;
        }
        let there: Vec<Uuid> = sqlx::query_scalar(
            "select t.key from placed p join thing t on t.id = p.thing join said using (thing) where p.place = (select id from thing where key = $1) and not p.held and not p.quiet and can(null, 'see', t.id)",
        )
        .bind(place)
        .fetch_all(&t.db)
        .await
        .unwrap();
        let shown = ids(&m);
        assert!(there.iter().all(|k| shown.contains(k)), "{place}: {there:?} {shown:?}");
        assert!(*own);
    }
    for (n, may) in [(0, true), (1, false)] {
        let r = http.get(format!("http://{}/media/{}", s.addr, pond.media[n])).send().await.unwrap();
        assert_eq!(r.status().as_u16(), if may { 200 } else { 404 });
    }

    // What happens from then on, likewise.
    let mut v = visitor(&s).await;
    v.open("place", json!({"place": pond.hall})).await;
    for place in [pond.closed_room, pond.secret, pond.hall] {
        ada.say(place, "later").await;
    }
    let m = v.find("what's said", |m| m["in"] == json!(pond.hall)).await;
    assert_eq!(m.pointer("/item/is/said/body"), Some(&json!("later")));
    ada.act("allow", json!({"thing": pond.hall, "act": "see", "stand": "anyone", "yes": false})).await;
    v.find("that it's closed", |m| m["refused"]["code"] == "AN404").await;
    ada.say(pond.hall, "psst").await;
    ada.settle().await;
    v.send(json!({"ping": 1})).await;
    v.find("pong", |m| m.get("pong").is_some()).await;
    assert!(!v.log.iter().any(|m| m.to_string().contains("psst")));
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_visitor_can_do_nothing() {
    let t = Test::new("signed_out_acts").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (open, hall) = ada.community(&t, true).await;
    let said = ada.say(hall, "hello").await;
    ada.open("here", json!({"place": hall})).await;
    ada.settle().await;
    let mut v = visitor(&s).await;
    v.open("here", json!({"place": hall})).await;
    let tables =
        "select sum((xpath('/row/n/text()', query_to_xml(format('select count(*) n from public.%I', table_name), false, true, '')))[1]::text::bigint)::bigint
        from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'";
    let before: i64 = t.one(tables).await;
    let acts: Vec<String> = sqlx::query_scalar("select name from act where fn is not null order by name").fetch_all(&t.db).await.unwrap();
    assert!(acts.len() > 50);
    for act in acts {
        for args in
            [json!({}), json!({"place": hall, "text": "x", "thing": said}), json!({"place": open}), json!({"name": "x", "person": ada.key(), "who": ada.key()})]
        {
            let m = v.try_act(&act, args).await;
            assert!(m.get("refused").is_some(), "{act}: {m}");
        }
    }
    v.send(json!({"now": hall, "what": "typing", "value": true})).await;
    v.send(json!({"doing": "away"})).await;
    let heard = ada.settle().await;
    assert!(
        heard.iter().all(|m| m.get("now").is_none() && m["join"].as_array().is_none_or(|j| j.iter().all(|p| p["person"] == json!(ada.key())))),
        "{heard:?}"
    );
    let http = reqwest::Client::new();
    for (path, body) in [("files", json!({"hash": "0".repeat(64), "size": 1, "type": "text/plain"})), ("people", json!({"name": "x", "key": Uuid::now_v7()}))] {
        let r = http.post(format!("http://{}/{path}", s.addr)).json(&body).send().await.unwrap();
        assert_eq!(r.status().as_u16(), 401, "{path}");
    }
    // Ada's own waiting wrote one setting down.
    assert!(t.one::<i64>(tables).await <= before + 2, "nothing is there that wasn't");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_may_be_only_for_those_signed_in() {
    let t = Test::new("signed_in_only").await;
    let s = world_server::start(Config { signed_out: false, ..t.config() }).await.unwrap();
    assert!(tokio_tungstenite::connect_async(format!("ws://{}/live", s.addr)).await.is_err());
    let mut ada = t.person(&s, "ada").await;
    let pond = fill(&t, &s, &mut ada, &mut t.person(&s, "bo").await).await;
    assert_eq!(reqwest::get(format!("http://{}/media/{}", s.addr, pond.media[0])).await.unwrap().status().as_u16(), 404);
    s.stop().await;
}
