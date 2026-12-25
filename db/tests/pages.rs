//! What a site for notes needs: pages in pages, search as it's typed, and text that costs what an edit is long.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

async fn page(w: &World, who: i64, place: i64, name: &str) -> i64 {
    w.make(
        who,
        "create_channel",
        json!({"place": place, "name": name, "style": "page"}),
    )
    .await
}
fn things(rows: &[Value]) -> Vec<i64> {
    rows.iter().map(|r| r["thing"].as_i64().unwrap()).collect()
}
fn ask_in(me: i64, words: &'static str, places: Vec<i64>) -> Vec<Arg> {
    vec![
        Id(me),
        Text(words),
        Ids(places),
        NoId,
        NoId,
        Count(9),
        Texts(vec![]),
        NoId,
        NoTime,
        NoTime,
    ]
}

#[sqlx::test(migrations = "./migrations")]
async fn a_page_is_found_however_deep_it_is(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let book = w.make(a, "create_list", json!({"name": "notes"})).await;
    let top = page(&w, a, book, "top").await;
    let mid = page(&w, a, top, "middle").await;
    let low = page(&w, a, mid, "low").await;
    let other = page(&w, a, book, "other").await;
    let words = w
        .make(
            a,
            "say",
            json!({"place": low, "text": "a frog in the reeds", "quiet": true}),
        )
        .await;
    let comment = w.say(a, words, "what a froglet").await;

    let find = async |me: i64, words: &'static str, place: i64| {
        things(
            &w.ask(SEARCH_IN, search_args(&w, me, words, place).await)
                .await,
        )
    };
    // By the start of the last word, in the page, all that it's in, and nothing beside it.
    for (place, n) in [(low, 2), (mid, 2), (top, 2), (book, 2), (other, 0)] {
        assert_eq!(find(a, "fro", place).await.len(), n, "{place}");
    }
    assert_eq!(find(a, "in the ree", book).await, [words]);
    assert_eq!(find(a, "fro ree", book).await, [] as [i64; 0]);
    assert_eq!(find(a, "low", book).await, [low]);
    assert_eq!(find(b, "fro", book).await, [] as [i64; 0]);
    assert_eq!(
        find(a, "frog", words).await.len(),
        1,
        "only what's under it, as before"
    );

    let pages = async |me: i64, styles: Vec<&'static str>, after: Arg, n: i32| {
        let styles = if styles.is_empty() {
            NoText
        } else {
            Texts(styles)
        };
        w.ask(PAGES, vec![Id(me), Id(book), styles, after, Count(n)])
            .await
    };
    let all = pages(a, vec!["page"], NoId, 9).await;
    assert_eq!(things(&all), [top, mid, low, other]);
    assert_eq!(all[2]["place"], mid);
    assert_eq!(things(&pages(a, vec!["page"], Id(mid), 1).await), [low]);
    assert!(pages(a, vec!["journal"], NoId, 9).await.is_empty());
    assert!(pages(b, vec!["page"], NoId, 9).await.is_empty());

    // Moved with all that's in it.
    w.act(a, "move", json!({"thing": mid, "from": top, "to": other}))
        .await;
    assert_eq!(find(a, "fro", top).await.len(), 0);
    assert_eq!(find(a, "fro", other).await, [comment, words]);
    assert_eq!(find(a, "fro", book).await.len(), 2);
    // What's under something said moves with that too.
    w.act(a, "move", json!({"thing": words, "from": low, "to": top}))
        .await;
    assert_eq!(find(a, "froglet", low).await.len(), 0);
    assert_eq!(find(a, "froglet", top).await, [comment]);
    w.act(a, "remove", json!({"thing": top})).await;
    assert_eq!(find(a, "fro", book).await.len(), 0);
    assert_eq!(
        w.one("select count(*) from words w where w.places is distinct from reaches(w.thing) and not (w.places @> reaches(w.thing) and w.places <@ reaches(w.thing))").await,
        0
    );
}

/// The places that `search_in` is asked with are all those in them, as the server does.
async fn search_args(w: &World, me: i64, words: &'static str, place: i64) -> Vec<Arg> {
    let within = w
        .one(format!("select array_agg(x) from within(array[{place}]) x"))
        .await;
    ask_in(me, words, serde_json::from_value(within).unwrap())
}

#[sqlx::test(migrations = "./migrations")]
async fn a_long_text_is_found_with_what_it_says_there(db: PgPool) {
    let w = World::new(db);
    let a = w.person("a").await;
    let (_, room) = w.community(a, true).await;
    let long = "reeds and water ".repeat(100) + "a frog sits there " + &"mud and more ".repeat(100);
    w.make(a, "say", json!({"place": room, "text": long})).await;
    w.say(a, room, "short frog").await;
    let rows = w
        .ask(SEARCH_IN, search_args(&w, a, "fro", room).await)
        .await;
    let texts: Vec<&str> = rows
        .iter()
        .map(|r| r["excerpt"].as_str().unwrap())
        .collect();
    assert_eq!(texts[0], "short \u{2}frog\u{3}");
    assert!(texts[1].contains("a \u{2}frog\u{3} sits") && texts[1].len() < 600);
    assert_eq!(rows[0]["body"], "short frog");
    assert_eq!(
        (rows[0]["cut"].clone(), rows[1]["cut"].clone()),
        (json!(false), json!(true))
    );
    assert_eq!(
        rows[1]["body"],
        json!(texts[1].replace(['\u{2}', '\u{3}'], ""))
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn an_edit_costs_what_it_is_long(db: PgPool) {
    let w = World::new(db.clone());
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (_, room) = w.community(a, true).await;
    let text = w.say(a, room, "start").await;
    let edit = async |v: i32, body: Value| {
        w.try_act(
            a,
            "take_edit",
            json!({"thing": text, "version": v, "format": "yjs", "edit": "\\xabcd", "body": body}),
        )
        .await
    };
    let said = async || {
        w.one(format!("select array[body, version::text, (select count(*)::text from history h where h.thing = s.thing), (select count(*)::text from said_edit e where e.thing = s.thing), (select count(*)::text from text_due d where d.thing = s.thing)] from said s where thing = {text}")).await
    };
    for v in 1..=3 {
        edit(v, Value::Null).await.unwrap();
    }
    assert_eq!(edit(3, Value::Null).await, Err("AN409".into()));
    assert_eq!(said().await, json!(["start", "0", "0", "3", "1"]));
    // Settled as of the second, with the third to come.
    w.run(format!(
        "select settle_text({text}, 2, 'two', 'yjs', '\\x0102')"
    ))
    .await;
    assert_eq!(said().await, json!(["two", "2", "1", "2", "1"]));
    assert_eq!(
        w.one(format!("select array_agg(version || whole::text order by version) from said_edit where thing = {text}")).await,
        json!(["2true", "3false"])
    );
    w.run(format!("select settle_text({text}, 3, 'three')"))
        .await;
    assert_eq!(said().await, json!(["three", "3", "1", "2", "0"]));
    // An older one that comes late changes nothing.
    w.run(format!("select settle_text({text}, 2, 'two')")).await;
    assert_eq!(said().await, json!(["three", "3", "1", "2", "0"]));
    // Replaced as a whole, what was there is always kept.
    edit(4, Value::Null).await.unwrap();
    w.act(a, "change", json!({"thing": text, "text": "new"}))
        .await;
    assert_eq!(said().await, json!(["new", "5", "2", "3", "0"]));
    assert_eq!(edit(5, Value::Null).await, Err("AN409".into()));
    edit(6, Value::Null).await.unwrap();

    // The copy goes on from the same edits.
    let copy = w
        .make(a, "copy", json!({"thing": text, "place": room}))
        .await;
    w.finish_copying().await;
    assert_eq!(
        w.one(format!(
            "select count(*) from said_edit x join said_edit y using (version, edit, whole) where x.thing = {text} and y.thing = {copy}"
        ))
        .await,
        4
    );
    assert_eq!(
        w.one(format!(
            "select count(*) from text_due where thing = {copy}"
        ))
        .await,
        1
    );

    // Where words are looked at before they count, they have to come along.
    w.act(
        a,
        "add_filter",
        json!({"place": room, "what": "toad", "spares": null}),
    )
    .await;
    assert_eq!(edit(7, Value::Null).await, Err("AN409".into()));
    assert_eq!(edit(7, json!("a toad")).await, Err("AN403".into()));
    edit(7, json!("a newt")).await.unwrap();
    assert!(!w.may(b, "write", text).await);
}
