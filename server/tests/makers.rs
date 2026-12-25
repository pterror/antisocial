//! What someone adds while everybody goes on, and gets everything that built-in things get.

mod common;
use common::*;
use std::time::Duration;

#[tokio::test(flavor = "multi_thread")]
async fn a_kind_added_while_it_runs_is_like_any_other() {
    let t = Test::new("kitchen").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.open("place", json!({"place": room})).await;
    ada.open("place", json!({"place": room})).await;
    assert_eq!(ada.try_act("kitchen.write_down", json!({"place": room})).await["code"], "AN404");

    t.maker(ada.key(), "kitchen", include_str!("../../db/examples/kitchen.sql")).await;

    let soup = ada.make("kitchen.write_down", json!({"place": room, "name": "Soup", "steps": "boil water", "minutes": 20})).await;
    let m = bo.find("the recipe", |m| m["thing"] == json!(soup) && m.get("in").is_some()).await;
    assert_eq!(m["item"]["is"]["kitchen.recipe"], json!({"steps": "boil water", "minutes": 20}), "{m}");
    assert_eq!(m["item"]["is"]["named"]["name"], "Soup");

    // A fact about it: counted, told, and one's own.
    bo.open("who", json!({"thing": soup, "fact": "kitchen.cooked"})).await;
    let (n, _) = ada.open("notices", json!({})).await;
    bo.act("kitchen.cook", json!({"recipe": soup, "stars": 4})).await;
    let m = ada.find("the count", |m| m["thing"] == json!(soup) && m.get("counts").is_some()).await;
    assert_eq!(m["counts"]["kitchen.cooked"], json!([1, 4]), "{m}");
    let m = bo.find("mine", |m| m["mine"] == json!(soup)).await;
    assert_eq!((m["marks"][0]["what"].as_str(), m["marks"][0]["stars"].as_i64()), (Some("kitchen.cooked"), Some(4)));
    let m = bo.find("who cooked it", |m| m.get("view").is_some() && m.to_string().contains("stars")).await;
    assert_eq!(m["rows"][0][2]["person"], json!(bo.key()));
    let m = ada.find("the notice", |m| m["view"] == n && !m["rows"].as_array().unwrap().is_empty()).await;
    assert_eq!((m["rows"][0][2]["why"].as_str(), &m["rows"][0][2]["about"]), (Some("kitchen.cooked"), &json!(soup)), "{m}");

    // Its row changes, and only that is sent.
    t.run(format!("update kitchen.recipe set minutes = 25 where thing = {}", t.id(soup).await)).await;
    let m = bo.find("the change", |m| m["thing"] == json!(soup) && m.get("is").is_some()).await;
    assert_eq!(m["is"], json!({"kitchen.recipe": {"steps": "boil water", "minutes": 25}}));

    // Asked for by name, kept up to date, and only what they may see.
    let (n, m) = bo.open("kitchen.quick", json!({"minutes": 30})).await;
    assert_eq!(m["rows"][0][2]["thing"], json!(soup), "{m}");
    let hidden = ada.make("create_community", json!({"name": "secret kitchen"})).await;
    let secret = ada.make("kitchen.write_down", json!({"place": hidden, "name": "Secret", "steps": "?", "minutes": 1})).await;
    let tea = ada.make("kitchen.write_down", json!({"place": room, "name": "Tea", "steps": "wait", "minutes": 5})).await;
    let m = bo.find("the tea", |m| m["view"] == n && ids(m).contains(&tea)).await;
    assert!(!m.to_string().contains(&secret.to_string()));
    let (_, m) = ada.open("kitchen.quick", json!({"minutes": 30})).await;
    assert!(ids(&m).contains(&secret));

    // Whoever has cooked it may see what's for them.
    let table = ada.make("create_channel", json!({"place": place, "name": "for cooks"})).await;
    ada.act("allow", json!({"thing": table, "act": "see", "stand": "anyone", "yes": false})).await;
    ada.act("allow", json!({"thing": table, "act": "see", "stand": "kitchen.cooked", "who": soup, "weight": 1})).await;
    let mut cy = t.person(&s, "cy").await;
    cy.act("join_in", json!({"place": place})).await;
    let (_, m) = cy.open("holds", json!({"place": place})).await;
    assert!(!ids(&m).contains(&table));
    assert!(ids(&bo.open("holds", json!({"place": place})).await.1).contains(&table));
    cy.act("kitchen.cook", json!({"recipe": soup, "stars": 5})).await;
    cy.find("the table", |m| m.get("rows").is_some() && ids(m).contains(&table)).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn code_that_does_not_end_is_stopped_and_holds_up_nobody() {
    let t = Test::new("bounds").await;
    let mut config = t.config();
    config.mind_every = Duration::from_millis(200);
    let s = world_server::start(config).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    t.run("update bound set n = 1 where what = 'seconds'; update bound set n = 2 where what = 'seconds to stop'").await;
    t.maker(
        ada.key(),
        "loops",
        "create function loops.forever(place bigint) returns void language plpgsql security definer set search_path = loops, public, pg_temp as $$
           begin loop perform 1; end loop; end $$;
         create function loops.deaf(place bigint) returns void language plpgsql security definer set search_path = loops, public, pg_temp as $$
           begin loop begin perform pg_sleep(0.01); exception when query_canceled then null; end; end loop; end $$;
         create function loops.look() returns setof int language plpgsql stable security definer set search_path = loops, public, pg_temp as $$
           begin loop perform 1; end loop; end $$;
         select add_act('loops.forever', 'loops.forever', '{see}');
         select add_act('loops.deaf', 'loops.deaf', '{see}');
         select add_read('loops.look', 'loops.look');",
    )
    .await;

    let began = std::time::Instant::now();
    // With as many as there are connections for it, twice.
    let mut mad = vec![];
    for act in ["loops.forever", "loops.deaf", "loops.forever", "loops.deaf"] {
        let mut c = bo.who.connect(&s).await;
        mad.push(tokio::spawn(async move { c.try_act(act, json!({"place": room})).await }));
    }
    let mut looks = bo.who.connect(&s).await;
    looks.send(json!({"open": 1, "view": "loops.look", "args": {}})).await;
    ada.open("place", json!({"place": room})).await;
    let mut slowest = Duration::ZERO;
    for n in 0..100 {
        let at = std::time::Instant::now();
        bo.say(room, &format!("{n}")).await;
        ada.find("what's said", |m| m["in"] == json!(room)).await;
        slowest = slowest.max(at.elapsed());
    }
    for m in mad {
        let m = m.await.unwrap();
        assert!(m.get("refused").is_some(), "{m}");
    }
    looks.find("that it's refused", |m| m["view"] == 1 && m.get("refused").is_some()).await;
    let took = began.elapsed();
    s.stop().await;
    // Last, as what fails before leaves code running that no server is there to stop.
    assert!(slowest < Duration::from_millis(900), "others go on meanwhile: {slowest:?}");
    assert!(took < Duration::from_secs(10), "{took:?}");
}
