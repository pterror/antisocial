//! What a site for short posts asks for.

mod common;
use common::*;

#[tokio::test(flavor = "multi_thread")]
async fn a_list_is_followed_like_a_feed() {
    let t = Test::new("list").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let list = ada.make("create_list", json!({"name": "ponds"})).await;
    ada.act("put", json!({"thing": bo.key(), "place": list, "shares": false})).await;
    let first = bo.say(bo.key(), "one").await;
    let (n, m) = ada.open("feed_of", json!({"list": list})).await;
    assert_eq!((&m["tail"], &m["places"]), (&json!(true), &json!([bo.key()])), "{m}");
    assert_eq!(m["rows"][0][2]["thing"], json!(first));

    // What comes is passed on by itself, as in any place that's open.
    let second = bo.say(bo.key(), "two").await;
    let m = ada.find("the second", |m| m["thing"] == json!(second)).await;
    assert_eq!((&m["in"], &m["item"]["is"]["said"]["body"]), (&json!(bo.key()), &json!("two")));
    let third = cy.say(cy.key(), "three").await;
    bo.act("change", json!({"thing": second, "text": "two!"})).await;
    ada.find("the change", |m| m["is"]["said"]["body"] == "two!").await;
    assert!(!ada.log.iter().any(|m| m.to_string().contains("three")));

    // Whoever is put on the list, or taken off, changes whose it is.
    ada.act("put", json!({"thing": cy.key(), "place": list, "shares": false})).await;
    let m = ada.find("cy on it", |m| m["view"] == n && m["places"].as_array().is_some_and(|p| p.contains(&json!(cy.key())))).await;
    assert!(m["rows"].as_array().unwrap().len() == 3 && m["rows"].to_string().contains(&third.to_string()), "{m}");
    ada.act("take_out", json!({"thing": bo.key(), "place": list})).await;
    ada.find("bo off it", |m| m["view"] == n && m["places"] == json!([cy.key()])).await;
    let last = cy.say(cy.key(), "four").await;
    ada.find("the last", |m| m["thing"] == json!(last)).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_is_going_on() {
    let t = Test::new("going").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let post = ada.say(ada.key(), "an eclipse").await;
    let other = bo.say(bo.key(), "the eclipse again").await;
    cy.act("like", json!({"thing": post})).await;
    let (_, m) = cy.open("search", json!({"words": "eclip", "best": "popular"})).await;
    assert_eq!((&m["rows"][0][2]["thing"], &m["rows"][1][2]["thing"]), (&json!(post), &json!(other)), "{m}");
    let since: String = t.one("select to_jsonb(now() - interval '1 day') #>> '{}'").await;
    let (_, m) = cy.open("trending", json!({"since": since})).await;
    assert!(m["rows"].as_array().unwrap().iter().any(|r| r[2]["word"] == "eclipse" && r[2]["people"] == 2), "{m}");
    let (_, m) = cy.open("search", json!({"has": ["person"], "words": "ad"})).await;
    assert_eq!((m["rows"].as_array().unwrap().len(), &m["rows"][0][2]["thing"]), (1, &json!(ada.key())), "{m}");

    // Whom others follow.
    bo.act("follow", json!({"place": ada.key()})).await;
    let (_, m) = cy.open("whom_to_follow", json!({})).await;
    assert_eq!((&m["rows"][0][2]["thing"], &m["rows"][0][2]["item"]["is"]["named"]["name"]), (&json!(ada.key()), &json!("ada")), "{m}");

    // Their page says how much is on it, and whether it's private, as that changes.
    let (n, m) = bo.open("person", json!({"person": ada.key()})).await;
    assert_eq!((&m["rows"][0][2]["posts"], &m["rows"][0][2]["private"]), (&json!(1), &json!(false)), "{m}");
    ada.say(ada.key(), "another").await;
    bo.find("two posts", |m| m["view"] == n && m["rows"][0][2]["posts"] == 2).await;
    ada.act("go_private", json!({})).await;
    bo.find("that it's private", |m| m["view"] == n && m["rows"][0][2]["private"] == true).await;

    // Letting somebody follow isn't asking to be friends.
    let (n, _) = cy.open("notices", json!({})).await;
    let (r, m) = cy.open("requests", json!({})).await;
    assert_eq!(m["rows"], json!([]));
    cy.act("follow", json!({"place": ada.key()})).await;
    ada.act("approve", json!({"person": cy.key(), "friend": false})).await;
    let m = cy.find("that they were let in", |m| m["view"] == n && !m["rows"].as_array().unwrap().is_empty()).await;
    assert_eq!(m["rows"][0][2]["why"], "let_in", "{m}");
    cy.settle().await;
    assert!(!cy.log.iter().any(|m| m["view"] == r && !m["rows"].as_array().unwrap().is_empty()));
    let (n, _) = bo.open("notices", json!({})).await;
    cy.act("put", json!({"thing": other, "place": cy.key(), "shares": false})).await;
    let m = bo.find("the repost", |m| m["view"] == n && !m["rows"].as_array().unwrap().is_empty()).await;
    assert_eq!((&m["rows"][0][2]["why"], &m["rows"][0][2]["page"]), (&json!("repost"), &json!(true)), "{m}");
    s.stop().await;
}
