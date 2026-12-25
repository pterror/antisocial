//! What's counted, told, ranked, put off, written together, and sent as files.

mod common;
use base64::Engine;
use common::*;
use yrs::types::Attrs;
use yrs::types::text::YChange;
use yrs::updates::decoder::Decode;
use yrs::{Any, Assoc, Doc, GetString, IndexedSequence, Map, Out, ReadTxn, StateVector, Text, Transact, TransactionMut, Update};

#[tokio::test(flavor = "multi_thread")]
async fn what_is_new_is_told() {
    let t = Test::new("new").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    ada.say(room, "one").await;
    ada.say(room, "two").await;
    let (n, m) = bo.open("unread", json!({"places": [room]})).await;
    assert_eq!((m["rows"][0][2]["n"].as_i64(), m["rows"][0][2]["mentions"].as_i64()), (Some(2), Some(0)), "{m}");

    // After that the client counts: it hears that there's something, and whom it mentions, not what it says.
    let third = ada.make("say", json!({"place": room, "text": "three, bo", "mentions": [bo.key()]})).await;
    let m = bo.find("that there's more", |m| m["new"] == json!(room)).await;
    assert_eq!((&m["thing"], &m["refers"][0]["to"]), (&json!(third), &json!(bo.key())));
    assert!(!bo.log.iter().any(|m| m.to_string().contains("three, bo")));
    bo.act("read_to", json!({"place": room, "pos": m["pos"]})).await;
    let m = bo.find("that it's read", |m| m["view"] == n).await;
    assert_eq!(m["rows"][0][2]["n"], 0, "{m}");

    // What's told to one, and a feed of what one follows.
    let (n, m) = bo.open("notices", json!({})).await;
    assert_eq!((&m["rows"][0][2]["why"], &m["rows"][0][2]["actor"]), (&json!("mention"), &json!(ada.key())), "{m}");
    ada.make("say", json!({"place": room, "text": "bo?", "mentions": [bo.key()]})).await;
    bo.find("another", |m| m["view"] == n && m["rows"].as_array().unwrap().len() == 1).await;
    let (n, m) = bo.open("feed", json!({})).await;
    assert_eq!(m["places"], json!([bo.key()]));
    bo.act("follow", json!({"place": ada.key()})).await;
    bo.find("the feed with ada in it", |m| m["view"] == n && m["places"].as_array().unwrap().contains(&json!(ada.key()))).await;
    let post = ada.say(ada.key(), "on my page").await;
    assert_eq!(bo.find("the post", |m| m["in"] == json!(ada.key())).await["thing"], json!(post));
    s.stop().await;
}

/// Somebody's import can take longer than anyone would wait for a server that doesn't start.
#[tokio::test(flavor = "multi_thread")]
async fn a_server_starts_once_what_was_open_has_ended() {
    let t = Test::new("open_before").await;
    let mut open = t.db.begin().await.unwrap();
    sqlx::query("create table imported (n int)").execute(&mut *open).await.unwrap();
    let starting = tokio::spawn(world_server::start(t.config()));
    tokio::time::sleep(std::time::Duration::from_secs(32)).await;
    assert!(!starting.is_finished());
    open.commit().await.unwrap();
    starting.await.unwrap().unwrap().stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn what_waits_for_a_time_happens_then() {
    let t = Test::new("time").await;
    let mut config = t.config();
    config.rank_every = std::time::Duration::from_millis(50);
    let s = world_server::start(config).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.open("place", json!({"place": room})).await;

    let at: String = t.one("select (now() + interval '600 milliseconds')::text").await;
    ada.act("do_later", json!({"at": at, "act": "say", "args": {"place": room, "text": "surprise"}})).await;
    let m = bo.find("it", |m| m["in"] == json!(room)).await;
    assert_eq!(m["item"]["is"]["said"]["body"], "surprise");
    assert!(t.one::<bool>(format!("select now() >= '{at}'")).await);

    // Something that's there for a while only.
    let until: String = t.one("select (now() + interval '600 milliseconds')::text").await;
    let brief = ada.make("say", json!({"place": room, "text": "brief", "until": until})).await;
    bo.find("it", |m| m["thing"] == json!(brief) && m.get("in").is_some()).await;
    // It has an end of its own, so what they may see is worked out again when that comes.
    bo.find("that it's over", |m| m["whole"] == true && !m["rows"].as_array().unwrap().is_empty() && !ids(m).contains(&brief)).await;
    assert!(t.one::<bool>(format!("select now() >= '{until}'")).await);

    // When this happens, do that: here, answer whoever comes.
    ada.act("when_then", json!({"place": place, "what": "member", "act": "say", "args": {"place": room, "text": "welcome, {name}"}})).await;
    let mut cy = t.person(&s, "cy").await;
    cy.act("join_in", json!({"place": place})).await;
    let m = bo.find("the welcome", |m| m["in"] == json!(room)).await;
    assert_eq!(m["item"]["is"]["said"]["body"], "welcome, cy");

    // Best first, as scores change.
    t.run(format!("insert into ranks_by (place, ranking) select {}, name from ranking limit 1", t.id(room).await)).await;
    let ranking: String = t.one("select ranking from ranks_by").await;
    let (a, b) = (ada.say(room, "a").await, ada.say(room, "b").await);
    let (n, _) = bo.open("ranked", json!({"place": room, "ranking": ranking})).await;
    for c in [&mut ada, &mut cy] {
        c.act("like", json!({"thing": a})).await;
    }
    bo.find("the liked one first", |m| m["view"] == n && (m["order"][0] == json!(a) || m["rows"][0][0] == json!(a) && ids(m).contains(&b))).await;
    s.stop().await;
}

/// What a client does: a document of its own, which it changes and sends the changes of.
struct Pen {
    doc: Doc,
}
impl Pen {
    fn text(&self) -> String {
        self.doc.get_or_insert_text("body").get_string(&self.doc.transact())
    }
    fn take(&self, edit: &Value) {
        let b = base64::prelude::BASE64_STANDARD.decode(edit.as_str().unwrap()).unwrap();
        self.doc.transact_mut().apply_update(Update::decode_v1(&b).unwrap()).unwrap();
    }
    fn write(&self, at: u32, words: &str) -> String {
        let text = self.doc.get_or_insert_text("body");
        self.change(|t| text.insert(t, at, words))
    }
    fn change(&self, how: impl FnOnce(&mut TransactionMut)) -> String {
        let before: StateVector = self.doc.transact().state_vector();
        how(&mut self.doc.transact_mut());
        base64::prelude::BASE64_STANDARD.encode(self.doc.transact().encode_diff_v1(&before))
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn text_is_written_together() {
    let t = Test::new("text").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    let page = ada.say(room, "the end").await;
    assert_eq!(bo.try_act("merge", json!({"thing": page})).await["code"], "AN403");
    ada.act("allow", json!({"thing": page, "act": "write", "stand": "member", "who": place})).await;

    let mut cs = [ada, bo];
    let pens = [Pen { doc: Doc::new() }, Pen { doc: Doc::new() }];
    for (c, pen) in cs.iter_mut().zip(&pens) {
        c.act("merge", json!({"thing": page})).await;
        let (_, m) = c.open("text", json!({"thing": page})).await;
        m["rows"].as_array().unwrap().iter().for_each(|r| pen.take(&r[2]["edit"]));
        assert_eq!(pen.text(), "the end");
        c.open("place", json!({"place": room})).await;
    }
    // Both write at once, at both ends, without waiting for each other.
    let mut asked = [vec![], vec![]];
    for n in 0..30 {
        for i in 0..2 {
            let at = if i == 0 { 0 } else { pens[i].text().chars().count() as u32 };
            let edit = pens[i].write(at, &format!("[{i}:{n}]"));
            asked[i].push(cs[i].ask("merge", json!({"thing": page, "edit": edit})).await);
        }
    }
    for (c, asked) in cs.iter_mut().zip(&asked) {
        for r in asked {
            let m = c.answer(*r).await;
            assert!(m.get("done").is_some(), "{m}");
        }
    }
    for (c, pen) in cs.iter_mut().zip(&pens) {
        c.settle_into(|m| {
            if m["text"] == json!(page) {
                pen.take(&m["edit"]);
            }
        })
        .await;
    }
    assert_eq!(pens[0].text(), pens[1].text());
    // It's written down a while after the last edit.
    let id = t.id(page).await;
    let said = async || t.one::<String>(format!("select body from said where thing = {id}")).await;
    for _ in 0..100 {
        if said().await == pens[0].text() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let words = said().await;
    assert_eq!(words, pens[0].text());
    assert!(t.one::<i64>(format!("select count(*) from said_edit where thing = {id}")).await < 60, "one took the place of many");
    assert!((0..30).all(|n| words.contains(&format!("[0:{n}]")) && words.contains(&format!("[1:{n}]"))) && words.contains("the end"), "{words}");

    // An act that knows nothing of this is taken in as an edit too.
    let [mut ada, mut bo] = cs;
    ada.act("change", json!({"thing": page, "text": "all new"})).await;
    let edit = pens[1].write(0, "bo: ");
    bo.act("merge", json!({"thing": page, "edit": edit})).await;
    for (c, pen) in [&mut ada, &mut bo].into_iter().zip(&pens) {
        c.settle_into(|m| {
            if m["text"] == json!(page) {
                pen.take(&m["edit"]);
            }
        })
        .await;
    }
    assert_eq!((pens[0].text(), pens[0].text().contains("bo: "), pens[0].text().contains("all new")), (pens[1].text(), true, true));
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_is_sent_in_pieces_and_seen_by_those_who_may() {
    use sha2::{Digest, Sha256};
    let t = Test::new("files").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    let (_, closed) = ada.community(&t, false).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.open("place", json!({"place": room})).await;

    let bytes: Vec<u8> = (0..300_000u32).map(|n| (n * 7 % 251) as u8).collect();
    let hash: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    let http = reqwest::Client::new();
    let at = |path: &str| format!("http://{}{path}", s.addr);
    let declared = json!({"hash": hash, "size": bytes.len(), "type": "image/png"});
    assert_eq!(http.post(at("/files")).json(&declared).send().await.unwrap().status(), 401);
    let r: Value = http.post(at("/files")).bearer_auth(&ada.who.token).json(&declared).send().await.unwrap().json().await.unwrap();
    assert_eq!(r, json!({"size": bytes.len(), "arrived": 0}));

    // It's seen as something that's on its way before the bytes are here.
    let picture = ada.make("add_media", json!({"file": hash, "width": 20, "height": 10})).await;
    let post = ada.make("say", json!({"place": room, "text": "look", "with": [picture]})).await;
    let m = bo.find("the post", |m| m["thing"] == json!(post)).await;
    let media = &m["item"]["parts"][0]["item"]["is"]["media"];
    assert_eq!((&media["width"], &media["size"], &media["arrived"]), (&json!(20), &json!(bytes.len()), &json!(0)), "{m}");

    let send = async |from: usize, to: usize| {
        let r = http
            .patch(at(&format!("/files/{hash}")))
            .bearer_auth(&ada.who.token)
            .header("upload-offset", from)
            .body(bytes[from..to].to_vec())
            .send()
            .await
            .unwrap();
        (r.status().as_u16(), r.headers()["upload-offset"].to_str().unwrap().parse::<usize>().unwrap())
    };
    assert_eq!(send(0, 100_000).await, (204, 100_000));
    assert_eq!(send(0, 100_000).await, (409, 100_000), "it says where to go on");
    assert_eq!(send(100_000, 300_000).await, (204, 300_000));
    bo.find("that it's here", |m| m["thing"] == json!(picture) && m.pointer("/is/media/arrived") == Some(&json!(bytes.len()))).await;

    let get = |token: &str, thing: Uuid| http.get(at(&format!("/media/{thing}"))).bearer_auth(token);
    let r = get(&bo.who.token, picture).send().await.unwrap();
    assert_eq!(
        (r.status().as_u16(), r.headers()["content-type"].to_str().unwrap(), r.headers()["x-content-type-options"].to_str().unwrap()),
        (200, "image/png", "nosniff")
    );
    assert_eq!(r.bytes().await.unwrap()[..], bytes[..]);
    let r = get(&bo.who.token, picture).header("range", "bytes=10-19").send().await.unwrap();
    assert_eq!(r.status(), 206);
    assert_eq!(r.bytes().await.unwrap()[..], bytes[10..20]);
    // The same bytes elsewhere are another thing.
    let hidden = ada.make("add_media", json!({"file": hash})).await;
    ada.make("say", json!({"place": closed, "text": "private", "with": [hidden]})).await;
    ada.settle().await;
    let mut cy = t.person(&s, "cy").await;
    cy.settle().await;
    assert_eq!(get(&cy.who.token, hidden).send().await.unwrap().status(), 404);

    // Bytes that aren't what they were said to be are thrown away.
    let other = json!({"hash": "0".repeat(64), "size": 3, "type": "text/plain"});
    http.post(at("/files")).bearer_auth(&ada.who.token).json(&other).send().await.unwrap();
    let r = http.patch(at(&format!("/files/{}", "0".repeat(64)))).bearer_auth(&ada.who.token).header("upload-offset", 0).body("abc").send().await.unwrap();
    assert_eq!(r.status(), 422);
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_long_text_costs_what_its_edits_are_long() {
    let t = Test::new("long_text").await;
    let mut config = t.config();
    config.text_every = std::time::Duration::from_millis(200);
    let s = world_server::start(config.clone()).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let (_, room) = ada.community(&t, true).await;
    let page = ada.make("create_channel", json!({"place": room, "name": "page", "style": "page"})).await;
    let n = ada.begin_open("text", json!({"page": page}), Value::Null).await;
    ada.find("that nothing is written yet", |m| m["view"] == n && m["refused"]["code"] == "AN404").await;
    let text = ada.make("say", json!({"place": page, "text": "", "quiet": true})).await;
    ada.act("refer_to", json!({"thing": page, "target": text, "how": "text"})).await;
    let id = t.id(text).await;

    let pen = Pen { doc: Doc::new() };
    let away = pen.write(0, "[written while away]");
    let first = pen.write(20, &"many words ".repeat(20_000));
    let first = {
        let all = pen.doc.transact().encode_diff_v1(&StateVector::default());
        assert!(!first.is_empty());
        base64::prelude::BASE64_STANDARD.encode(all)
    };
    ada.act("merge", json!({"thing": text, "edit": first})).await;
    // One who left now has this.
    let gone = Pen { doc: Doc::new() };
    gone.take(&json!(first));

    // Written down again and again, but not at each edit.
    // What this server's connections wrote, since others use this Postgres too. They say how much about once a second.
    let wal = async || {
        tokio::time::sleep(std::time::Duration::from_millis(1100)).await;
        t.one::<i64>("select sum(w.wal_bytes)::int8 from pg_stat_activity a, pg_stat_get_backend_wal(a.pid) w where a.datname = current_database()").await
    };
    let before = wal().await;
    for n in 0..100 {
        ada.act("merge", json!({"thing": text, "edit": pen.write(0, &format!("{n} "))})).await;
    }
    let spent = wal().await - before;
    assert!(spent > 100 * 30, "{spent}");
    assert!(spent < 100 * 220_000 / 4, "{spent} bytes in the log for a hundred edits of a few");
    let settled = async || {
        for _ in 0..200 {
            if !t.one::<bool>(format!("select exists (select 1 from text_due where thing = {id})")).await {
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        panic!("it was never written down");
    };
    settled().await;
    assert_eq!(t.one::<String>(format!("select body from said where thing = {id}")).await, pen.text());

    // What somebody wrote who was away for long is still merged, though the edits they knew are gone by now.
    ada.act("merge", json!({"thing": text, "edit": gone.write(3, "LATE")})).await;
    let (_, m) = ada.open("text", json!({"page": page})).await;
    assert_eq!(m["text"], json!(text));
    let all = Pen { doc: Doc::new() };
    m["rows"].as_array().unwrap().iter().for_each(|r| all.take(&r[2]["edit"]));
    assert!(all.text().contains("LATE") && all.text().len() == pen.text().len() + 4 && !away.is_empty());

    // A server that dies before it's written down leaves that to the next.
    s.abandon();
    config.text_every = std::time::Duration::from_secs(3600);
    let s = world_server::start(config).await.unwrap();
    settled().await;
    assert_eq!(t.one::<String>(format!("select body from said where thing = {id}")).await, all.text());
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn pages_are_listed_and_searched_at_any_depth() {
    let t = Test::new("pages").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let book = ada.make("create_list", json!({"name": "notes"})).await;
    let mut pages = vec![];
    let mut place = book;
    for name in ["top", "middle", "low"] {
        place = ada.make("create_channel", json!({"place": place, "name": name, "style": "page"})).await;
        pages.push(place);
    }
    let words = ada.make("say", json!({"place": place, "text": "x ".repeat(400) + "a frog in the reeds", "quiet": true})).await;
    let (n, m) = ada.open("pages", json!({"place": book, "styles": ["page"]})).await;
    assert_eq!(ids(&m), pages);
    assert_eq!((&row(&m, pages[2])["place"], &row(&m, pages[2])["item"]["is"]["named"]["name"]), (&json!(pages[1]), &json!("low")));

    // One more, as deep as it goes, and one that moves with all in it.
    let new = ada.make("create_channel", json!({"place": place, "name": "lowest", "style": "page"})).await;
    let m = ada.find("the new page", |m| m["view"] == n && row(m, new).is_object()).await;
    assert_eq!(row(&m, new)["place"], json!(place));
    ada.act("rename", json!({"thing": new, "name": "deep"})).await;
    ada.find("its name", |m| m.to_string().contains("\"deep\"")).await;

    let (_, m) = ada.open("search_in", json!({"places": [book], "words": "the ree"})).await;
    assert_eq!(ids(&m), [words]);
    let r = row(&m, words);
    assert_eq!((&r["place"], &r["cut"]), (&json!(place), &json!(true)));
    assert!(r["excerpt"].as_str().unwrap().contains("the\u{3} \u{2}reeds\u{3}"), "{r}");
    assert!(r["item"]["is"]["said"]["body"].as_str().unwrap().len() < 400, "{r}");
    ada.act("remove", json!({"thing": pages[1]})).await;
    ada.find("what's left", |m| m["view"] == n && m["gone"].as_array().is_some_and(|g| g.len() == 3)).await;
    s.stop().await;
}

/// Where line breaks are and what's said of them later, as the notes site keeps it: by the ids that Yjs gave them.
fn breaks(pen: &Pen) -> Vec<(String, Value)> {
    let (text, later) = (pen.doc.get_or_insert_text("body"), pen.doc.get_or_insert_map("blocks"));
    let t = pen.doc.transact();
    let mut at = 0;
    let mut all = vec![];
    for d in text.diff(&t, YChange::identity) {
        let Out::Any(Any::String(s)) = &d.insert else {
            at += 1;
            continue;
        };
        for (i, c) in s.char_indices().filter(|(_, c)| *c == '\n') {
            let id = *text.sticky_index(&t, at + (i + c.len_utf8() - 1) as u32, Assoc::After).unwrap().id().unwrap();
            let said = later.get(&t, &format!("{}:{} type", id.client, id.clock)).map_or(Value::Null, |v| json!(v.to_string(&t)));
            let marks = d.attributes.iter().flat_map(|a| a.iter()).map(|(k, v)| (k.to_string(), json!(v.to_string()))).collect::<serde_json::Map<_, _>>();
            all.push((format!("{}:{}", id.client, id.clock), json!([said, marks])));
        }
        at += s.len() as u32;
    }
    all
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn what_rests_on_ids_in_a_text_outlasts_its_history() {
    let t = Test::new("text_ids").await;
    let mut config = t.config();
    config.text_every = std::time::Duration::from_millis(100);
    config.text_rate = 1e9;
    let s = world_server::start(config).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let page = ada.say(ada.key(), "").await;
    let id = t.id(page).await;
    let mark = |k: &str, v: &str| Attrs::from([(k.into(), v.into())]);

    let pen = Pen { doc: Doc::new() };
    let (text, later) = (pen.doc.get_or_insert_text("body"), pen.doc.get_or_insert_map("blocks"));
    // A title, a list whose second item is moved to a slot after the first, and an open thread's mark.
    let first = pen.change(|t| {
        text.insert(t, 0, "title");
        for (n, line) in ["one", "two", "three"].iter().enumerate() {
            let end = text.len(t);
            text.insert_with_attributes(t, end, "\n", mark("type", ["list", "list", "todo"][n]));
            text.insert_with_attributes(t, end + 1, line, Attrs::new());
        }
        text.insert_embed(t, 9, Any::from_json(r#"{"slot": "s1"}"#).unwrap());
        text.format(t, 0, 5, mark("thread", "abc"));
    });
    let ids = breaks(&pen);
    assert_eq!(ids.len(), 3);
    let said = pen.change(|t| {
        later.insert(t, format!("{} type", ids[1].0), "quote");
        later.insert(t, format!("{} at", ids[1].0), "s1");
    });
    for e in [first, said] {
        ada.act("merge", json!({"thing": page, "edit": e})).await;
    }
    // Bo leaves with this.
    let bo = Pen { doc: Doc::new() };
    let all = async |ada: &mut Client| {
        let (_, m) = ada.open("text", json!({"thing": page})).await;
        let p = Pen { doc: Doc::new() };
        m["rows"].as_array().unwrap().iter().for_each(|r| p.take(&r[2]["edit"]));
        (p, m["rows"].as_array().unwrap().len())
    };
    let b = all(&mut ada).await.0.doc.transact().encode_diff_v1(&StateVector::default());
    bo.take(&json!(base64::prelude::BASE64_STANDARD.encode(b)));
    assert_eq!(breaks(&bo), breaks(&pen));
    let thread = text.sticky_index(&pen.doc.transact(), 2, Assoc::After).unwrap();

    // Much is written and taken out again, a break among it, until one edit stands for all.
    for n in 0..40 {
        let e = pen.change(|t| {
            text.insert(t, 0, &format!("{n} is a long way "));
            if n % 3 > 0 {
                text.remove_range(t, 2, 9);
            }
        });
        ada.act("merge", json!({"thing": page, "edit": e})).await;
        if n % 10 == 9 {
            tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        }
    }
    let three = text.get_string(&pen.doc.transact()).find("\nthree").unwrap() as u32 + 1;
    let e = pen.change(|t| text.remove_range(t, three, 1));
    ada.act("merge", json!({"thing": page, "edit": e})).await;
    for _ in 0..200 {
        if !t.one::<bool>(format!("select exists (select 1 from text_due where thing = {id})")).await {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    let (new, n) = all(&mut ada).await;
    // Those since the last that stands for all before it, which depends on how fast they came.
    assert!(n < 25, "{n} edits are kept of over forty");
    assert_eq!(breaks(&new), breaks(&pen));
    assert_eq!(breaks(&new)[..], [ids[0].clone(), (ids[1].0.clone(), json!(["quote", {"type": "list"}]))]);
    let where_ = |p: &Pen| thread.get_offset(&p.doc.transact()).unwrap().index;
    assert_eq!((where_(&new), &new.text()[where_(&new) as usize..][..3]), (where_(&pen), "tle"));

    // Bo, who saw none of that, writes at a place, says something of a break, and of the one that's gone by now.
    let (btext, blater) = (bo.doc.get_or_insert_text("body"), bo.doc.get_or_insert_map("blocks"));
    let late = bo.change(|t| {
        let at = btext.get_string(t).find("two").unwrap() as u32 + 1;
        btext.insert(t, at, "late ");
        blater.insert(t, format!("{} type", ids[0].0), "code");
        blater.insert(t, format!("{} type", ids[2].0), "code");
        btext.format(t, 0, 5, mark("bold", "yes"));
    });
    ada.act("merge", json!({"thing": page, "edit": late})).await;
    let (new, _) = all(&mut ada).await;
    pen.take(&json!(late));
    assert_eq!((new.text(), breaks(&new)), (pen.text(), breaks(&pen)));
    assert_eq!(breaks(&new)[0].1[0], "code");
    assert!(new.text().contains("one\nlate two") && new.text().contains("title"), "{}", new.text());
    // And what he has himself is the same once he has theirs.
    let has = bo.doc.transact().state_vector();
    let rest = new.doc.transact().encode_diff_v1(&has);
    bo.take(&json!(base64::prelude::BASE64_STANDARD.encode(rest)));
    assert_eq!((bo.text(), breaks(&bo)), (new.text(), breaks(&new)));

    // An act that only knows of words leaves alone what isn't words, and the ids of what it doesn't change.
    ada.act("change", json!({"thing": page, "text": new.text().replace("late two", "late 2")})).await;
    ada.act("merge", json!({"thing": page})).await;
    let (now, _) = all(&mut ada).await;
    assert!(now.text().ends_with("one\nlate 2three"), "{}", now.text());
    assert_eq!(breaks(&now), breaks(&new));
    let slots = |p: &Pen| {
        p.doc.get_or_insert_text("body").diff(&p.doc.transact(), YChange::identity).iter().filter(|d| !matches!(d.insert, Out::Any(Any::String(_)))).count()
    };
    assert_eq!((slots(&new), slots(&now)), (1, 1));
    s.stop().await;
}

/// The log brings a commit before others can see it, which is long enough to matter when the machine is busy. Here that's
/// drawn out by a standby that never answers, which every commit in the cluster then waits for: so it's run by itself.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "makes every commit in the cluster wait"]
async fn what_is_due_is_done_however_late_it_can_be_seen() {
    let t = Test::new("seen_late").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let (_, room) = ada.community(&t, true).await;
    let (_, _) = ada.open("place", json!({"place": room})).await;
    ada.settle().await;
    let (me, place) = (t.id(ada.key()).await, t.id(room).await);
    t.run("alter system set synchronous_standby_names = 'nobody'").await;
    t.run("select pg_reload_conf()").await;
    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
    let db = t.db.clone();
    let put_off = tokio::spawn(async move {
        let sql = format!("insert into later (at, person, act, args) values (now(), {me}, 'say', jsonb_build_object('place', {place}, 'text', 'at last'))");
        let _ = sqlx::raw_sql(sqlx::AssertSqlSafe(sql)).execute(&db).await;
    });
    // It's in the log by now, and can't be seen.
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    t.run("alter system reset synchronous_standby_names").await;
    t.run("select pg_reload_conf()").await;
    put_off.await.unwrap();
    ada.find("what was put off", |m| m.to_string().contains("at last")).await;
    s.stop().await;
}
