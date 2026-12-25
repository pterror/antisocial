//! An answer and the log are of different moments. Whatever happens between the two is told once.

mod common;
use common::*;

/// Holds the log back: the server has to get through this before it hears of what's committed after.
async fn hold_back(t: &Test) {
    t.run("create table if not exists bulk (n bigint)").await;
    t.run("insert into bulk select generate_series(1, 400000)").await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_an_answer_counted_isnt_told_again() {
    let t = Test::new("counting").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    let other = ada.make("create_channel", json!({"name": "other", "place": place})).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.settle().await;

    hold_back(&t).await;
    ada.say(room, "one").await;
    ada.say(room, "two").await;
    let (n, m) = bo.open("unread", json!({"places": [room, other]})).await;
    assert_eq!(row(&m, room)["n"], 2, "{m}");
    ada.say(room, "three").await;
    let news = |heard: &[Value]| heard.iter().filter(|m| m["new"] == json!(room)).count();
    let heard = bo.settle().await;
    assert_eq!(news(&heard), 1, "{heard:#?}");

    // One place counted again is of a later moment than what was counted of the others.
    hold_back(&t).await;
    ada.say(room, "four").await;
    bo.act("read_to", json!({"place": other, "pos": 1})).await;
    let heard = bo.settle().await;
    let last = heard.iter().rev().find(|m| m["view"] == n && m["rows"].as_array().is_some_and(|r| r.iter().any(|r| r[0] == json!(room))));
    match last {
        Some(m) => assert_eq!(row(m, room)["n"], 4, "{heard:#?}"),
        None => assert_eq!(news(&heard), 1, "{heard:#?}"),
    }
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_is_pointed_at_is_there_once_it_may_be_seen_elsewhere() {
    let t = Test::new("pointing").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let mut rooms = vec![];
    for name in ["hidden", "seen"] {
        rooms.push(ada.make("create_channel", json!({"name": name, "place": place})).await);
    }
    let (hidden, seen) = (rooms[0], rooms[1]);
    ada.act("allow", json!({"thing": hidden, "act": "see", "stand": "self", "who": ada.key(), "yes": true, "weight": 1})).await;
    ada.act("allow", json!({"thing": hidden, "act": "see", "stand": "anyone", "who": "00000000-0000-0000-0000-000000000001", "yes": false})).await;
    let mut said = vec![];
    for text in ["before", "a", "b"] {
        said.push(ada.say(hidden, text).await);
    }
    // One is there when it's opened, the others come later.
    ada.act("put", json!({"thing": said[0], "place": room, "shares": false})).await;
    let (_, m) = bo.open("place", json!({"place": room})).await;
    assert!(ids(&m).is_empty(), "{m}");
    let mut cy = bo.who.connect(&s).await;
    let (n, _) = cy.open("unread", json!({"places": [room]})).await;
    for x in &said[1..] {
        ada.act("put", json!({"thing": x, "place": room, "shares": false})).await;
    }
    ada.settle().await;
    let heard = bo.settle().await;
    assert!(!heard.iter().any(|m| said.iter().any(|t| m.to_string().contains(&t.to_string()))), "{heard:#?}");

    let there =
        |heard: &[Value], x: Uuid| heard.iter().any(|m| m["in"] == json!(room) && m["thing"] == json!(x) || m.get("view").is_some() && ids(m).contains(&x));
    for x in &said[..2] {
        ada.act("put", json!({"thing": x, "place": seen, "shares": true})).await;
        ada.settle().await;
        let heard = bo.settle().await;
        assert!(there(&heard, *x), "{heard:#?}");
    }
    // Where it is opens to them.
    ada.act("no_rule", json!({"thing": hidden, "act": "see", "stand": "anyone"})).await;
    ada.settle().await;
    let heard = bo.settle().await;
    assert!(there(&heard, said[2]), "{heard:#?}");
    let heard = cy.settle().await;
    let last = heard.iter().rev().find(|m| m["view"] == n).unwrap();
    assert_eq!(row(last, room)["n"], 3, "{heard:#?}");
    s.stop().await;
}
