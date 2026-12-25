//! What's removed while something hangs from it, what an act may not be done with, and parts by their keys, as clients see it.

mod common;
use common::*;

#[tokio::test(flavor = "multi_thread")]
async fn what_is_removed_keeps_its_place_for_those_who_ask() {
    let t = Test::new("removing").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let (place, room) = ada.community(&t, true).await;
    for c in [&mut bo, &mut cy] {
        c.act("join_in", json!({"place": place})).await;
    }
    bo.open("notices", json!({})).await;
    let post = bo.make("say", json!({"place": room, "name": "herons", "text": "a secret"})).await;
    let answer = cy.make("say", json!({"place": post, "text": "really?", "reply_to": post})).await;
    // One has it as it always was, one with what's removed, and one both.
    let mut dee = t.person(&s, "dee").await;
    let plain = cy.open("place", json!({"place": room})).await.0;
    bo.open("place", json!({"place": room, "removed": true})).await;
    let (one, all) = (dee.open("place", json!({"place": room})).await.0, dee.open("place", json!({"place": room, "removed": true})).await.0);
    let inside = cy.open("place", json!({"place": post, "removed": true})).await;
    assert_eq!(ids(&inside.1), [answer]);
    ada.act("remove", json!({"thing": post, "why": "no secrets"})).await;

    cy.find("that it's out", |m| m["out"] == json!(room) && m["thing"] == json!(post)).await;
    for c in [&mut bo, &mut dee] {
        let m = c.find("that its place is kept", |m| m["in"] == json!(room) && m["thing"] == json!(post)).await;
        assert_eq!(m["item"]["removed"]["by"], "other");
        assert!(m["item"]["author"].is_null() && m["item"]["is"].get("said").is_none() && m["actor"].is_null(), "{m}");
        assert!(!m.to_string().contains("secret") && m["until"].is_null(), "{m}");
    }
    dee.find("the other without it", |m| m["view"] == json!(one) && m["whole"] == true && m["rows"] == json!([])).await;
    let rows = |m: &Value| ids(m);
    assert_eq!(rows(&dee.open("place", json!({"place": room})).await.1), [] as [Uuid; 0]);
    assert_eq!(rows(&dee.open("place", json!({"place": room, "removed": true})).await.1), [post]);
    assert_eq!(rows(&dee.open("from", json!({"place": room, "from": 0, "removed": true})).await.1), [post]);
    let (_, tree) = dee.open("replies", json!({"thing": post, "each": 5, "deep": 2})).await;
    assert_eq!(rows(&tree), [answer]);
    let (_, thing) = dee.open("thing", json!({"things": [post]})).await;
    assert_eq!(thing["rows"][0][2]["item"]["removed"]["by"], "other");
    let told = |m: &Value| m["rows"].as_array().into_iter().flatten().find(|r| r[2]["why"] == "removed").map(|r| r[2].clone());
    let m = bo.find("that it was removed", |m| told(m).is_some()).await;
    let n = told(&m).unwrap();
    assert_eq!((&n["name"], &n["about"], &n["item"], &n["by_name"]), (&json!("herons"), &json!(room), &json!(post), &json!("ada")));

    // It goes for everybody once the last that hung from it has.
    cy.act("remove", json!({"thing": answer})).await;
    dee.find("that it's gone", |m| m["gone"] == json!(post) || m["out"] == json!(room) && m["thing"] == json!(post)).await;
    assert_eq!(rows(&dee.open("place", json!({"place": room, "removed": true})).await.1), [] as [Uuid; 0]);
    let _ = (plain, all);
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_an_act_may_not_be_done_with_is_known_at_once() {
    let t = Test::new("ruled_out").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let post = ada.say(room, "a post").await;
    let (n, m) = bo.open("may", json!({"thing": post, "acts": ["react", "vote {\"value\":-1}"]})).await;
    assert!(m["rows"].as_array().unwrap().iter().all(|r| r[2]["yes"] == true), "{m}");
    let rule = json!({"thing": place, "act": "vote", "given": "$.value < 0"});
    ada.act("allow_with", rule.clone()).await;
    let changed = |yes: bool| move |m: &Value| m["view"] == json!(n) && m["rows"].as_array().is_some_and(|r| r.len() == 1 && r[0][2]["yes"] == yes);
    bo.find("that there are no votes against", changed(false)).await;
    let r = bo.try_act("vote", json!({"thing": post, "value": -1})).await;
    assert_eq!(r["code"], "AN403", "{r}");
    bo.act("vote", json!({"thing": post, "value": 1})).await;
    ada.act("no_rule_with", rule).await;
    bo.find("that there are", changed(true)).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_page_without_rows_is_changed_by_its_keys() {
    let t = Test::new("keys").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (place, _) = ada.community(&t, true).await;
    let mut other = ada.who.connect(&s).await;
    let (n, m) = other.open("layout", json!({"place": place})).await;
    assert_eq!(m["rows"], json!([]));
    ada.act("my_part", json!({"place": place, "layout": "forum", "key": "layout/main", "options": {"size": 3}, "after": ""})).await;
    let m = other.find("the change", |m| m["view"] == json!(n) && m["rows"].as_array().is_some_and(|r| r.len() == 1)).await;
    let row = &m["rows"][0][2];
    assert_eq!((&row["key"], &row["options"], &row["after"], &row["id"]), (&json!("layout/main"), &json!({"size": 3}), &json!(""), &Value::Null));
    let (_, m) = ada.open("mine", json!({"of": "part_mine"})).await;
    assert_eq!(m["rows"].as_array().unwrap().len(), 1, "{m}");
    ada.act("reset_layout", json!({"place": place, "layout": "forum"})).await;
    other.find("that it's gone", |m| m["view"] == json!(n) && m["gone"].as_array().is_some_and(|g| g.len() == 1)).await;
    s.stop().await;
}
