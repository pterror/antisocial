//! Copying a community, as clients see it.

mod common;
use common::*;

#[tokio::test(flavor = "multi_thread")]
async fn a_community_is_copied() {
    let t = Test::new("copying").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.say(room, "bo was here").await;
    for n in 0..300 {
        ada.act("say", json!({"place": room, "text": format!("number {n}")})).await;
    }
    let role = ada.make("create_role", json!({"place": place, "name": "crew", "rank": 3})).await;
    let hidden = ada.make("create_channel", json!({"place": place, "name": "crew only", "only": role})).await;

    // What would be missing, asked beforehand.
    let (n, _) = ada.open("copying", json!({})).await;
    let copy = uuid::Uuid::now_v7();
    let pick = json!([{"yes": false, "kinds": ["role"]}]);
    ada.act("copy", json!({"thing": place, "key": copy, "pick": pick, "ask": true})).await;
    let m = ada.find("what it lacks", |m| m["view"] == n && m["rows"][0][2]["at"] == "asked").await;
    let l = &m["rows"][0][2]["lacks"];
    assert_eq!((l.as_array().unwrap().len(), &l[0]["needs"], &l[0]["thing"], &l[0]["opens"]), (1, &json!(role), &json!(hidden), &json!(false)), "{m}");

    // Then all of it, which takes a while, and is seen by others once it's there.
    let (places, _) = ada.open("my_places", json!({})).await;
    let said = ada.act("copy", json!({"thing": place, "key": copy, "name": "again", "pick": []})).await;
    assert_eq!(said["thing"], json!(copy), "{said}");
    ada.find("that it's done", |m| m["view"] == n && m["rows"][0][2]["at"] == "done").await;
    ada.find("it among their places", |m| m["view"] == places && m["rows"].to_string().contains(&copy.to_string())).await;
    let (_, m) = bo.open("holds", json!({"place": copy})).await;
    let general = m["rows"].as_array().unwrap().iter().find(|r| r[2]["item"]["is"]["channel"].is_object()).unwrap()[2]["thing"].clone();
    let general = key(&general);
    let (_, m) = bo.open("from", json!({"place": general, "from": 0, "count": 500})).await;
    assert_eq!(m["rows"].as_array().unwrap().len(), 301);
    let first = &m["rows"][0][2];
    assert_eq!(
        (&first["item"]["is"]["said"]["body"], &first["item"]["author"], &first["item"]["copied"]["by"]),
        (&json!("bo was here"), &json!(bo.key()), &json!(ada.key())),
        "{first}"
    );

    // Whose words they aren't any more, they don't say.
    let first = key(&first["thing"]);
    assert_eq!(bo.try_act("change", json!({"thing": first, "text": "?"})).await["code"], "AN403");
    ada.act("change", json!({"thing": first, "text": "ada was here"})).await;
    let m = bo.find("whose it is", |m| m["thing"] == json!(first) && m.get("author").is_some()).await;
    assert_eq!((&m["author"], &m["copied"]), (&json!(ada.key()), &json!({})), "{m}");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn whoever_copies_is_refused_and_not_whoever_wrote() {
    let t = Test::new("copying_refused").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let mut dee = t.person(&s, "dee").await;
    let (place, room) = dee.community(&t, true).await;
    for p in [&mut ada, &mut bo, &mut cy] {
        p.act("join_in", json!({"place": place})).await;
    }
    ada.act("block", json!({"who": cy.key()})).await;
    let post = bo.say(bo.key(), "from bo").await;
    let copy = ada.make("copy", json!({"thing": post, "place": room})).await;
    dee.open("place", json!({"place": room})).await;
    let (_, m) = cy.open("place", json!({"place": room})).await;
    assert!(!m.to_string().contains("from bo"), "{m}");
    // Live as well.
    let other = ada.make("copy", json!({"thing": post, "place": room})).await;
    dee.find("the copy", |m| m["thing"] == json!(other)).await;
    ada.act("change", json!({"thing": copy, "text": "changed"})).await;
    dee.find("the change", |m| m["thing"] == json!(copy)).await;
    cy.settle().await;
    assert!(!cy.log.iter().any(|m| m.to_string().contains(&other.to_string()) || m.to_string().contains("changed")));
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn whoever_wrote_it_refuses_too() {
    let t = Test::new("copying_wrote").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let mut dee = t.person(&s, "dee").await;
    let (place, room) = dee.community(&t, true).await;
    for p in [&mut bo, &mut cy] {
        p.act("join_in", json!({"place": place})).await;
    }
    ada.act("block", json!({"who": cy.key()})).await;
    let post = ada.say(ada.key(), "from ada").await;
    dee.open("place", json!({"place": room})).await;
    let (n, _) = cy.open("place", json!({"place": room})).await;
    let copy = bo.make("copy", json!({"thing": post, "place": room})).await;
    dee.find("the copy", |m| m["thing"] == json!(copy)).await;
    cy.settle().await;
    assert!(!cy.log.iter().any(|m| m.to_string().contains(&copy.to_string())));
    let (_, m) = cy.open("place", json!({"place": room, "count": 20})).await;
    assert!(!m.to_string().contains("from ada"), "{m}");
    // Once it says something else, that's between bo and them.
    bo.act("change", json!({"thing": copy, "text": "from bo"})).await;
    let m = cy.find("bo's words", |m| m["view"] == n && m.to_string().contains("from bo")).await;
    assert_eq!(m["rows"][0][2]["item"]["author"], json!(bo.key()), "{m}");
    s.stop().await;
}
