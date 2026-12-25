//! What went wrong only now and then, or only for some.

mod common;
use common::*;
use sqlx::PgPool;

const SEARCH: &str = include_str!("../queries/search.sql");
const SEARCH_IN: &str = include_str!("../queries/search_in.sql");

#[sqlx::test(migrations = "./migrations")]
async fn what_is_liked_while_it_is_first_ranked_counts(db: PgPool) {
    let w = World::new(db.clone());
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let (place, channel) = w.community(a, true).await;
    for p in [b, c] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    w.act(a, "rank_by", json!({"place": channel, "ranking": "liked"}))
        .await;
    let post = w.say(a, channel, "liked at once").await;
    let score = || {
        w.one(format!(
            "select max(score) from ranked where thing = {post}"
        ))
    };
    // Another server is ranking it, and has counted nothing yet.
    let mut other = db.begin().await.unwrap();
    sqlx::query("select rank_again()")
        .execute(&mut *other)
        .await
        .unwrap();
    for p in [b, c] {
        w.act(p, "like", json!({"thing": post})).await;
    }
    assert_eq!(score().await, Value::Null);
    other.commit().await.unwrap();
    let before = score().await;
    w.one("select rank_again()").await;
    assert_ne!(score().await, before);
    assert_eq!(w.one("select count(*) from rank_due").await, 0);

    // What's only pointed at from there is looked at twice the first time, and then no more.
    let page = w.say(b, b, "elsewhere").await;
    w.act(
        b,
        "put",
        json!({"thing": page, "place": channel, "shares": false}),
    )
    .await;
    w.one("select rank_again()").await;
    assert_eq!(w.one("select count(*) from rank_due").await, 0);
}

#[sqlx::test(migrations = "./migrations")]
async fn whoever_made_a_channel_leaves_it_there(db: PgPool) {
    let w = World::new(db);
    let [owner, helper, other] = [
        w.person("owner").await,
        w.person("helper").await,
        w.person("other").await,
    ];
    let (place, _) = w.community(owner, true).await;
    for p in [helper, other] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    w.act(
        owner,
        "allow",
        json!({"thing": place, "act": "arrange", "stand": "self", "who": helper}),
    )
    .await;
    let made = w
        .make(
            helper,
            "create_channel",
            json!({"place": place, "name": "mine"}),
        )
        .await;
    let thread = w
        .make(
            helper,
            "start_thread",
            json!({"on": made, "name": "about it"}),
        )
        .await;
    let said = w.say(helper, made, "said there").await;
    let reach = async || {
        let mut may = vec![];
        for (t, act) in [
            (made, "see"),
            (made, "manage"),
            (made, "add"),
            (thread, "manage"),
            (said, "manage"),
        ] {
            let one = w.may(helper, act, t).await;
            let many = w
                .one(format!(
                    "select count(*) from allowed({helper}, '{act}', array[{t}::bigint])"
                ))
                .await;
            assert_eq!(many, json!(one as i64), "{act}");
            may.push(one);
        }
        may
    };
    assert_eq!(reach().await, [true; 5]);
    w.act(
        owner,
        "send_away",
        json!({"place": place, "person": helper, "ban": true}),
    )
    .await;
    // What they said is still theirs to take back.
    let after = reach().await;
    assert_eq!(after[..4], [false; 4]);
    for (act, args) in [
        ("rename", json!({"thing": made, "name": "gone"})),
        ("remove", json!({"thing": made})),
        ("say", json!({"place": made, "text": "still here"})),
        (
            "allow",
            json!({"thing": made, "act": "see", "stand": "self", "who": helper}),
        ),
        ("put", json!({"thing": made, "place": helper})),
    ] {
        assert!(w.try_act(helper, act, args).await.is_err(), "{act}");
    }
    assert!(w.may(other, "see", made).await);
    // Whoever is let back has it again, as before.
    w.act(owner, "let_back", json!({"place": place, "person": helper}))
        .await;
    w.act(helper, "join_in", json!({"place": place})).await;
    assert_eq!(reach().await, [true; 5]);
    w.act(helper, "leave", json!({"place": place})).await;
    assert!(!w.may(helper, "manage", made).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_search_for_pictures_keeps_quiet_about_hidden_ones(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, general) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    w.run("insert into file values ('\\xab', 3, 'image/png', 3)")
        .await;
    let picture = w.make(a, "add_media", json!({"file": "ab"})).await;
    let post = w
        .make(
            a,
            "say",
            json!({"place": general, "text": "look", "with": [picture]}),
        )
        .await;
    let found = async |who: i64, has: &'static str| {
        let mut n = vec![];
        for (sql, at) in [(SEARCH, NoId), (SEARCH_IN, Ids(vec![general]))] {
            let args = match at {
                NoId => vec![Id(who), NoText, NoId, NoId, NoId, Count(9)],
                at => vec![Id(who), NoText, at, NoId, NoId, Count(9)],
            };
            let args = args
                .into_iter()
                .chain([Texts(vec![has]), NoId, NoTime, NoTime]);
            n.push(
                w.ask(sql, args.collect())
                    .await
                    .iter()
                    .filter(|r| r["thing"] == post)
                    .count(),
            );
        }
        n
    };
    assert_eq!(found(b, "image").await, [1, 1]);
    w.act(
        a,
        "allow",
        json!({"thing": picture, "act": "see", "stand": "anyone", "yes": false}),
    )
    .await;
    assert!(w.may(b, "see", post).await && !w.may(b, "see", picture).await);
    for has in ["image", "file"] {
        assert_eq!(found(b, has).await, [0, 0]);
        assert_eq!(found(a, has).await, [1, 1]);
    }
}
