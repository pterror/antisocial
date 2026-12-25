//! What the apps need besides messages: what goes along with a thing, and the lists of a place's own.

mod common;
use common::*;

#[tokio::test(flavor = "multi_thread")]
async fn what_goes_along_with_a_thing_does() {
    let t = Test::new("along").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let label = ada.make("add_label", json!({"place": room, "name": "question"})).await;
    let post = bo.say(room, "how?").await;
    ada.open("place", json!({"place": room})).await;
    bo.open("place", json!({"place": room})).await;

    bo.act("label_it", json!({"thing": post, "labels": [label]})).await;
    let m = ada.find("the label", |m| m["thing"] == json!(post) && m.get("is").is_some()).await;
    assert_eq!(m["is"], json!({"labeled": [{"label": label}]}));
    let (_, m) = ada.open("labeled", json!({"place": room, "label": label})).await;
    assert_eq!(row(&m, post)["item"]["is"]["labeled"], json!([{"label": label}]), "{m}");
    bo.act("label_it", json!({"thing": post, "labels": []})).await;
    let m = ada.find("that it's gone", |m| m["thing"] == json!(post) && m.get("is").is_some()).await;
    assert_eq!(m["is"], json!({"labeled": null}));

    // Who keeps something where is told to nobody else.
    let list = ada.make("create_list", json!({"name": "saved"})).await;
    ada.act("put", json!({"thing": post, "place": list, "shares": false})).await;
    // Being in a list of one's own is a new right, so the view may be answered again instead.
    let kept = json!([{"what": "kept", "place": list}]);
    ada.find("that it's kept", |m| m["mine"] == json!(post) && m["marks"] == kept || m["rows"].is_array() && row(m, post)["item"]["mine"] == kept).await;
    ada.act("put", json!({"thing": post, "place": ada.key(), "shares": false})).await;
    bo.find("that it was reposted", |m| m["thing"] == json!(post) && m["counts"]["repost"] == 1).await;
    assert!(!bo.log.iter().any(|m| m.to_string().contains(&list.to_string())));
    let (_, m) = ada.open("lists", json!({"person": ada.key(), "thing": post})).await;
    assert_eq!(row(&m, list)["has"], true, "{m}");
    bo.act("change", json!({"thing": post, "text": "how so?"})).await;
    let m = ada.find("the edit", |m| m["thing"] == json!(post) && m.pointer("/is/said").is_some()).await;
    assert!(m["is"]["said"]["edited_at"].is_string(), "{m}");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_places_lists_follow() {
    let t = Test::new("lists").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let post = ada.say(room, "hello").await;

    let (n, _) = bo.open("threads", json!({"place": room})).await;
    let thread = ada.make("start_thread", json!({"on": post, "name": "more", "text": "well"})).await;
    let m = bo.find("the thread", |m| m["view"] == n && m.to_string().contains(&thread.to_string())).await;
    assert_eq!(row(&m, thread)["on"], json!(post), "{m}");

    let (n, _) = bo.open("pins", json!({"place": room})).await;
    ada.act("pin", json!({"place": room, "thing": post})).await;
    let m = bo.find("the pin", |m| m["view"] == n && !m["rows"].as_array().unwrap().is_empty()).await;
    assert_eq!(row(&m, post)["item"]["is"]["said"]["body"], "hello");

    let role = ada.make("create_role", json!({"place": place, "name": "swimmers", "rank": 4})).await;
    let poll = ada.make("open_poll", json!({"place": place, "question": "like?", "options": ["swimming"]})).await;
    let (_, m) = ada.open("poll", json!({"poll": poll})).await;
    let answer = ids(&m)[0];
    ada.act("include", json!({"group": role, "who": answer, "stand": "chose"})).await;
    let (n, _) = bo.open("welcome", json!({"place": place})).await;
    ada.act("ask_newcomers", json!({"place": place, "poll": poll})).await;
    let m = bo.find("the question", |m| m["view"] == n && m.to_string().contains(&answer.to_string())).await;
    let asks = &m["rows"][0][2]["asks"][0];
    assert_eq!((&asks["poll"], &asks["options"][0]["roles"]), (&json!(poll), &json!([role])), "{m}");
    let (_, m) = bo.open("roles", json!({"place": place})).await;
    assert_eq!(row(&m, role)["includes"], json!([{"stand": "chose", "who": answer}]), "{m}");

    // Each of the rest answers.
    for (view, args) in [
        ("emojis", json!({"places": [place]})),
        ("labels", json!({"place": room})),
        ("follows", json!({"person": ada.key(), "they": false})),
        ("epochs", json!({"place": room})),
        ("feed_of", json!({"list": room})),
    ] {
        let (_, m) = bo.open(view, args).await;
        assert!(m["rows"].is_array(), "{m}");
    }
    ada.act("make_invite", json!({"place": place, "code": "x"})).await;
    let (n, m) = ada.open("invites", json!({"place": place})).await;
    assert_eq!(m["rows"][0][2]["state"], "open");
    ada.act("pause_invites", json!({"place": place})).await;
    ada.find("that they're paused", |m| m["view"] == n && m["rows"][0][2]["state"] == "paused").await;
    let (n, _) = ada.open("banned", json!({"place": place})).await;
    ada.act("send_away", json!({"place": place, "person": bo.key(), "ban": true})).await;
    ada.find("who is out", |m| m["view"] == n && !m["rows"].as_array().unwrap().is_empty()).await;
    s.stop().await;
}
