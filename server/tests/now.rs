//! Who is here, what they're doing, and signals that nobody keeps, in one process and across several.

mod common;
use common::*;
use std::process::{Child, Command};

/// Everyone who is somewhere, as the messages say. Goes on until it's them.
async fn until(c: &mut Client, place: Uuid, want: &[Uuid]) {
    let mut there: std::collections::BTreeSet<Uuid> = Default::default();
    let mut want = want.to_vec();
    want.sort();
    // From all that ever came, since what's asked for is a state.
    let mut n = 0;
    // What came up to now may be older than what was just done.
    c.settle_keeping().await;
    loop {
        while n < c.log.len() {
            let m = c.log[n].clone();
            n += 1;
            if m["here"] != json!(place) {
                continue;
            }
            if m["whole"] == true {
                there.clear();
            }
            there.extend(m["join"].as_array().into_iter().flatten().map(|p| key(&p["person"])));
            m["left"].as_array().into_iter().flatten().for_each(|p| {
                there.remove(&key(p));
            });
        }
        if there.iter().copied().eq(want.iter().copied()) {
            return;
        }
        let seen = c.log.len();
        c.find(&format!("{want:?} to be there, not {there:?}"), |m| m["here"] == json!(place)).await;
        assert!(c.log.len() >= seen);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn people_see_each_other_come_type_and_go() {
    let t = Test::new("now").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let mut cy = t.person(&s, "cy").await;
    let (a, b) = (ada.key(), bo.key());
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    ada.open("here", json!({"place": room})).await;
    until(&mut ada, room, &[a]).await;
    let (n, _) = bo.open("here", json!({"place": room})).await;
    until(&mut ada, room, &[a, b]).await;
    until(&mut bo, room, &[a, b]).await;
    let came = ada.log.iter().rfind(|m| m["here"] == json!(room)).unwrap().clone();
    assert_eq!((&came["join"][0]["name"], &came["join"][0]["doing"]), (&json!("bo"), &json!("here")), "{came}");

    // Signals go to those who are there, and to nobody else, from those who are there, and only from them.
    let before: i64 = t.one("select sum(n_tup_ins + n_tup_upd + n_tup_del)::bigint from pg_stat_user_tables where relname not in ('connection', 'here', 'acting', 'done', 'setting')").await;
    cy.send(json!({"now": room, "what": "typing", "value": true})).await;
    cy.settle().await;
    for x in 0..50 {
        bo.send(json!({"now": room, "what": "cursor", "value": [x, 2 * x]})).await;
    }
    bo.send(json!({"now": room, "what": "typing", "value": true})).await;
    let m = ada.find("the typing", |m| m["now"] == json!(room) && m.to_string().contains("typing")).await;
    assert!(m["says"].as_array().unwrap().iter().all(|s| s[0] == json!(bo.key()) && s[1] == json!(bo.connection)), "{m}");
    // The last of each is what counts, however many there were.
    let cursors: Vec<Value> = ada
        .log
        .iter()
        .filter(|m| m.get("now").is_some())
        .flat_map(|m| m["says"].as_array().unwrap().clone())
        .filter(|s| s[2] == "cursor")
        .map(|s| s[3].clone())
        .collect();
    assert_eq!(cursors.last(), Some(&json!([49, 98])));
    assert!(!cy.log.iter().any(|m| m.get("now").is_some() || m.get("here").is_some()));
    let after: i64 = t.one("select sum(n_tup_ins + n_tup_upd + n_tup_del)::bigint from pg_stat_user_tables where relname not in ('connection', 'here', 'acting', 'done', 'setting')").await;
    assert_eq!(before, after, "none of it was written down");

    // With two connections one is there until the last goes, and does what the busiest of them does.
    let mut other = bo.who.connect(&s).await;
    other.open("here", json!({"place": room})).await;
    bo.send(json!({"close": n})).await;
    bo.settle().await;
    ada.settle().await;
    until(&mut ada, room, &[a, b]).await;
    other.send(json!({"doing": "away"})).await;
    ada.find("that they're away", |m| m["here"] == json!(room) && m["join"][0]["doing"] == "away").await;
    drop(other);
    until(&mut ada, room, &[a]).await;

    // Around at all, for those who may be told.
    let (_, m) = ada.open("people", json!({"people": [bo.key(), cy.key()]})).await;
    assert_eq!(m["rows"].as_array().unwrap().len(), 2, "{m}");
    for who in [b, cy.key()] {
        ada.find("them around", |m| m["around"][0]["person"] == json!(who)).await;
    }
    let (cy_key, cy_who) = (cy.key(), cy.who.clone());
    drop(cy);
    ada.find("that cy left", |m| m["away"] == json!([cy_key])).await;
    let mut cy = cy_who.connect(&s).await;
    ada.find("cy again", |m| m["around"][0]["person"] == json!(cy_key)).await;

    // Someone who doesn't want to be seen isn't, from that moment.
    cy.act("allow", json!({"thing": cy_key, "act": "notice", "stand": "anyone", "reach": "itself", "yes": false})).await;
    ada.find("that cy can't be seen", |m| m["away"] == json!([cy_key])).await;
    bo.open("here", json!({"place": room})).await;
    until(&mut ada, room, &[a, b]).await;
    bo.act("allow", json!({"thing": bo.key(), "act": "notice", "stand": "anyone", "reach": "itself", "yes": false})).await;
    until(&mut ada, room, &[a]).await;
    s.stop().await;
    let left: i64 = t.one("select count(*) from connection").await;
    assert_eq!(left, 0);
}

struct Nats(Child, String);
impl Nats {
    fn start(port: u16) -> Nats {
        let c = Command::new("nats-server")
            .args(["-a", "127.0.0.1", "-p", &port.to_string()])
            .stderr(std::process::Stdio::null())
            .spawn()
            .expect("nats-server is in the dev shell");
        Nats(c, format!("nats://127.0.0.1:{port}"))
    }
}
impl Drop for Nats {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn several_servers_are_as_one() {
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let nats = Nats::start(port);
    let t = Test::new("several").await;
    let mut config = t.config();
    config.nats = Some(nats.1.clone());
    config.sweep_every = std::time::Duration::from_millis(300);
    let start = async || {
        let mut tries = 0;
        loop {
            match world_server::start(config.clone()).await {
                Ok(s) => return s,
                Err(e) if tries == 50 => panic!("{e}"),
                Err(_) => tries += 1,
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    };
    let (one, two) = (start().await, start().await);
    let mut ada = t.person(&one, "ada").await;
    let mut bo = t.person(&two, "bo").await;
    let (a, b) = (ada.key(), bo.key());
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let mut here = 0;
    for c in [&mut ada, &mut bo] {
        c.open("place", json!({"place": room})).await;
        here = c.open("here", json!({"place": room})).await.0;
    }
    until(&mut ada, room, &[a, b]).await;
    until(&mut bo, room, &[a, b]).await;
    ada.say(room, "over there?").await;
    assert_eq!(bo.find("it", |m| m["in"] == json!(room)).await["item"]["is"]["said"]["body"], "over there?");
    bo.send(json!({"now": room, "what": "typing", "value": 1})).await;
    ada.find("the typing", |m| m["now"] == json!(room)).await;

    // What only those who are here now may do, whichever server they are at.
    let chest = ada.make("create_channel", json!({"place": place, "name": "for those here"})).await;
    ada.act("allow", json!({"thing": chest, "act": "see", "stand": "anyone", "yes": false})).await;
    ada.act("allow", json!({"thing": chest, "act": "see", "stand": "here", "who": room, "weight": 1})).await;
    let (n, _) = bo.open("place", json!({"place": chest})).await;
    bo.send(json!({"close": here})).await;
    bo.find("that it's closed to them", |m| m["view"] == n && m.get("refused").is_some()).await;
    until(&mut ada, room, &[a]).await;
    bo.open("here", json!({"place": room})).await;
    until(&mut ada, room, &[a, b]).await;

    // One without the others' means of talking may not join.
    let mut alone = t.config();
    alone.nats = None;
    assert!(world_server::start(alone).await.is_err());

    // One that dies takes its people along, and they come back at the other.
    two.abandon();
    assert!(bo.closed().await);
    until(&mut ada, room, &[a]).await;
    let mut bo = bo.who.connect(&one).await;
    let (_, m) = bo.open("place", json!({"place": room})).await;
    assert_eq!(m["rows"].as_array().unwrap().len(), 1);
    bo.open("here", json!({"place": room})).await;
    until(&mut ada, room, &[a, b]).await;
    one.stop().await;
}
