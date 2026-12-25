//! What sites with lists of many people's things ask for, and that it follows along.

mod common;
use common::*;

async fn picture(t: &Test, c: &mut Client, kind: &str) -> Uuid {
    let hash = if kind == "image" { "ab" } else { "cd" };
    t.run(format!("insert into file values ('\\x{hash}', 3, '{kind}/x', 3) on conflict do nothing")).await;
    c.make("add_media", json!({"file": hash})).await
}

/// One attachment may be for only some of those who see what it's attached to.
#[tokio::test(flavor = "multi_thread")]
async fn an_attachment_with_rules_of_its_own_is_shown_to_whom_it_is_for() {
    let t = Test::new("lists_attached").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let (place, room) = ada.community(&t, true).await;
    for c in [&mut bo, &mut cy] {
        c.act("join_in", json!({"place": place})).await;
        c.open("place", json!({"place": room})).await;
        c.open("place", json!({"place": room, "has": ["image"]})).await;
    }
    let (all, some) = (picture(&t, &mut ada, "video").await, picture(&t, &mut ada, "image").await);
    for c in [ada.key(), bo.key()] {
        ada.act("allow", json!({"thing": some, "act": "see", "stand": "self", "who": c})).await;
    }
    ada.act("allow", json!({"thing": some, "act": "see", "stand": "anyone", "yes": false})).await;
    let post = ada.make("say", json!({"place": room, "text": "two of them", "with": [all, some]})).await;

    let parts = |m: &Value| -> Vec<Value> { m.as_array().into_iter().flatten().map(|p| p["thing"].clone()).collect() };
    // Live: without it for everyone, and then with it for whoever may see it.
    let m = cy.find("the post", |m| m["thing"] == json!(post) && m.get("in").is_some()).await;
    assert_eq!((parts(&m["item"]["parts"]), &m["item"]["has"]), (vec![json!(all)], &json!(["file", "video"])), "{m}");
    let m = bo.find("the post with it", |m| m["thing"] == json!(post) && m.get("parts").is_some()).await;
    assert_eq!((parts(&m["parts"]), &m["has"]), (vec![json!(all), json!(some)], &json!(["file", "image", "video"])), "{m}");
    assert_eq!(m["parts"][1]["item"]["is"]["media"]["type"], "image/x", "{m}");
    // For the view of only pictures it's one, for him.
    bo.find("the post among pictures", |m| m["view"] == 2 && m["rows"].as_array().is_some_and(|r| r.iter().any(|r| r[2]["thing"] == json!(post)))).await;
    let mut late = cy.who.connect(&s).await;
    for (c, right) in [(&mut late, vec![json!(all)]), (&mut bo, vec![json!(all), json!(some)])] {
        let (_, m) = c.open("place", json!({"place": room})).await;
        assert_eq!(parts(&m["rows"][0][2]["item"]["parts"]), right, "{m}");
        let (_, m) = c.open("place", json!({"place": room, "has": ["image"]})).await;
        assert_eq!(m["rows"].as_array().unwrap().len(), right.len() - 1, "{m}");
    }
    // It changes for him, as the rest does.
    ada.act("describe_media", json!({"thing": some, "alt": "a frog"})).await;
    bo.find("what it shows", |m| m["thing"] == json!(some) && m["is"]["media"]["alt"] == "a frog").await;

    // It's for others now.
    ada.act("allow", json!({"thing": some, "act": "see", "stand": "self", "who": cy.key()})).await;
    cy.find("the post with it", |m| m["rows"].to_string().contains(&some.to_string())).await;
    ada.act("no_rule", json!({"thing": some, "act": "see", "stand": "self", "who": bo.key()})).await;
    let without = |r: &Value| r[2]["thing"] == json!(post) && parts(&r[2]["item"]["parts"]) == [json!(all)];
    bo.find("the post without it", |m| m["rows"].as_array().is_some_and(|r| r.iter().any(without))).await;
    assert!(!cy.log.iter().take_while(|m| !m["rows"].to_string().contains(&some.to_string())).any(|m| m.to_string().contains(&some.to_string())));
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_view_of_what_has_something_follows_along_and_so_do_counts() {
    let t = Test::new("lists_has").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    bo.act("follow", json!({"place": ada.key()})).await;
    let (all, _) = bo.open("place", json!({"place": ada.key()})).await;
    let mut other = bo.who.connect(&s).await;
    let (links, m) = other.open("place", json!({"place": ada.key(), "has": ["link|image"]})).await;
    assert_eq!((all, links, &m["rows"]), (1, 1, &json!([])));
    other.open("feed", json!({"has": ["link"]})).await;
    let (counts, m) = bo.open("counts", json!({"places": [ada.key()]})).await;
    assert_eq!(m["rows"][0][2], json!({"place": ada.key(), "n": 0, "about": false, "of": []}), "{m}");

    ada.say(ada.key(), "only words").await;
    let link = ada.say(ada.key(), "https://example.org").await;
    let m = other.find("the first", |m| m.get("in").is_some()).await;
    assert_eq!((&m["thing"], &m["item"]["has"]), (&json!(link), &json!(["link"])), "{m}");
    bo.find("two of them", |m| m["view"] == counts && m["rows"][0][2]["n"] == 2 && m["rows"][0][2]["of"] == json!([[["link"], 1]])).await;
    // It becomes one, and no longer is one.
    let post = ada.say(ada.key(), "words").await;
    ada.act("change", json!({"thing": post, "text": "see https://example.net"})).await;
    other.find("one more", |m| m["in"] == json!(ada.key()) && m["thing"] == json!(post) && m["item"]["has"] == json!(["link"])).await;
    bo.find("that it has one", |m| m["thing"] == json!(post) && m["has"] == json!(["link"])).await;
    ada.act("change", json!({"thing": link, "text": "nothing"})).await;
    other.find("one less", |m| m["in"] == json!(ada.key()) && m["thing"] == json!(link) && m["item"].get("has").is_none()).await;
    bo.find("that it has none", |m| m["thing"] == json!(link) && m["has"] == json!([])).await;
    let (_, m) = bo.open("feed", json!({"has": ["link"]})).await;
    assert_eq!((m["rows"].as_array().unwrap().len(), &m["rows"][0][2]["thing"]), (1, &json!(post)), "{m}");

    // A story among what was found says that it is one.
    let story = ada.make("say", json!({"place": ada.key(), "text": "a story", "quiet": true, "until": "2999-01-01T00:00:00Z"})).await;
    for (view, args) in [("search", json!({"words": "story"})), ("search_in", json!({"places": [ada.key()], "words": "story"}))] {
        let (_, m) = bo.open(view, args).await;
        let r = &m["rows"][0][2];
        assert_eq!((&r["thing"], &r["quiet"]), (&json!(story), &json!(true)), "{m}");
        assert!(r["until"].as_str().unwrap().starts_with("2999"), "{m}");
    }
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn who_people_are_comes_with_what_they_say() {
    let t = Test::new("lists_people").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.act("take_handle", json!({"name": "bobo", "thing": bo.key()})).await;
    bo.act("set_detail", json!({"thing": bo.key(), "label": "pronouns", "value": "they"})).await;
    bo.say(room, "hello").await;
    let (_, m) = ada.open("place", json!({"place": room})).await;
    let me = bo.who.key;
    let of = |m: &Value, here: bool| m["people"].as_array().unwrap().iter().find(|p| p["person"] == json!(me) && p.get("place").is_some() == here).cloned();
    let p = of(&m, false).unwrap();
    assert_eq!((&p["handle"], &p["details"]), (&json!("bobo"), &json!([{"label": "pronouns", "value": "they"}])), "{m}");
    let (members, m) = ada.open("members", json!({"place": place})).await;
    let row = |m: &Value| m["rows"].as_array().into_iter().flatten().map(|r| r[2].clone()).find(|r| r["person"] == json!(me));
    let r = row(&m).unwrap();
    assert_eq!((&r["handle"], &r["moderates"]), (&json!("bobo"), &json!(false)), "{m}");

    // A flair in the place, the handle and the pronouns, as they change.
    let has = |m: &Value, k: &str, v: &str| {
        m.get("view").is_none() && m["people"].as_array().is_some_and(|p| p.iter().any(|p| p["person"] == json!(me) && p[k].to_string().contains(v)))
    };
    bo.act("set_detail_here", json!({"place": place, "label": "flair", "value": "tree frogs"})).await;
    ada.find("the flair", |m| has(m, "details", "tree frogs")).await;
    ada.find("the flair in the list", |m| m["view"] == members && row(m).is_some_and(|r| r["details"].to_string().contains("tree frogs"))).await;
    bo.act("take_handle", json!({"name": "bo_the_frog", "thing": bo.key()})).await;
    ada.find("the handle", |m| has(m, "handle", "bo_the_frog")).await;
    bo.act("set_detail", json!({"thing": bo.key(), "label": "pronouns", "value": "she"})).await;
    ada.find("the pronouns", |m| has(m, "details", "she") && has(m, "details", "tree frogs")).await;
    let role = ada.make("create_role", json!({"place": place, "name": "keepers", "rank": 5, "acts": ["moderate"]})).await;
    ada.act("give_role", json!({"role": role, "person": bo.key()})).await;
    ada.find("that they moderate", |m| m["view"] == members && row(m).is_some_and(|r| r["moderates"] == true)).await;
    s.stop().await;
}

/// The first answer is worked out as it's asked for, and the next ones come from what's kept, without anybody choosing it.
#[tokio::test(flavor = "multi_thread")]
async fn a_place_can_be_ranked_without_anybody_having_chosen_that() {
    let t = Test::new("lists_ranked").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let first = ada.say(room, "one").await;
    let second = ada.say(room, "two").await;
    bo.act("like", json!({"thing": first})).await;
    let (n, m) = bo.open("ranked", json!({"place": room, "ranking": "liked"})).await;
    let order = |m: &Value| m["rows"].as_array().unwrap().iter().map(|r| r[2]["thing"].clone()).collect::<Vec<_>>();
    assert_eq!(order(&m), [json!(first), json!(second)], "{m}");
    for c in [&mut ada, &mut bo] {
        c.act("like", json!({"thing": second})).await;
    }
    bo.find("the other first", |m| m["view"] == n && m["order"] == json!([second, first])).await;
    while !t.one::<bool>("select below is null and asked is not null from ranks_by").await {
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_open_search_hears_of_what_says_the_words_now() {
    let t = Test::new("open_search").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let page = ada.make("create_channel", json!({"place": place, "name": "page", "style": "page"})).await;
    let post = ada.say(page, "nothing yet").await;
    let (n, m) = bo.open("search_in", json!({"places": [place], "words": "heron"})).await;
    assert!(ids(&m).is_empty(), "{m}");
    ada.act("change", json!({"thing": post, "text": "a heron"})).await;
    let m = bo.find("the page", |m| m["view"] == n).await;
    assert_eq!(ids(&m), [post], "{m}");
    let new = ada.say(room, "another heron").await;
    let m = bo.find("the new one", |m| m["view"] == n).await;
    assert_eq!(ids(&m), [new], "{m}");

    // And of pages that are only pointed at from here.
    let (elsewhere, _) = ada.community(&t, true).await;
    let theirs = ada.make("create_channel", json!({"place": elsewhere, "name": "theirs", "style": "page"})).await;
    let (n, m) = bo.open("pages", json!({"place": place, "styles": ["page"], "pointed": true})).await;
    assert_eq!(ids(&m), [page], "{m}");
    ada.act("put", json!({"thing": theirs, "place": page, "shares": false})).await;
    let m = bo.find("what's pointed at", |m| m["view"] == n).await;
    assert_eq!((ids(&m), &row(&m, theirs)["pointed"][0]["place"]), (vec![theirs], &json!(page)), "{m}");
    s.stop().await;
}
