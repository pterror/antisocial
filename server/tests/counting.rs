//! An answer and the log are of different moments. Whatever happens between the two is told once.

mod common;
use common::*;
use std::time::Duration;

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
    // The same goes for what is there itself, and kept from them by a rule of its own.
    ada.act("allow", json!({"thing": seen, "act": "see", "stand": "self", "who": bo.key(), "yes": true})).await;
    let mut ruled = vec![];
    for _ in 0..2 {
        let x = ada.say(room, "ruled").await;
        ada.act("allow", json!({"thing": x, "act": "see", "stand": "anyone", "yes": false})).await;
        ruled.push(x);
        ada.settle().await;
    }
    // To somebody who opens it with both there already.
    bo.settle().await;
    let mut later = bo.who.connect(&s).await;
    let (_, m) = later.open("place", json!({"place": room})).await;
    assert!(!ruled.iter().any(|x| ids(&m).contains(x)), "{m}");
    for x in &ruled {
        ada.act("put", json!({"thing": x, "place": seen, "shares": true})).await;
        ada.settle().await;
        for c in [&mut bo, &mut later] {
            let heard = c.settle().await;
            assert!(there(&heard, *x), "{heard:#?}");
        }
    }
    // Where it is opens to them.
    ada.act("no_rule", json!({"thing": hidden, "act": "see", "stand": "anyone"})).await;
    ada.settle().await;
    let heard = bo.settle().await;
    assert!(there(&heard, said[2]), "{heard:#?}");
    let heard = cy.settle().await;
    let last = heard.iter().rev().find(|m| m["view"] == n).unwrap();
    assert_eq!(row(last, room)["n"], 5, "{heard:#?}");
    s.stop().await;
}

/// Tables can be others than the server thinks, until the log says so.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_is_counted_again_is_there_also_while_the_tables_change() {
    let t = Test::new("recount").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (_, room) = ada.community(&t, true).await;
    let (n, m) = ada.open("unread", json!({"places": [room]})).await;
    assert_eq!(row(&m, room)["n"], 0, "{m}");
    ada.settle().await;
    hold_back(&t).await;
    t.run("create function something() returns int language sql as 'select 1'").await;
    ada.act("read_to", json!({"place": room, "pos": 1})).await;
    let heard = ada.settle().await;
    assert!(!heard.iter().any(|m| m["view"] == n && m.get("gone").is_some()), "{heard:#?}");
    s.stop().await;
}

/// What a client counted on by itself isn't what it was told, also when an answer meanwhile was thrown away.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_was_counted_on_is_put_right_by_the_next_answer() {
    let t = Test::new("thrown").await;
    // An answer is as of when it began, and can be held up on the way.
    t.run(
        "alter function shown rename to shown_at_once;
         create function shown(me bigint, place_ bigint) returns table (thing bigint, pos bigint, actor bigint, shares boolean, quiet boolean) language plpgsql stable as $$
         begin perform pg_advisory_lock_shared(77); perform pg_advisory_unlock_shared(77); return query select * from shown_at_once(me, place_); end $$;
         grant execute on function shown to world_server",
    )
    .await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    ada.say(room, "one").await;
    ada.settle().await;
    let (n, m) = bo.open("unread", json!({"places": [room]})).await;
    assert_eq!(row(&m, room)["n"], 1, "{m}");
    let two = ada.say(room, "two").await;
    bo.find("that there's more", |m| m["new"] == json!(room)).await;

    let mut lock = t.db.begin().await.unwrap();
    sqlx::raw_sql("select pg_advisory_xact_lock(77)").execute(&mut *lock).await.unwrap();
    let (room_, bo_, two_) = (t.id(room).await, t.id(bo.key()).await, t.id(two).await);
    t.run(format!("insert into may (thing, act, stand, who) values ({room_}, 'see', 'self', {bo_})")).await;
    let waits = "select count(*) from pg_locks where locktype = 'advisory' and objid = 77 and not granted and database = (select oid from pg_database where datname = current_database())";
    while t.one::<i64>(waits).await == 0 {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    // This throws it away, and the next is as the first was.
    t.run(format!("begin; delete from thing where id = {two_}; delete from may where thing = {room_} and stand = 'self' and who = {bo_}; commit")).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    lock.commit().await.unwrap();
    let m = bo.find("how many there are", |m| m["view"] == n && m["rows"].as_array().is_some_and(|r| !r.is_empty())).await;
    assert_eq!(row(&m, room)["n"], 1, "{m}");
    s.stop().await;
}
