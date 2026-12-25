//! What happens somewhere, as those who have it open see it.

mod common;
use common::*;

#[tokio::test(flavor = "multi_thread")]
async fn a_change_reaches_those_who_have_it_open_as_what_it_is() {
    let t = Test::new("reaches").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let first = ada.say(room, "is anyone here").await;

    let (_, m) = bo.open("place", json!({"place": room})).await;
    assert_eq!(ids(&m), [first]);
    let item = &row(&m, first)["item"];
    assert_eq!(item["is"]["said"]["body"], "is anyone here");
    assert_eq!(item["author"], json!(ada.key()));
    assert!(m["people"].as_array().unwrap().iter().any(|p| p["person"] == json!(ada.key()) && p["name"] == "ada"), "{m}");

    // Something new comes whole.
    let second = ada.make("say", json!({"place": room, "text": "hello?", "reply_to": first, "mentions": [bo.key()]})).await;
    // What was in the answer already may come once more.
    let m = bo.find("the message", |m| m["in"] == json!(room) && m["thing"] == json!(second)).await;
    assert_eq!(m["item"]["is"]["said"]["body"], "hello?");
    let refers = m["item"]["refers"].as_array().unwrap();
    assert!(refers.contains(&json!({"how": "reply", "to": first})), "{m}");
    assert!(refers.contains(&json!({"how": "mention", "to": bo.key()})), "{m}");

    // What changes comes as only that.
    ada.act("change", json!({"thing": second, "text": "hello!"})).await;
    let m = bo.find("the edit", |m| m["thing"] == json!(second) && m.get("is").is_some()).await;
    assert_eq!(m["is"], json!({"said": {"body": "hello!"}}));
    assert!(m.get("counts").is_none());

    let (_, _) = ada.open("place", json!({"place": room})).await;
    bo.act("like", json!({"thing": first})).await;
    let m = ada.find("the like", |m| m["thing"] == json!(first) && m.get("counts").is_some()).await;
    assert_eq!(m["counts"]["liked"], 1);
    bo.find("mine", |m| m["mine"] == json!(first) && m["marks"][0]["what"] == "liked").await;
    assert!(!ada.settle().await.iter().any(|m| m.get("mine").is_some()), "nobody is told whose like it is this way");

    // No act lets people change their own name: `rename` needs `write`, which nobody has over a person.
    t.run(format!("update named set name = 'ada l' where thing = {}", t.id(ada.key()).await)).await;
    let m = bo.find("the name", |m| m.get("people").is_some() && m.get("view").is_none()).await;
    assert_eq!(m["people"][0]["name"], "ada l");

    ada.act("remove", json!({"thing": second})).await;
    bo.find("that it's gone", |m| m["gone"] == json!(second) || m["out"] == json!(room)).await;

    // Those who don't have it open hear nothing.
    let mut cy = t.person(&s, "cy").await;
    ada.say(room, "still here").await;
    bo.find("the message", |m| m["in"] == json!(room)).await;
    assert_eq!(cy.settle().await, Vec::<Value>::new());

    // No number of this database's gets out.
    for m in ada.log.iter().chain(&bo.log) {
        no_ids(m);
    }
    s.stop().await;
}

fn no_ids(v: &Value) {
    match v {
        Value::Object(o) => {
            for (k, v) in o {
                if matches!(&**k, "thing" | "place" | "author" | "actor" | "to" | "person" | "who" | "target" | "picture" | "reply_to" | "of") {
                    assert!(!v.is_number(), "{k}: {v}");
                }
                no_ids(v);
            }
        }
        Value::Array(a) => a.iter().for_each(no_ids),
        _ => {}
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn someone_appears_as_what_they_choose_to_be_in_a_place() {
    let t = Test::new("profiles").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    let (_, elsewhere) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    ada.say(room, "it's me").await;
    ada.say(elsewhere, "it's me").await;
    let (_, m) = bo.open("place", json!({"place": room})).await;
    assert_eq!(m["people"][0]["name"], "ada");

    let fox = ada.make("create_profile", json!({"name": "the fox"})).await;
    ada.act("appear_as", json!({"profile": fox, "place": room})).await;
    let is = |m: &Value, name: &str| {
        m.get("view").is_none() && m["people"].as_array().is_some_and(|p| p.iter().any(|p| p["person"] == json!(ada_key(m)) && p["name"] == name))
    };
    fn ada_key(m: &Value) -> Uuid {
        key(&m["people"][0]["person"])
    }
    let m = bo.find("the fox", |m| is(m, "the fox")).await;
    let entry = m["people"].as_array().unwrap().iter().find(|p| p["name"] == "the fox").unwrap();
    assert_eq!((&entry["person"], &entry["place"], &entry["profile"]), (&json!(ada.key()), &json!(room), &json!(fox)));
    ada.act("rename", json!({"thing": fox, "name": "the red fox"})).await;
    bo.find("the fox's new name", |m| is(m, "the red fox")).await;

    // Their own name is theirs to change.
    ada.act("rename", json!({"thing": ada.key(), "name": "ada l."})).await;
    bo.find("their new name", |m| is(m, "ada l.")).await;

    // Only there.
    let (_, m) = bo.open("place", json!({"place": elsewhere})).await;
    assert!(!m["people"].to_string().contains("fox"), "{m}");
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn everyone_can_open_what_they_have_at_once() {
    let t = Test::new("at_once").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (_, room) = ada.community(&t, true).await;
    let mut took = vec![];
    // Every arrival in "here" is news, and what's being read at that moment isn't to be read again for each.
    for views in [["place", "place", "unread", "my_places"], ["place", "here", "unread", "my_places"]] {
        let mut all = vec![];
        for _ in 0..200 {
            all.push(ada.who.connect(&s).await);
        }
        let at = std::time::Instant::now();
        for c in &mut all {
            for (n, view) in views.iter().enumerate() {
                let args = [json!({"place": room}), json!({"place": room}), json!({"places": [room]}), json!({})][n].take();
                c.send(json!({"open": n, "view": view, "args": args})).await;
            }
        }
        for c in &mut all {
            for n in 0..4 {
                c.find("an answer", |m| m["view"] == n).await;
            }
        }
        took.push(at.elapsed());
    }
    assert!(took[1] < took[0] * 5, "{took:?}");
    s.stop().await;
}
