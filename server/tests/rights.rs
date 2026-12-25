//! What people may see changes while they're looking.

mod common;
use common::*;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn whoever_is_sent_away_hears_nothing_said_after() {
    let t = Test::new("sent_away").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (place, room) = ada.community(&t, false).await;
    let code = ada.act("make_invite", json!({"place": place, "code": "come"})).await;
    assert_eq!(code["answer"], "come");
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    for c in [&mut bo, &mut cy] {
        assert_eq!(c.act("use_invite", json!({"code": "come"})).await["thing"], json!(place));
        c.open("place", json!({"place": room})).await;
        c.open("unread", json!({"places": [room]})).await;
        c.open("here", json!({"place": room})).await;
    }
    ada.open("here", json!({"place": room})).await;

    for round in 0..5 {
        // Three talk without a pause while bo is sent away.
        let said = Arc::new(AtomicU64::new(0));
        let going = Arc::new(std::sync::atomic::AtomicBool::new(true));
        let mut talking = vec![];
        for _ in 0..3 {
            let (who, said, going) = (ada.who.clone(), said.clone(), going.clone());
            let mut c = who.connect(&s).await;
            talking.push(tokio::spawn(async move {
                while going.load(SeqCst) {
                    let n = said.fetch_add(1, SeqCst);
                    c.act("say", json!({"place": room, "text": format!("{round}:{n}")})).await;
                }
            }));
        }
        while said.load(SeqCst) < 20 {
            tokio::task::yield_now().await;
        }
        ada.act("send_away", json!({"place": place, "person": bo.key(), "ban": true})).await;
        // Whatever is begun from here on is after it.
        let last = said.load(SeqCst);
        // Passing signals don't wait for the log, so theirs is after it once the change has been shown.
        ada.settle().await;
        ada.send(json!({"now": room, "what": "typing", "value": round})).await;
        while said.load(SeqCst) < last + 30 {
            tokio::task::yield_now().await;
        }
        going.store(false, SeqCst);
        for c in talking {
            c.await.unwrap();
        }

        let heard = bo.settle().await;
        let refused = heard.iter().filter(|m| m.get("refused").is_some()).count();
        assert!(refused >= 2, "both views of the room are closed: {heard:#?}");
        let texts = |m: &[Value]| -> Vec<u64> {
            let mut all: Vec<u64> = m
                .iter()
                .filter(|m| m.get("in").is_some() || m.get("view").is_some())
                .flat_map(|m| {
                    m.pointer("/item/is/said/body")
                        .into_iter()
                        .chain(m.get("rows").and_then(Value::as_array).into_iter().flatten().filter_map(|r| r[2].pointer("/item/is/said/body")))
                        .cloned()
                        .collect::<Vec<_>>()
                })
                .filter_map(|b| b.as_str()?.strip_prefix(&format!("{round}:"))?.parse().ok())
                .collect();
            all.sort();
            all
        };
        assert!(texts(&heard).iter().all(|n| *n < last), "said from {last} on, and heard {:?}", texts(&heard));
        assert!(!heard.iter().any(|m| m.get("now").is_some()), "{heard:?}");
        // While the others heard all of it.
        let all: Vec<u64> = (0..said.load(SeqCst)).collect();
        assert_eq!(texts(&cy.settle().await), all);

        let (_, m) = bo.open_with("place", json!({"place": room}), Value::Null).await;
        assert_eq!(m["refused"]["code"], "AN404", "{m}");
        for act in ["enter", "join", "ask"] {
            ada.act("no_rule", json!({"thing": place, "act": act, "stand": "self", "who": bo.key()})).await;
        }
        ada.act("let_in", json!({"place": place, "person": bo.key()})).await;
        bo.act("join_in", json!({"place": place})).await;
        for v in ["place", "here"] {
            bo.open(v, json!({"place": room})).await;
        }
        bo.open("unread", json!({"places": [room]})).await;
    }
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn every_way_of_losing_a_right_is_noticed() {
    let t = Test::new("ways").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let refused = |m: &Value, n: i64| m["view"] == n && m.get("refused").is_some();

    // A role that a room is for.
    let role = ada.make("create_role", json!({"place": place, "name": "keepers", "rank": 1})).await;
    let secret = ada.make("create_channel", json!({"place": place, "name": "secret", "only": role})).await;
    let (_, m) = bo.open_with("place", json!({"place": secret}), Value::Null).await;
    assert_eq!(m["refused"]["code"], "AN404");
    let (_, m) = bo.open("holds", json!({"place": place})).await;
    assert!(!ids(&m).contains(&secret));
    ada.act("give_role", json!({"role": role, "person": bo.key()})).await;
    bo.find("the room that came to light", |m| m.get("view").is_some() && m["rows"].as_array().unwrap().iter().any(|r| r[0] == json!(secret))).await;
    let (n, _) = bo.open("place", json!({"place": secret})).await;
    ada.act("give_role", json!({"role": role, "person": bo.key(), "yes": false})).await;
    bo.find("that the role is gone", |m| refused(m, n)).await;
    ada.say(secret, "psst").await;
    assert!(!bo.settle().await.iter().any(|m| m["in"] == json!(secret)));

    // For a time.
    let until: String = t.one("select (now() + interval '700 milliseconds')::text").await;
    ada.act("give_role", json!({"role": role, "person": bo.key(), "until": until})).await;
    let (n, m) = bo.open("place", json!({"place": secret})).await;
    assert_eq!(m["rows"].as_array().unwrap().len(), 1);
    bo.find("that the time is over", |m| refused(m, n)).await;
    let now: bool = t.one(format!("select now() >= '{until}'")).await;
    assert!(now);

    // A rule that says no.
    let (n, _) = bo.open("place", json!({"place": room})).await;
    ada.act("allow", json!({"thing": room, "act": "see", "stand": "member", "who": place, "yes": false})).await;
    bo.find("that the room is closed", |m| refused(m, n)).await;
    ada.act("no_rule", json!({"thing": room, "act": "see", "stand": "member", "who": place})).await;

    // One thing with rules of its own, in a place that's open.
    let (_, _) = bo.open("place", json!({"place": room})).await;
    let mut cy = t.person(&s, "cy").await;
    cy.open("place", json!({"place": room})).await;
    let note = ada.say(room, "for keepers").await;
    cy.find("it, before it has rules", |m| m["thing"] == json!(note)).await;
    ada.act("give_role", json!({"role": role, "person": bo.key()})).await;
    ada.act("allow", json!({"thing": note, "act": "see", "stand": "anyone", "yes": false})).await;
    cy.find("that it's out", |m| m["out"] == json!(room) && m["thing"] == json!(note)).await;
    ada.act("allow", json!({"thing": note, "act": "see", "stand": "member", "who": role, "weight": 1})).await;
    bo.settle().await;
    ada.act("change", json!({"thing": note, "text": "for keepers only"})).await;
    let m = bo
        .find("the change", |m| {
            m["thing"] == json!(note) && m.pointer("/is/said/body") == Some(&json!("for keepers only"))
                || m.pointer("/item/is/said/body") == Some(&json!("for keepers only"))
        })
        .await;
    assert!(m.is_object());
    assert!(!cy.settle().await.iter().any(|m| m.to_string().contains("keepers only")));

    // Being refused by one person hides what they said and say, and nothing else.
    cy.act("join_in", json!({"place": place})).await;
    let old = cy.say(room, "before").await;
    bo.settle().await;
    cy.act("block", json!({"who": bo.key()})).await;
    cy.say(room, "after").await;
    let others = ada.say(room, "hello from ada").await;
    let m = bo.find("what's left", |m| m.get("view").is_some() && m["whole"] == true && !m.to_string().contains("general")).await;
    assert!(row(&m, old).is_null() && !m.to_string().contains("after"), "{m}");
    if row(&m, others).is_null() {
        bo.find("what others say", |m| m["thing"] == json!(others)).await;
    }
    assert!(!bo.settle().await.iter().any(|m| m.to_string().contains("\"after\"")));
    cy.act("block", json!({"who": bo.key(), "yes": false})).await;
    bo.find("it again", |m| m.get("rows").is_some() && !row(m, old).is_null()).await;

    // A place that moves takes its people's rights along.
    let closed = ada.make("create_community", json!({"name": "closed"})).await;
    ada.act("move", json!({"thing": room, "from": place, "to": closed})).await;
    cy.find("that the room is gone from there", |m| m.get("refused").is_some()).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_session_that_ends_takes_the_connection_along() {
    let t = Test::new("sessions").await;
    let s = t.serve().await;
    let who = Who::new(&s, "ada").await;
    let mut one = who.connect(&s).await;
    let mut other = who.connect(&s).await;
    let http = reqwest::Client::new();
    let me: Value = http.get(format!("http://{}/me", s.addr)).bearer_auth(&who.token).send().await.unwrap().json().await.unwrap();
    assert_eq!(me["people"], json!([{"person": who.key, "name": "ada", "picture": null}]));
    http.post(format!("http://{}/account/api/sign-out", s.addr)).bearer_auth(&who.token).json(&json!({})).send().await.unwrap();
    assert!(one.closed().await && other.closed().await);
    assert!(who.try_connect(&s).await.is_err());

    // Nobody can be someone else's person.
    let bo = Who::new(&s, "bo").await;
    assert!(Who { key: who.key, ..bo.clone() }.try_connect(&s).await.is_err());
    let mut c = bo.connect(&s).await;
    t.run(format!("delete from acts_as where person = {}", t.id(bo.key).await)).await;
    assert!(c.closed().await);

    // Another site's page may not use a browser's cookie.
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    let cy = Who::new(&s, "cy").await;
    for (origin, ok) in [("http://evil.example".to_owned(), false), (format!("http://{}", s.addr), true)] {
        let mut r = format!("ws://{}/live", s.addr).into_client_request().unwrap();
        r.headers_mut().insert("cookie", format!("session={}", cy.token).parse().unwrap());
        r.headers_mut().insert("origin", origin.parse().unwrap());
        assert_eq!(tokio_tungstenite::connect_async(r).await.is_ok(), ok, "{origin}");
    }
    s.stop().await;

    // On an address others can reach, or without being asked for, nobody signs in this way.
    let mut c = t.config();
    c.listen = "0.0.0.0:0".parse().unwrap();
    assert!(world_server::start(c).await.is_err());
    let mut c = t.config();
    c.dev_sign_in = false;
    let s = world_server::start(c).await.unwrap();
    let r = http.post(format!("http://{}/sign-in/dev", s.addr)).json(&json!({})).send().await.unwrap();
    assert_eq!(r.status(), 404);
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_group_made_of_others_goes_by_who_is_in_those() {
    let t = Test::new("groups").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, _) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let mut roles = vec![];
    for name in ["cooks", "staff", "friends of the staff"] {
        roles.push(ada.make("create_role", json!({"place": place, "name": name, "rank": 5})).await);
    }
    let kitchen = ada.make("create_channel", json!({"place": place, "name": "kitchen", "only": roles[2]})).await;
    // No act makes these yet.
    let includes = async |of: Uuid, who: Uuid| {
        t.run(format!("insert into includes values ({}, 'member', {})", t.id(of).await, t.id(who).await)).await;
    };
    includes(roles[2], roles[1]).await;
    let (n, m) = bo.open("holds", json!({"place": place})).await;
    assert!(!ids(&m).contains(&kitchen));
    let shows = |m: &Value| m["in"] == json!(place) && m["thing"] == json!(kitchen) || m["view"] == n && ids(m).contains(&kitchen);
    let hides = |m: &Value| m["out"] == json!(place) && m["thing"] == json!(kitchen) || m["view"] == n && !ids(m).contains(&kitchen);

    ada.act("give_role", json!({"role": roles[0], "person": bo.key()})).await;
    assert!(bo.settle().await.iter().all(|m| !shows(m)));
    includes(roles[1], roles[0]).await;
    bo.find("the kitchen", shows).await;
    ada.act("give_role", json!({"role": roles[0], "person": bo.key(), "yes": false})).await;
    bo.find("that it's not for them", hides).await;
    ada.act("give_role", json!({"role": roles[0], "person": bo.key()})).await;
    bo.find("the kitchen again", shows).await;
    t.run(format!("delete from includes where who = {}", t.id(roles[1]).await)).await;
    bo.find("that it's not for them", hides).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_somebody_wrote_who_refuses_them_is_seen_only_where_both_are() {
    let t = Test::new("both_there").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    let mut cy = t.person(&s, "cy").await;
    for c in [&mut bo, &mut cy] {
        c.act("join_in", json!({"place": place})).await;
    }
    let first = cy.say(room, "still here").await;
    let said = ada.make("copy", json!({"thing": first, "place": room})).await;
    ada.act("remove", json!({"thing": first})).await;
    cy.act("block", json!({"who": bo.key(), "shared": false})).await;
    cy.settle().await;
    let (n, m) = bo.open("place", json!({"place": room})).await;
    assert_eq!(ids(&m), [said], "{m}");
    let has = |heard: &[Value], n: i64| heard.iter().rev().find(|m| m["view"] == n).map(|m| ids(m).contains(&said));
    for there in [false, true] {
        ada.settle().await;
        if there {
            cy.act("join_in", json!({"place": place})).await;
        } else {
            cy.act("leave", json!({"place": place})).await;
        }
        cy.settle().await;
        let heard = bo.settle().await;
        assert_eq!(has(&heard, n), Some(there), "{heard:#?}");
    }
    s.stop().await;
}

/// What was kept from somebody isn't in what they have, so nothing there says that it may be seen now.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_was_kept_from_somebody_comes_to_every_list_it_belongs_in() {
    let t = Test::new("kept_from").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let page = ada.make("create_channel", json!({"place": place, "name": "page", "style": "page"})).await;
    let post = ada.say(room, "a heron").await;
    ada.act("pin", json!({"thing": post, "place": room})).await;
    let anyone = json!("00000000-0000-0000-0000-000000000001");
    for x in [page, post] {
        ada.act("allow", json!({"thing": x, "act": "see", "stand": "anyone", "who": anyone, "yes": false})).await;
    }
    let mut views = vec![];
    for (view, args) in [("pages", json!({"place": place, "styles": ["page"]})), ("pins", json!({"place": room})), ("counts", json!({"places": [room]}))] {
        let (n, m) = bo.open(view, args).await;
        assert!(view == "counts" && row(&m, room)["n"] == 0 || ids(&m).is_empty(), "{m}");
        views.push(n);
    }
    for x in [page, post] {
        ada.act("no_rule", json!({"thing": x, "act": "see", "stand": "anyone"})).await;
    }
    for (n, id) in [(views[0], page), (views[1], post), (views[2], room)] {
        bo.find("what may be seen now", |m| m["view"] == n && ids(m) == [id]).await;
    }
    s.stop().await;
}
