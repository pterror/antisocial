//! Many at once, a lost connection, another machine, and a server that can't read or doesn't decide.

mod common;
use common::*;
use sqlx::{AssertSqlSafe, ConnectOptions, Connection, Executor, PgPool};
use std::sync::Arc;
use std::time::Duration;
use world_db::queries::*;

#[sqlx::test(migrations = "./migrations")]
async fn an_act_sent_twice_is_done_once(db: PgPool) {
    let w = World::new(db);
    let priya = w.person("priya").await;
    let send = async |request: &str, act: &str, args: Value| {
        sqlx::query_scalar::<_, Option<Value>>("select perform_as($1, $2, $3, $4::uuid)")
            .bind(priya)
            .bind(act)
            .bind(args)
            .bind(uuid::Uuid::parse_str(request).unwrap())
            .fetch_one(&w.db)
            .await
            .map_err(code)
    };
    // Queued while disconnected: a post, a comment on it by the key it was given, and a like.
    let (post, comment) = (
        "0191d5a0-0000-7000-8000-000000000001",
        "0191d5a0-0000-7000-8000-000000000002",
    );
    let queue = [
        (
            "0191d5a0-0000-7000-8000-00000000000a",
            "say",
            json!({"place": priya, "text": "offline", "key": post}),
        ),
        (
            "0191d5a0-0000-7000-8000-00000000000b",
            "say",
            json!({"place": post, "text": "me too", "key": comment, "reply_to": post}),
        ),
        (
            "0191d5a0-0000-7000-8000-00000000000c",
            "like",
            json!({"thing": comment}),
        ),
    ];
    let mut first = vec![];
    for (r, act, args) in queue.clone() {
        first.push(send(r, act, args).await.unwrap());
    }
    for (n, (r, act, args)) in queue.into_iter().enumerate() {
        assert_eq!(send(r, act, args).await.unwrap(), first[n]);
    }
    assert_eq!(w.one("select count(*) from said").await, 2);
    assert_eq!(
        w.one("select sum(n) from tally where what = 'liked'").await,
        1
    );
    // The same thing under another request is told apart from a new one.
    assert_eq!(
        send(
            "0191d5a0-0000-7000-8000-00000000000d",
            "say",
            json!({"place": priya, "text": "x", "key": post})
        )
        .await,
        Err("AN409".into())
    );
}

/// A reader who has seen a position never finds something new below it.
#[sqlx::test(migrations = "./migrations")]
async fn nothing_arrives_in_the_past(db: PgPool) {
    let w = Arc::new(World::new(db));
    let priya = w.person("priya").await;
    let chat = w
        .make(priya, "start_group", json!({"name": "busy", "people": []}))
        .await;
    let writers: Vec<_> = (0..8)
        .map(|_| {
            let w = w.clone();
            tokio::spawn(async move {
                for n in 0..40 {
                    w.say(priya, chat, &n.to_string()).await;
                }
            })
        })
        .collect();
    let (mut upto, mut got) = (0i64, 0usize);
    loop {
        let done = writers.iter().all(|h| h.is_finished());
        let new = ids(
            &w.ask(
                PLACE_FROM,
                vec![Id(priya), Id(chat), Id(upto + 1), Count(1000)],
            )
            .await,
            "pos",
        );
        got += new.len();
        upto = new.last().copied().unwrap_or(upto);
        if done && new.is_empty() {
            break;
        }
    }
    for h in writers {
        h.await.unwrap();
    }
    assert_eq!(got, 320);
}

#[sqlx::test(migrations = "./migrations")]
async fn many_likes_at_once_are_all_counted_and_none_waits(db: PgPool) {
    let w = Arc::new(World::new(db));
    let priya = w.person("priya").await;
    let post = w.say(priya, priya, "popular").await;
    let slow = w.person("slow").await;
    let mut held = w.db.begin().await.unwrap();
    sqlx::query("select perform_as($1, 'like', $2)")
        .bind(slow)
        .bind(json!({"thing": post}))
        .execute(&mut *held)
        .await
        .unwrap();
    let mut people = vec![];
    for n in 0..60 {
        people.push(w.person(&format!("p{n}")).await);
    }
    let likes: Vec<_> = people
        .into_iter()
        .map(|p| {
            let w = w.clone();
            tokio::spawn(async move { w.act(p, "like", json!({"thing": post})).await })
        })
        .collect();
    // While someone else's like still isn't finished.
    for l in likes {
        tokio::time::timeout(Duration::from_secs(5), l)
            .await
            .expect("a like waited for another")
            .unwrap();
    }
    held.commit().await.unwrap();
    assert_eq!(
        w.one(format!("select counts_of({post})->'liked'")).await,
        61
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn changes_come_whole_and_in_order_new_tables_too(db: PgPool) {
    let w = World::new(db);
    let (cook, priya) = (w.person("cook").await, w.person("priya").await);
    let slot = w
        .one("select 'w' || oid from pg_database where datname = current_database()")
        .await;
    let slot = slot.as_str().unwrap().to_owned();
    w.run(format!(
        "select pg_create_logical_replication_slot('{slot}', 'test_decoding')"
    ))
    .await;
    w.maker(cook, "kitchen")
        .await
        .execute(include_str!("../examples/kitchen.sql"))
        .await
        .unwrap();
    w.run("insert into connection (server, person) values ('a', 1)")
        .await;
    w.make(
        priya,
        "kitchen.write_down",
        json!({"place": priya, "name": "soup", "steps": "boil"}),
    )
    .await;
    let changes: Vec<(String, String)> = sqlx::query_as(AssertSqlSafe(format!(
        "select xid::text, data from pg_logical_slot_get_changes('{slot}', null, null, 'include-xids', '0')"
    )))
    .fetch_all(&w.db)
    .await
    .unwrap();
    w.run(format!("select pg_drop_replication_slot('{slot}')"))
        .await;
    let of = |table: &str| {
        changes
            .iter()
            .filter(|c| c.1.starts_with(&format!("table {table}: INSERT")))
            .map(|c| c.0.clone())
            .next_back()
    };
    let act = of("kitchen.recipe").expect("a table made while it ran");
    for table in [
        "public.thing",
        "public.placed",
        "public.named",
        "public.is_a",
    ] {
        assert_eq!(
            of(table),
            Some(act.clone()),
            "{table} in the same transaction"
        );
    }
    assert_eq!(
        of("public.connection"),
        None,
        "who's here isn't written down"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn who_is_here_is_who_is_connected(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let (server, general) = w.community(priya, true).await;
    for p in [tomek, dae] {
        w.act(p, "join_in", json!({"place": server})).await;
    }
    // Priya has two screens: away on one, here on the other.
    w.run(format!(
        "insert into connection (server, person, doing) values ('a', {priya}, 'away'), ('b', {priya}, 'here'), ('a', {dae}, 'here');
         insert into here select id, {general}, person from connection"
    ))
    .await;
    let here = async |who: i64| w.ask(HERE, vec![Id(who), Ids(vec![general])]).await;
    let seen = here(tomek).await;
    assert_eq!(ids(&seen, "person"), [priya, dae]);
    assert_eq!(seen[0]["doing"], "here");
    // Whom one lets know is a rule like any other: Dae is here only to friends.
    w.act(
        dae,
        "no_rule",
        json!({"thing": dae, "act": "notice", "stand": "anyone", "reach": "itself"}),
    )
    .await;
    w.act(
        dae,
        "allow",
        json!({"thing": dae, "act": "notice", "stand": "friend", "who": dae, "reach": "itself"}),
    )
    .await;
    assert_eq!(ids(&here(tomek).await, "person"), [priya]);
    // What's said here is heard by whoever is here.
    let whisper = w.say(priya, priya, "between us in this room").await;
    w.act(
        priya,
        "allow",
        json!({"thing": whisper, "act": "see", "stand": "anyone", "yes": false}),
    )
    .await;
    w.act(
        priya,
        "allow",
        json!({"thing": whisper, "act": "see", "stand": "here", "who": general}),
    )
    .await;
    assert!(w.may(dae, "see", whisper).await && !w.may(tomek, "see", whisper).await);
    w.run("delete from connection where server = 'a'").await;
    assert_eq!(ids(&here(tomek).await, "person"), [priya]);
    assert!(!w.may(dae, "see", whisper).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_text_written_together_takes_edits_one_after_another(db: PgPool) {
    let w = World::new(db);
    let priya = w.person("priya").await;
    let page = w.say(priya, priya, "the lamp").await;
    let edit = |version: i32, body: &'static str| {
        let args = json!({"thing": page, "version": version, "format": "loro", "edit": "\\x01", "body": body});
        w.try_act(priya, "take_edit", args)
    };
    edit(1, "the lamp turns").await.unwrap();
    // Whoever merged against what was there before merges again.
    assert_eq!(edit(1, "a lamp").await, Err("AN409".into()));
    edit(2, "a lamp turns").await.unwrap();
    assert_eq!(
        ids(
            &w.ask(
                SEARCH,
                vec![
                    Id(priya),
                    Text("turns"),
                    NoId,
                    NoId,
                    NoId,
                    Count(5),
                    Texts(vec![]),
                    NoId,
                    NoTime,
                    NoTime
                ]
            )
            .await,
            "thing"
        ),
        [page]
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn what_the_server_cannot_read_still_has_a_place(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek] = [w.person("priya").await, w.person("tomek").await];
    let chat = w.make(priya, "converse", json!({"with": [tomek]})).await;
    w.run(format!(
        "insert into epoch_key values ({chat}, 1, {priya}, '\\x01'), ({chat}, 1, {tomek}, '\\x02')"
    ))
    .await;
    let m = w.make(priya, "say", json!({"place": chat})).await;
    w.run(format!(
        "insert into sealed values ({m}, 'said', 1, 'xchacha20poly1305', '\\xdeadbeef')"
    ))
    .await;
    let page = w
        .ask(PLACE, vec![Id(tomek), Id(chat), NoId, Count(5)])
        .await;
    assert_eq!(
        (ids(&page, "thing"), &page[0]["body"]),
        (vec![m], &Value::Null)
    );
    assert_eq!(
        w.ask(UNREAD, vec![Id(tomek), Ids(vec![chat]), NoId]).await[0]["n"],
        1
    );
    w.act(tomek, "like", json!({"thing": m})).await;
    assert_eq!(w.one(format!("select counts_of({m})->'liked'")).await, 1);
    assert_eq!(
        w.one(format!("select count(*) from words where thing = {m}"))
            .await,
        0
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn someone_else_can_decide_for_a_place(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, elsewhere] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("a machine of tomek's").await,
    ];
    let chat = w.make(priya, "converse", json!({"with": [tomek]})).await;
    let before = w.say(priya, chat, "here first").await;
    w.run(format!(
        "insert into decided values ({chat}, {elsewhere}, 'server')"
    ))
    .await;
    for (act, args) in [
        ("say", json!({"place": chat, "text": "x"})),
        ("like", json!({"thing": before})),
        ("change", json!({"thing": before, "text": "x"})),
    ] {
        assert_eq!(
            w.try_act(priya, act, args).await,
            Err("AN307".into()),
            "{act}"
        );
    }
    // Its order comes with what it sends, whatever order that arrives in.
    let (a, b) = (w.thing(tomek).await, w.thing(priya).await);
    w.run(format!("insert into placed (thing, place, actor, pos) values ({b}, {chat}, {priya}, 9000000000000002)")).await;
    w.run(format!("insert into placed (thing, place, actor, pos) values ({a}, {chat}, {tomek}, 9000000000000001)")).await;
    assert_eq!(
        ids(
            &w.ask(PLACE, vec![Id(priya), Id(chat), NoId, Count(5)])
                .await,
            "thing"
        ),
        [b, a, before]
    );
    assert!(
        sqlx::query(AssertSqlSafe(format!(
            "insert into placed (thing, place) values ({tomek}, {chat})"
        )))
        .execute(&w.db)
        .await
        .is_err()
    );
    w.say(priya, priya, "one's own page is still decided here")
        .await;
}

/// A lamp on one machine, bought with money on another: standard two-phase commit, with each machine
/// holding the other's side in the name of a stand-in for it.
#[sqlx::test(migrations = "./migrations")]
async fn an_exchange_across_two_machines_is_both_or_neither(db: PgPool) {
    let here = World::new(db.clone());
    let name = here
        .one("select 'world_b_' || oid from pg_database where datname = current_database()")
        .await
        .as_str()
        .unwrap()
        .to_owned();
    here.run(format!("create database \"{name}\"")).await;
    let options = (*db.connect_options()).clone().database(&name);
    let there = World::new(PgPool::connect_with(options.clone()).await.unwrap());
    world_db::MIGRATIONS.run(&there.db).await.unwrap();
    {
        let (tomek, bank, shops) = (
            here.person("tomek").await,
            here.person("bank").await,
            here.person("the shop's machine").await,
        );
        let coin = here.make(bank, "mint", json!({"name": "coin"})).await;
        here.act(
            bank,
            "issue_it",
            json!({"unit": coin, "to": tomek, "n": 10}),
        )
        .await;
        let (shop, banks) = (
            there.person("shop").await,
            there.person("tomek's machine").await,
        );
        // The same coin and the same lamp, each known on both machines by its key.
        let coin_there = there.thing(banks).await;
        there
            .run(format!(
                "insert into amount values ({banks}, {coin_there}, 0, null)"
            ))
            .await;
        let lamp_there = there.say(shop, shop, "lamp").await;
        there
            .act(shop, "make_exist", json!({"thing": lamp_there}))
            .await;
        let lamp = here.thing(shops).await;
        here.run(format!("insert into holds values ({lamp}, {shops})"))
            .await;

        let pay = |price: i32| {
            let ours = format!(
                "select pass(array[({coin}, {tomek}, {shops}, {price})::passing, ({lamp}, {shops}, {tomek}, 1)::passing], {tomek})"
            );
            let theirs = format!(
                "select pass(array[({coin_there}, {banks}, {shop}, {price})::passing, ({lamp_there}, {shop}, {banks}, 1)::passing], {banks})"
            );
            (ours, theirs)
        };
        for (n, price, happens) in [(1, 99, false), (2, 8, true)] {
            let (ours, theirs) = pay(price);
            let mut prepared = vec![];
            for (w, sql) in [(&there, theirs), (&here, ours)] {
                let mut c = w.db.connect_options().connect().await.unwrap();
                let id = format!("{name}_{n}_{}", prepared.len());
                let ready = c
                    .execute(AssertSqlSafe(format!(
                        "begin; {sql}; prepare transaction '{id}'"
                    )))
                    .await
                    .is_ok();
                // The connection goes away; what was prepared stays.
                c.close().await.unwrap();
                prepared.push((w, id, ready));
            }
            let all = prepared.iter().all(|p| p.2);
            assert_eq!(all, happens);
            for (w, id, _) in prepared.iter().filter(|p| p.2) {
                w.run(format!(
                    "{} prepared '{id}'",
                    if all { "commit" } else { "rollback" }
                ))
                .await;
            }
            let has = async |w: &World, who: i64, unit: i64| {
                w.ask(HAVE, vec![Id(who)])
                    .await
                    .iter()
                    .find(|h| h["thing"] == unit)
                    .map_or(0.0, |h| h["n"].as_f64().unwrap())
            };
            let (money, item) = (has(&here, tomek, coin).await, has(&here, tomek, lamp).await);
            let (paid, kept) = (
                has(&there, shop, coin_there).await,
                has(&there, shop, lamp_there).await,
            );
            assert_eq!(
                (money, item, paid, kept),
                if happens {
                    (2.0, 1.0, 8.0, 0.0)
                } else {
                    (10.0, 0.0, 0.0, 1.0)
                }
            );
        }
    }
    there.db.close().await;
    here.run(format!("drop database \"{name}\"")).await;
}
