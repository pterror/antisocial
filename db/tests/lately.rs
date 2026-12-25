//! What a site for short posts needs: what's talked about, the best of what's found, people, and private pages.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

fn args(
    me: i64,
    words: Option<&'static str>,
    has: Vec<&'static str>,
    by: &'static str,
) -> Vec<Arg> {
    vec![
        Id(me),
        words.map_or(NoText, Text),
        NoId,
        NoId,
        NoId,
        Count(9),
        Texts(has),
        NoId,
        NoTime,
        NoTime,
        Text(by),
        Count(100),
    ]
}

#[sqlx::test(migrations = "./migrations")]
async fn words_that_are_new_are_trends(db: PgPool) {
    let w = World::new(db);
    let mut people = vec![];
    for n in 0..6 {
        let p = w.person(&format!("p{n}")).await;
        w.say(p, p, "good morning everyone").await;
        w.say(p, p, "tea again").await;
        people.push(p);
    }
    w.run("update thing set made_at = made_at - interval '2 days'")
        .await;
    for p in &people[..4] {
        w.say(*p, *p, "good morning, an eclipse").await;
    }
    // One person alone makes none, and what the asker can't see isn't told.
    for _ in 0..9 {
        w.say(people[5], people[5], "buy zorb").await;
    }
    for p in &people[..2] {
        w.act(*p, "go_private", json!({})).await;
    }
    for p in &people[..2] {
        w.say(*p, *p, "a secret").await;
    }
    let since: String = w
        .one("select to_jsonb(now() - interval '1 day')")
        .await
        .as_str()
        .unwrap()
        .to_owned();
    let since: &'static str = since.leak();
    let ask = async |me: i64| {
        w.ask(TRENDING, vec![Id(me), Time(since), Count(9), Count(1000)])
            .await
    };
    let got = ask(people[2]).await;
    let words: Vec<&str> = got.iter().map(|r| r["word"].as_str().unwrap()).collect();
    assert!(words.contains(&"eclipse"), "{got:?}");
    for not in ["morning", "tea", "zorb", "secret"] {
        assert!(!words.contains(&not), "{not}: {got:?}");
    }
    assert_eq!(got[0]["people"], 2);
}

#[sqlx::test(migrations = "./migrations")]
async fn the_best_and_people_are_found(db: PgPool) {
    let w = World::new(db);
    let [a, b, c, d] = [
        w.person("ada frog").await,
        w.person("bo frog").await,
        w.person("cy").await,
        w.person("dee").await,
    ];
    let first = w.say(a, a, "a frog").await;
    let second = w.say(a, a, "a frog http://pond.example").await;
    let third = w.say(a, a, "no frog").await;
    for p in [b, c] {
        w.act(p, "like", json!({"thing": first})).await;
    }
    w.act(b, "like", json!({"thing": second})).await;
    let found = async |a| ids(&w.ask(SEARCH, a).await, "thing");
    assert_eq!(
        found(args(d, Some("frog"), vec![], "popular")).await[..3],
        [first, second, third]
    );
    assert_eq!(
        found(args(d, Some("frog"), vec!["link"], "popular")).await,
        [second]
    );
    // Only people, by how many follow them; the newest otherwise.
    for p in [b, c, d] {
        w.act(p, "follow", json!({"place": a})).await;
    }
    w.act(c, "follow", json!({"place": b})).await;
    assert_eq!(
        found(args(d, Some("frog"), vec!["person"], "followed")).await,
        [a, b]
    );
    let mut newest = args(d, Some("fro"), vec!["person"], "");
    newest.truncate(10);
    assert_eq!(found(newest).await, [b, a]);
    let mut all = args(d, None, vec!["person"], "followed");
    all[5] = Count(2);
    assert_eq!(found(all).await, [a, b]);
    // Somebody without a name for it finds nothing by a ranking there isn't.
    assert_eq!(
        found(args(d, Some("frog"), vec!["person"], "none")).await,
        [b, a]
    );

    // Whom those that one follows follow, before others.
    let e = w.person("eve").await;
    for p in [a, d] {
        w.act(p, "follow", json!({"place": e})).await;
    }
    let whom = async |me: i64| {
        w.ask(WHOM_TO_FOLLOW, vec![Id(me), Count(9), Count(1000)])
            .await
    };
    let got = whom(c).await;
    assert_eq!(ids(&got, "thing"), [e], "{got:?}");
    assert_eq!(
        (&got[0]["known"], &got[0]["followed_by"]),
        (&json!(1), &json!([a]))
    );
    // To somebody new, whoever is followed; not themselves, not those they mute.
    let new = w.person("new").await;
    w.act(new, "mute", json!({"who": b})).await;
    assert_eq!(ids(&whom(new).await, "thing"), [a, e]);
}

#[sqlx::test(migrations = "./migrations")]
async fn letting_somebody_follow_asks_nothing_of_them(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let page = async |me: i64, who: i64| w.ask(PERSON, vec![Id(me), Id(who), NoId]).await.remove(0);
    let requests = async |me: i64| w.ask(REQUESTS, vec![Id(me)]).await;
    let told = async |me: i64| {
        w.one(format!(
            "select coalesce(jsonb_agg(why order by id), '[]') from notice where person = {me} and actor = {a}"
        ))
        .await
    };
    w.act(b, "follow", json!({"place": a})).await;
    let p = page(b, a).await;
    assert_eq!((&p["private"], &p["posts"]), (&json!(false), &Value::Null));
    assert!(p["joined"].is_string());
    let post = w.say(a, a, "one").await;
    w.act(a, "go_private", json!({})).await;
    let p = page(b, a).await;
    assert_eq!((&p["private"], &p["posts"]), (&json!(true), &json!(1)));
    assert!(w.may(b, "see", post).await && !w.may(c, "see", post).await);

    w.act(c, "follow", json!({"place": a})).await;
    assert_eq!(requests(a).await[0]["what"], "follow");
    w.act(a, "approve", json!({"person": c, "friend": false}))
        .await;
    assert!(w.may(c, "see", post).await);
    for p in [a, b, c] {
        assert_eq!(requests(p).await, [] as [Value; 0]);
    }
    assert_eq!(
        (told(b).await, told(c).await),
        (json!([]), json!(["let_in"]))
    );
    let p = page(c, a).await;
    assert_eq!(p["approved_me"], false);
    assert_eq!(page(a, c).await["i_let_in"], true);

    // Asking one of them to be friends is another matter, and what was let in stays so.
    w.act(a, "approve", json!({"person": c})).await;
    assert_eq!(requests(c).await[0]["what"], "friend");
    w.act(a, "approve", json!({"person": c, "friend": false}))
        .await;
    assert_eq!(requests(c).await[0]["what"], "friend");
    w.act(c, "approve", json!({"person": a})).await;
    assert_eq!(page(a, c).await["friends"], true);
    w.act(a, "drop_follower", json!({"person": b})).await;
    assert!(!w.may(b, "see", post).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn whoever_is_reposted_is_told(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, room) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    let post = w.say(a, a, "one").await;
    let notices = async || w.ask(NOTICES, vec![Id(a), NoTime, Count(9)]).await;
    w.act(
        b,
        "put",
        json!({"thing": post, "place": b, "shares": false}),
    )
    .await;
    let got = notices().await;
    assert_eq!(
        (
            &got[0]["why"],
            &got[0]["actor"],
            &got[0]["about"],
            &got[0]["page"]
        ),
        (&json!("repost"), &json!(b), &json!(post), &json!(true)),
        "{got:?}"
    );
    w.act(b, "take_out", json!({"thing": post, "place": b}))
        .await;
    assert_eq!(notices().await, [] as [Value; 0]);
    let said = w.say(a, room, "two").await;
    w.act(b, "like", json!({"thing": said})).await;
    let got = notices().await;
    assert_eq!((got.len(), &got[0]["page"]), (1, &json!(false)), "{got:?}");
    // What's on a page is counted as it comes and goes.
    let count = async |p: i64| {
        w.one(format!(
            "select coalesce((select n + points from amount_in where place = {p}), 0)"
        ))
        .await
    };
    assert_eq!((count(a).await, count(b).await), (json!(1), json!(0)));
    w.act(
        b,
        "put",
        json!({"thing": post, "place": b, "shares": false}),
    )
    .await;
    assert_eq!(count(b).await, 1);
    w.act(a, "remove", json!({"thing": post})).await;
    assert_eq!((count(a).await, count(b).await), (json!(0), json!(0)));
}

#[sqlx::test(migrations = "./migrations")]
async fn a_poll_can_be_older_than_it_is(db: PgPool) {
    let w = World::new(db);
    let a = w.person("a").await;
    let poll = w
        .make(
            a,
            "open_poll",
            json!({"place": a, "question": "?", "options": ["x", "y"], "dated": "2019-05-01T00:00:00Z"}),
        )
        .await;
    assert_eq!(
        w.one(format!(
            "select to_jsonb(extract(year from dated)::int) from thing where id = {poll}"
        ))
        .await,
        2019
    );
}
