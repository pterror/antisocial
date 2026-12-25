//! Sending an act again, losing the connection, and catching up.

mod common;
use common::*;
use std::sync::Arc;
use world_server::config::Config;

#[tokio::test(flavor = "multi_thread")]
async fn an_act_sent_again_is_done_once() {
    let t = Test::new("again").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.open("place", json!({"place": room})).await;

    // Twice on one connection, then on the next, then on ten at the same moment.
    let request = Uuid::now_v7();
    let m = json!({"act": "say", "args": {"place": room, "text": "once"}, "request": request});
    ada.send(m.clone()).await;
    ada.send(m.clone()).await;
    let one = ada.answer(request).await;
    assert_eq!(ada.answer(request).await, one);
    let mut again = ada.who.connect(&s).await;
    again.send(m.clone()).await;
    assert_eq!(again.answer(request).await["thing"], one["thing"]);
    let at_once = json!({"act": "say", "args": {"place": room, "text": "at once"}, "request": Uuid::now_v7()});
    let mut many = vec![];
    for _ in 0..10 {
        let (mut c, m) = (ada.who.connect(&s).await, at_once.clone());
        many.push(tokio::spawn(async move {
            c.send(m.clone()).await;
            c.answer(key(&m["request"])).await["thing"].clone()
        }));
    }
    let mut things = vec![];
    for m in many {
        things.push(m.await.unwrap());
    }
    assert!(things.iter().all(|t| t.is_string() && *t == things[0]), "{things:?}");
    let heard = bo.settle().await;
    let said: Vec<&Value> = heard.iter().filter_map(|m| m.pointer("/item/is/said/body")).collect();
    assert_eq!(said, [&json!("once"), &json!("at once")]);

    // Another's request can't be read by its number.
    bo.send(json!({"act": "say", "args": {"place": room, "text": "mine"}, "request": request})).await;
    let m = bo.answer(request).await;
    assert_eq!((m["code"].as_str(), m.get("thing")), (Some("AN409"), None), "{m}");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queue_is_done_in_its_order_whatever_fails() {
    let t = Test::new("queue").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (place, room) = ada.community(&t, true).await;

    // Written offline: each about something made by one before it, and one that can't be.
    let (channel, first) = (Uuid::now_v7(), Uuid::now_v7());
    let mut asked = vec![];
    for (act, args) in [
        ("create_channel", json!({"place": place, "name": "from the train", "key": channel})),
        ("say", json!({"place": channel, "text": "first", "key": first})),
        ("say", json!({"place": Uuid::now_v7(), "text": "nowhere"})),
        ("say", json!({"place": channel, "text": "second", "reply_to": first, "mentions": [first]})),
        ("like", json!({"thing": first})),
        ("say", json!({"place": room, "text": "elsewhere"})),
        ("change", json!({"thing": first, "text": "first, edited"})),
    ] {
        asked.push(ada.ask(act, args).await);
    }
    let mut got = vec![];
    for r in asked {
        let m = ada.answer(r).await;
        got.push(m.get("done").is_some());
        assert!(m.get("done").is_some() || m["code"] == "AN404", "{m}");
    }
    assert_eq!(got, [true, true, false, true, true, true, true]);
    let (_, m) = ada.open("place", json!({"place": channel})).await;
    let texts: Vec<&Value> = m["rows"].as_array().unwrap().iter().map(|r| &r[2]["item"]["is"]["said"]["body"]).collect();
    assert_eq!(texts, [&json!("second"), &json!("first, edited")]);

    // Many people at one place, which takes them together: one that fails takes none along.
    let mut many = vec![];
    for n in 0..8 {
        let mut c = t.person(&s, &format!("p{n}")).await;
        c.act("join_in", json!({"place": place})).await;
        many.push(tokio::spawn(async move {
            let mut asked = vec![];
            for i in 0..40 {
                let args = if i % 7 == 3 {
                    json!({"place": room, "text": "no", "reply_to": Uuid::now_v7()})
                } else {
                    json!({"place": room, "text": format!("{n}:{i}")})
                };
                asked.push((i % 7 == 3, c.ask("say", args).await));
            }
            for (fails, r) in asked {
                assert_eq!(c.answer(r).await.get("refused").is_some(), fails);
            }
        }));
    }
    for m in many {
        m.await.unwrap();
    }
    let (_, m) = ada.open("place", json!({"place": room, "count": 1000})).await;
    let mut last = [40; 8];
    let mut n = 0;
    for r in m["rows"].as_array().unwrap() {
        let Some((who, i)) = r[2]["item"]["is"]["said"]["body"].as_str().unwrap().split_once(':') else { continue };
        let (who, i): (usize, i32) = (who.parse().unwrap(), i.parse().unwrap());
        assert!(i < last[who], "each one's are in the order they said them");
        last[who] = i;
        n += 1;
    }
    assert_eq!(n, 8 * 34);
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn whoever_comes_back_gets_only_what_is_different() {
    let t = Test::new("back").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let who = Who::new(&s, "bo").await;
    let mut bo = who.connect(&s).await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let mut said = vec![];
    for n in 0..100 {
        said.push(ada.say(room, &format!("number {n}")).await);
    }
    let args = json!({"place": room, "count": 100});
    let (_, m) = bo.open("place", args.clone()).await;
    assert_eq!(m["rows"].as_array().unwrap().len(), 100);
    let had = versions(&m);
    // Without a goodbye.
    drop(bo);

    ada.act("change", json!({"thing": said[50], "text": "number fifty"})).await;
    ada.act("remove", json!({"thing": said[60]})).await;
    let new = ada.say(room, "one more").await;

    let mut bo = who.connect(&s).await;
    let (n, m) = bo.open_with("place", args.clone(), had.clone()).await;
    let mut got = ids(&m);
    got.sort();
    let mut want = vec![said[50], new];
    want.sort();
    assert_eq!(got, want, "{m}");
    assert_eq!(m["gone"], json!([said[60]]));
    assert_eq!(m["order"].as_array().unwrap().len(), 100);
    assert_eq!(m["order"][0], json!(new));

    // And goes on hearing what happens, which is worth as much for the next time.
    let mut had: serde_json::Map<String, Value> = had.as_object().unwrap().clone();
    had.remove(&said[60].to_string());
    had.extend(versions(&m).as_object().unwrap().clone());
    let later = ada.say(room, "and another").await;
    assert_eq!(bo.find("the next", |m| m["in"] == json!(room)).await["thing"], json!(later));
    bo.send(json!({"close": n})).await;
    let (_, m) = bo.open_with("place", args.clone(), json!(had)).await;
    assert_eq!(ids(&m), [later]);

    // Having something doesn't mean that they may still see it.
    ada.act("send_away", json!({"place": place, "person": who.key, "ban": true})).await;
    let mut bo = who.connect(&s).await;
    let (_, m) = bo.open_with("place", args, json!(had)).await;
    assert_eq!(m["refused"]["code"], "AN404");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn one_who_does_not_keep_up_is_let_go_and_holds_up_nobody() {
    let t = Test::new("slow").await;
    let config = Config { queue: 64, ..t.config() };
    let s = world_server::start(config).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let (place, room) = ada.community(&t, true).await;
    let slow = t.person(&s, "slow").await;
    let mut slow = slow;
    let mut quick = t.person(&s, "quick").await;
    for c in [&mut slow, &mut quick] {
        c.act("join_in", json!({"place": place})).await;
        c.open("place", json!({"place": room})).await;
    }
    // More than fits in the queue and what the system keeps for a connection, while `slow` reads none of it.
    let text = "x".repeat(100_000);
    for n in 0..200 {
        ada.act("say", json!({"place": room, "text": format!("{n} {text}")})).await;
        quick.find("what's said", |m| m["in"] == json!(room)).await;
    }
    assert!(slow.closed().await);
    assert!(slow.log.len() < 200);
    let mut slow = slow.who.connect(&s).await;
    slow.open("place", json!({"place": room, "count": 5})).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_makes_no_sense_is_answered_and_breaks_nothing() {
    let t = Test::new("sense").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (_, room) = ada.community(&t, true).await;
    for m in [json!("hello"), json!({}), json!({"act": "say"}), json!({"now": room}), json!([1]), json!({"open": "one"})] {
        ada.send(m).await;
        ada.find("a complaint", |m| m.get("wrong").is_some()).await;
    }
    for (view, args, code) in [
        ("nothing", json!({}), "AN404"),
        ("place", json!({}), "AN400"),
        ("place", json!({"place": 7}), "AN400"),
        ("place", json!({"place": Uuid::now_v7()}), "AN404"),
        ("place", json!({"place": room, "colour": 1}), "AN400"),
        ("pg_catalog.pg_ls_dir", json!({"dirname": "."}), "AN404"),
        ("mine", json!({"of": "server.session"}), "AN404"),
        ("facts", json!({"thing": room, "fact": "account"}), "AN404"),
    ] {
        let (_, m) = ada.open_with(view, args.clone(), Value::Null).await;
        assert_eq!(m["refused"]["code"], code, "{view} {args}: {m}");
    }
    for (act, args, code) in [
        ("fly", json!({}), "AN404"),
        ("say", json!({"place": room, "words": "x"}), "AN400"),
        ("say", json!({"place": "over there", "text": "x"}), "AN400"),
        ("say", json!([]), "AN400"),
        ("take_edit", json!({"thing": room}), "AN403"),
        ("like", json!({"thing": Uuid::now_v7()}), "AN404"),
    ] {
        let m = ada.try_act(act, args.clone()).await;
        assert_eq!(m["code"], code, "{act} {args}: {m}");
    }
    // Numbers are this database's own, and say nothing about what's not theirs to see.
    ada.send(json!({"ping": {"n": 1}})).await;
    assert_eq!(ada.find("pong", |m| m.get("pong").is_some()).await["pong"], json!({"n": 1}));
    ada.say(room, "still fine").await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_happens_while_the_log_is_lost_is_made_up_for() {
    let t = Test::new("lost_log").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.open("place", json!({"place": room})).await;
    // The slot goes with the connection, and with it whatever wasn't read.
    let ended: i64 = t.one("select count(pg_terminate_backend(active_pid)) from pg_replication_slots where database = current_database() and active").await;
    assert_eq!(ended, 1);
    let has = |said: Uuid| move |m: &Value| m["thing"] == json!(said) || m.get("rows").is_some() && ids(m).contains(&said);
    let said = ada.say(room, "meanwhile").await;
    bo.find("what was said", has(said)).await;
    let said = ada.say(room, "after").await;
    bo.find("what's said now", has(said)).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_that_starts_again_is_the_same_to_whoever_comes_back() {
    let t = Test::new("restart").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (_, room) = ada.community(&t, true).await;
    for n in 0..20 {
        ada.say(room, &format!("number {n}")).await;
    }
    let (_, m) = ada.open("place", json!({"place": room})).await;
    let request = ada.ask("say", json!({"place": room, "text": "just before"})).await;
    let done = ada.answer(request).await;
    s.stop().await;
    assert!(ada.closed().await);

    // The same session, the same versions, and the same request.
    let s = t.serve().await;
    let mut ada = ada.who.connect(&s).await;
    ada.send(json!({"act": "say", "args": {"place": room, "text": "just before"}, "request": request})).await;
    assert_eq!(ada.answer(request).await["thing"], done["thing"]);
    let (_, m) = ada.open_with("place", json!({"place": room}), versions(&m)).await;
    assert_eq!(ids(&m), [key(&done["thing"])], "{m}");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn shown_comes_after_what_a_view_missed_while_it_was_opened() {
    let t = Test::new("again_shown").await;
    let s = t.serve().await;
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let old = ada.say(room, "old").await;
    bo.act("like", json!({"thing": old})).await;
    ada.open("place", json!({"place": room})).await;
    ada.settle().await;

    // Bo's view stands still after its snapshot was taken, where it looks for what bo said about something. What's
    // new has nothing of that kind, so everything else goes on.
    let mut hold = t.db.begin().await.unwrap();
    sqlx::query("lock table liked in access exclusive mode").execute(&mut *hold).await.unwrap();
    let n = bo.begin_open("place", json!({"place": room}), Value::Null).await;
    let waits = "select exists (select 1 from pg_locks where relation = 'liked'::regclass and not granted)";
    while !t.one::<bool>(waits).await {
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    let request = bo.ask("say", json!({"place": room, "text": "new"})).await;
    let new = key(&bo.answer(request).await["thing"]);
    ada.find("what's new", |m| m["in"] == json!(room) && m["thing"] == json!(new)).await;
    // One round more, by which bo's request waits for nothing but the view.
    ada.settle().await;
    assert!(!bo.log.iter().any(|m| m["view"] == n || m["shown"] == json!(request)));
    hold.rollback().await.unwrap();

    bo.find("shown", |m| m["shown"] == json!(request)).await;
    let at = |what: &str, like: &dyn Fn(&Value) -> bool| bo.log.iter().position(like).unwrap_or_else(|| panic!("no {what} before shown: {:#?}", bo.log));
    let view = at("view", &|m| m["view"] == n);
    assert!(row(&bo.log[view], new).is_null(), "the view was read before it");
    let came = at("message", &|m| m["in"] == json!(room) && m["thing"] == json!(new));
    assert!(view < came && came < at("shown", &|m| m["shown"] == json!(request)));
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn shown_comes_after_lists_that_are_read_again() {
    let t = Test::new("again_lists").await;
    let mut config = t.config();
    config.again_every = std::time::Duration::from_millis(700);
    let s = world_server::start(config).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let (place, _) = ada.community(&t, true).await;
    let (roles, _) = ada.open("roles", json!({"place": place})).await;
    for n in 0..4 {
        let request = ada.ask("create_role", json!({"place": place, "name": format!("role {n}"), "rank": n + 1})).await;
        let role = key(&ada.answer(request).await["thing"]);
        ada.find("shown", |m| m["shown"] == json!(request)).await;
        let there = |m: &Value| m["view"] == roles && m["rows"].as_array().is_some_and(|r| r.iter().any(|r| r[0] == json!(role)));
        assert!(ada.log.iter().any(there), "role {n} was said to be shown before it was");
    }
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn shown_comes_after_counts_that_were_put_off() {
    let t = Test::new("again_counts").await;
    let mut config = t.config();
    config.counts_every = std::time::Duration::from_millis(1500);
    let s = world_server::start(config).await.unwrap();
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let said = ada.say(room, "liked twice").await;
    bo.open("place", json!({"place": room})).await;
    for (who, n) in [(&mut ada, 1), (&mut bo, 2)] {
        let request = who.ask("like", json!({"thing": said})).await;
        who.answer(request).await;
        who.find("shown", |m| m["shown"] == json!(request)).await;
        if n == 2 {
            let counted = |m: &Value| m["thing"] == json!(said) && m["counts"]["liked"] == 2;
            assert!(who.log.iter().any(counted), "shown before the count: {:#?}", who.log);
            // What has nothing to do with it isn't waited with.
            let request = who.ask("like", json!({"thing": said, "yes": false})).await;
            who.answer(request).await;
            let since = std::time::Instant::now();
            let request = who.ask("say", json!({"place": room, "text": "at once"})).await;
            who.find("shown", |m| m["shown"] == json!(request)).await;
            assert!(since.elapsed() < std::time::Duration::from_millis(1000));
        }
    }
    s.stop().await;
}

/// While others keep opening a place, what they missed meanwhile is passed on together with what's new to everyone, and
/// what's read for that is often newer than what the rest have heard.
#[tokio::test(flavor = "multi_thread", worker_threads = 8)]
async fn what_some_are_told_early_is_told_to_everyone() {
    let t = Test::new("again_early").await;
    let s = Arc::new(t.serve().await);
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let (n, _) = bo.open("place", json!({"place": room})).await;
    let done = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let mut others = vec![];
    for i in 0..16 {
        let mut c = t.person(&s, &format!("c{i}")).await;
        c.act("join_in", json!({"place": place})).await;
        let done = done.clone();
        others.push(tokio::spawn(async move {
            while !done.load(std::sync::atomic::Ordering::Relaxed) {
                let (n, _) = c.open("place", json!({"place": room})).await;
                c.send(json!({"close": n})).await;
                c.log.clear();
            }
        }));
    }
    for _ in 0..150 {
        let hidden = ada.say(room, "to be hidden").await;
        let reply = ada.make("say", json!({"place": room, "text": "reply", "reply_to": hidden})).await;
        ada.act("allow", json!({"thing": hidden, "act": "see", "stand": "anyone", "yes": false, "weight": 1})).await;
        // Bo has the reply again, or for the first time, and not what it replies to.
        let has = |m: &Value| m["view"] == n && row(m, reply).is_object() || m["in"] == json!(room) && m["thing"] == json!(reply);
        bo.find("the reply by itself", |m| has(m) && !m.to_string().contains(&hidden.to_string())).await;
        bo.log.clear();
    }
    done.store(true, std::sync::atomic::Ordering::Relaxed);
    for o in others {
        o.await.unwrap();
    }
    Arc::into_inner(s).unwrap().stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_that_crashed_starts_while_others_have_transactions_open() {
    let t = Test::new("again_slot").await;
    let mut config = t.config();
    config.keep_slot = Some(true);
    let s = world_server::start(config.clone()).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let (_, room) = ada.community(&t, true).await;
    let who = ada.who.clone();
    s.abandon();

    // Whatever else is in this Postgres.
    let mut open = t.db.begin().await.unwrap();
    sqlx::query("create table something (n int)").execute(&mut *open).await.unwrap();
    while t.one::<bool>("select exists (select 1 from pg_replication_slots where database = current_database() and active)").await {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let before = std::time::Instant::now();
    let s = world_server::start(config.clone()).await.unwrap();
    assert!(before.elapsed() < std::time::Duration::from_secs(5));
    let mut ada = who.connect(&s).await;
    ada.open("place", json!({"place": room})).await;
    let said = ada.say(room, "still here").await;
    ada.find("it", |m| m["thing"] == json!(said)).await;
    assert_eq!(t.one::<i64>("select count(*) from pg_replication_slots where database = current_database()").await, 1);
    open.rollback().await.unwrap();
    s.stop().await;

    // One that isn't kept would keep this database from being deleted.
    let slots = "select count(*) from pg_replication_slots where database = current_database() and active";
    while t.one::<i64>(slots).await > 0 {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    t.run("select pg_drop_replication_slot(slot_name) from pg_replication_slots where database = current_database()").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_is_put_elsewhere_points_at_what_may_be_seen_there() {
    let t = Test::new("again_put").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let (place, room) = ada.community(&t, true).await;
    for p in [&mut bo, &mut cy] {
        p.act("join_in", json!({"place": place})).await;
    }
    let first = ada.say(room, "first").await;
    let answer = bo.make("say", json!({"place": room, "text": "answer", "reply_to": first})).await;
    ada.act("block", json!({"who": cy.key(), "shared": true})).await;
    let (n, m) = cy.open("place", json!({"place": room})).await;
    assert_eq!(ids(&m), [answer]);
    let refers = |m: &Value| m["rows"].as_array().is_some_and(|r| r.iter().any(|r| r[2]["thing"] == json!(answer) && r[2]["item"].get("refers").is_some()));
    assert!(refers(&m), "{m}");

    // Now it's also where the other isn't.
    bo.act("put", json!({"thing": answer, "place": bo.key()})).await;
    let m = cy.find("it as it is there", |m| m["view"] == n).await;
    assert!(ids(&m) == [answer] && !refers(&m), "{m}");
    s.stop().await;
}
