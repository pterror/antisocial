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
    // The words come along where the server was still telling of those.
    assert_eq!(m["is"]["labeled"], json!([{"label": label}]));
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

#[tokio::test(flavor = "multi_thread")]
async fn what_a_thing_points_at_is_told_only_to_who_may_see_it() {
    let t = Test::new("pointing").await;
    let s = t.serve().await;
    let (mut ada, mut bo, mut cy) = (t.person(&s, "ada").await, t.person(&s, "bo").await, t.person(&s, "cy").await);
    let (place, room) = ada.community(&t, true).await;
    let (closed, inner) = ada.community(&t, false).await;
    for c in [&mut bo, &mut cy] {
        c.act("join_in", json!({"place": place})).await;
    }
    ada.act("let_in", json!({"place": closed, "person": bo.key()})).await;
    bo.act("join_in", json!({"place": closed})).await;
    let secret = ada.say(inner, "between us").await;
    for c in [&mut bo, &mut cy] {
        c.open("place", json!({"place": room})).await;
    }

    // Live: everyone gets it, and those who may see what it quotes hear what that is.
    let args = json!({"place": room, "text": "as said", "quotes": secret, "mentions": [cy.key()]});
    let post = ada.make("say", args).await;
    let (quote, mention) = (json!({"how": "quote", "to": secret}), json!({"how": "mention", "to": cy.key()}));
    let has = |v: &Value, x: &Value| v.as_array().is_some_and(|a| a.contains(x));
    let m = cy.find("the post", |m| m["in"] == json!(room) && m["thing"] == json!(post)).await;
    assert_eq!(m["item"]["refers"], json!([mention]));
    bo.find("the quote", |m| m["thing"] == json!(post) && has(&m["refers"], &quote)).await;

    // Asked for, likewise.
    for (c, sees) in [(&mut bo, true), (&mut cy, false)] {
        let (_, m) = c.open("thing", json!({"things": [post]})).await;
        let refers = &m["rows"][0][2]["item"]["refers"];
        assert!(has(refers, &mention));
        assert_eq!(has(refers, &quote), sees, "{m}");
        assert_eq!(c.log.iter().any(|m| m.to_string().contains(&secret.to_string())), sees);
    }

    // An event in a place not all may see.
    let args = json!({"place": room, "name": "walk", "starts": "2030-01-01T00:00:00Z", "place_in": inner});
    let event = ada.make("create_event", args).await;
    bo.find("where it is", |m| m["thing"] == json!(event) && m["is"]["event"]["place_in"] == json!(inner)).await;
    let (_, m) = cy.open("thing", json!({"things": [event]})).await;
    assert_eq!(m["rows"][0][2]["item"]["is"]["event"]["place_in"], Value::Null);
}

#[tokio::test(flavor = "multi_thread")]
async fn whoever_went_is_gone_also_when_what_they_gave_stays() {
    let t = Test::new("went").await;
    let s = t.serve().await;
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let unit = ada.make("mint", json!({"name": "leaf"})).await;
    ada.act("issue_it", json!({"unit": unit, "to": bo.key(), "n": 5})).await;
    bo.act("give_it", json!({"unit": unit, "to": ada.key(), "n": 2})).await;
    let b = bo.key();
    ada.open("thing", json!({"things": [b]})).await;
    ada.open("person", json!({"person": b})).await;
    bo.ask("delete_me", json!({})).await;
    ada.find("that they went", |m| m["gone"].as_array().is_some_and(|g| g.contains(&json!(b)))).await;
    let (_, m) = ada.open("thing", json!({"things": [b]})).await;
    assert_eq!(m["rows"], json!([]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_hidden_poll_says_nothing_until_one_has_voted() {
    let t = Test::new("hidden_poll").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let ends = t.one::<String>("select (now() + interval '4 seconds')::text").await;
    let args = json!({"place": ada.key(), "question": "which?", "options": ["tea", "milk"], "hidden": true, "ends": ends});
    let poll = ada.make("open_poll", args).await;
    let (n, m) = cy.open("poll", json!({"poll": poll})).await;
    let tea = m["rows"][0][2]["answer"].clone();
    assert!(m["rows"][0][2]["chosen"].is_null() && m["rows"][0][2]["hidden"] == true, "{m}");
    cy.open("place", json!({"place": ada.key()})).await;
    cy.open("place", json!({"place": poll})).await;
    let (b, _) = bo.open("poll", json!({"poll": poll})).await;
    cy.settle().await;
    let heard = cy.log.len();
    bo.act("choose", json!({"poll": poll, "answers": [tea]})).await;
    bo.find("how it stands", |m| m["view"] == b && m["rows"][0][2]["chosen"] == 1).await;
    cy.settle().await;
    let told: Vec<_> = cy.log[heard..].iter().filter(|m| m.get("done").is_none() && m.get("shown").is_none()).collect();
    assert!(told.is_empty(), "{told:?}");
    // Once it's over, they're told without asking.
    let m = cy.find("the result", |m| m["view"] == n && m["rows"][0][2]["over"] == true).await;
    assert_eq!(m["rows"][0][2]["chosen"], 1, "{m}");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_channel_with_rules_of_its_own_is_still_one_when_it_is_put_somewhere() {
    let t = Test::new("still").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (place, room) = ada.community(&t, true).await;
    let hidden = ada.make("create_channel", json!({"place": place, "name": "hidden"})).await;
    ada.act("allow", json!({"thing": hidden, "act": "see", "stand": "anyone", "yes": false})).await;
    ada.act("allow", json!({"thing": hidden, "act": "see", "stand": "self", "who": ada.key(), "yes": true})).await;
    let (_, m) = ada.open("holds", json!({"place": place})).await;
    assert_eq!(row(&m, hidden)["item"]["has"], json!(["channel"]), "{m}");
    ada.act("put", json!({"thing": hidden, "place": room})).await;
    ada.act("take_out", json!({"thing": hidden, "place": room})).await;
    let heard = ada.settle().await;
    assert!(!heard.iter().any(|m| m["thing"] == json!(hidden) && m["has"] == json!([])), "{heard:#?}");
    s.stop().await;
}
