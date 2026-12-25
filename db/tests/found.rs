//! What building a server on this turned up.

mod common;
use common::*;
use sqlx::{AssertSqlSafe, Connection, Executor, PgPool, Row};
use std::collections::BTreeSet;
use world_db::queries::*;

#[sqlx::test(migrations = "./migrations")]
async fn a_block_is_between_two_people(db: PgPool) {
    let w = World::new(db);
    let [owner, member, third] = [
        w.person("owner").await,
        w.person("member").await,
        w.person("third").await,
    ];
    let (place, room) = w.community(owner, true).await;
    for p in [member, third] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let role = w
        .make(
            owner,
            "create_role",
            json!({"place": place, "name": "r", "rank": 1}),
        )
        .await;
    let list = w.make(owner, "create_list", json!({"name": "mine"})).await;
    let said = w.say(owner, room, "from the owner").await;
    let other = w.say(third, room, "from the third").await;
    for shared in [true, false] {
        w.act(owner, "block", json!({"who": member, "shared": shared}))
            .await;
        for t in [place, room, role, other] {
            assert!(w.may(member, "see", t).await, "{t}");
        }
        assert!(w.may(member, "add", room).await && w.may(member, "members", place).await);
        assert_eq!(w.may(member, "see", said).await, !shared);
        for t in [owner, list] {
            assert!(!w.may(member, "see", t).await, "{t}");
        }
        for act in ["see", "add", "react"] {
            let all = [place, room, role, other, said, owner, list];
            let got = w
                .one(format!(
                    "select coalesce(jsonb_agg(x order by x), '[]') from allowed({member}, '{act}', array{all:?}::bigint[]) x"
                ))
                .await;
            let mut each = vec![];
            for t in all {
                if w.may(member, act, t).await {
                    each.push(t);
                }
            }
            each.sort();
            assert_eq!(got, json!(each), "{act}");
        }
    }
    w.say(member, room, "still here").await;
}

#[sqlx::test(migrations = "./migrations")]
async fn the_latest_word_on_something_holds(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let say = async |yes: bool, reach: Option<&str>| {
        let mut args = json!({"thing": a, "act": "notice", "stand": "anyone", "yes": yes});
        if let Some(r) = reach {
            args["reach"] = json!(r);
        }
        w.act(a, "allow", args).await;
        let inside = w.one(format!("select can({b}, 'notice', {a}, true)")).await;
        (w.may(b, "notice", a).await, inside == true)
    };
    assert!(w.may(b, "notice", a).await);
    assert_eq!(say(false, None).await, (false, false));
    assert_eq!(say(true, None).await, (true, true));
    assert_eq!(say(false, Some("itself")).await, (false, true));
    assert_eq!(say(false, Some("inside")).await, (false, false));
    assert_eq!(say(true, Some("itself")).await, (true, false));
    assert_eq!(say(false, None).await, (false, false));
    assert_eq!(say(true, Some("inside")).await, (false, true));
}

#[sqlx::test(migrations = "./migrations")]
async fn two_copies_of_a_request_get_one_answer(db: PgPool) {
    let w = World::new(db);
    let a = w.person("a").await;
    for _ in 0..20 {
        let request = uuid::Uuid::now_v7();
        let send = async || {
            sqlx::query_scalar::<_, Value>("select perform_as($1, 'say', $2, $3)")
                .bind(a)
                .bind(json!({"place": a, "text": "once"}))
                .bind(request)
                .fetch_one(&w.db)
                .await
                .map_err(code)
        };
        let (x, y, z) = tokio::join!(send(), send(), send());
        assert!(x.is_ok() && x == y && y == z, "{x:?} {y:?} {z:?}");
    }
    assert_eq!(w.one("select count(*) from said").await, 20);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_list_of_keys_is_looked_up_by_its_index(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    w.run("insert into thing (author) select 1 from generate_series(1, 20000)")
        .await;
    let key = w.one(format!("select key from thing where id = {b}")).await;
    let mut db = w.db.acquire().await.unwrap();
    let before = "select pg_stat_reset_single_table_counters('thing'::regclass)";
    db.execute(before).await.unwrap();
    let said: Value = sqlx::query_scalar("select perform_as($1, 'say', $2)")
        .bind(a)
        .bind(json!({"place": a, "text": "hi", "mentions": [key]}))
        .fetch_one(&mut *db)
        .await
        .unwrap();
    db.execute("select pg_stat_force_next_flush()")
        .await
        .unwrap();
    db.execute("select 1").await.unwrap();
    assert_eq!(
        w.one("select seq_tup_read from pg_stat_user_tables where relid = 'thing'::regclass")
            .await,
        0
    );
    assert_eq!(
        w.one(format!("select target from refers where thing = {said}"))
            .await,
        b
    );
    let nobody =
        json!({"place": a, "text": "hi", "mentions": [key, uuid::Uuid::now_v7().to_string()]});
    assert_eq!(w.try_act(a, "say", nobody).await, Err("AN404".into()));
}

/// A connection plans what it does when there is little, and keeps to it when there is a lot.
#[sqlx::test(migrations = "./migrations")]
async fn a_world_that_grew_is_as_quick(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, room) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    let mut db = w.db.acquire().await.unwrap();
    db.execute("analyze").await.unwrap();
    let one = async |db: &mut sqlx::PgConnection, n: i32| {
        for i in 0..n {
            for (act, args) in [
                ("say", json!({"place": room, "text": "x"})),
                ("follow", json!({"place": a, "yes": i % 2 == 0})),
            ] {
                sqlx::query("select perform_as($1, $2, $3), can($1, 'add', $4), (select count(*) from allowed($1, 'see', array[$4]))")
                    .bind(b)
                    .bind(act)
                    .bind(args)
                    .bind(room)
                    .execute(&mut *db)
                    .await
                    .unwrap();
            }
        }
    };
    one(&mut db, 8).await;
    let mut more = w.db.acquire().await.unwrap();
    more.execute(AssertSqlSafe(format!(
        "do $$ declare t regclass; begin for t in select oid from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace loop
           execute format('alter table %s set (autovacuum_enabled = off)', t); end loop; end $$;
         select create_person('p' || g) from generate_series(1, 2000) g;
         with t as (insert into thing (author) select {a} from generate_series(1, 4000) returning id)
           insert into placed (thing, place, actor) select id, {room}, {a} from t;
         insert into member (of, person) select {place}, id from thing where author is null and id > {room};
         select pg_stat_force_next_flush();"
    )))
    .await
    .unwrap();
    more.execute("select pg_stat_force_next_flush()")
        .await
        .unwrap();
    more.execute("select pg_stat_reset()").await.unwrap();
    one(&mut db, 4).await;
    db.execute("select pg_stat_force_next_flush()")
        .await
        .unwrap();
    db.execute("select 1").await.unwrap();
    let read = "select coalesce(jsonb_object_agg(relname, seq_tup_read + coalesce(idx_tup_fetch, 0)), '{}') from pg_stat_user_tables
      where relname in ('thing', 'placed', 'may', 'member', 'said', 'is_a') and seq_tup_read + coalesce(idx_tup_fetch, 0) > 1500";
    assert_eq!(w.one(read).await, json!({}));
}

#[sqlx::test(migrations = "./migrations")]
async fn what_holds_things_is_said(db: PgPool) {
    let w = World::new(db);
    let ada = w.person("ada").await;
    // Whoever adds a column for a thing says so. These are other numbers.
    let others = w
        .one(
            "select coalesce(jsonb_agg(a.attrelid::regclass || '.' || a.attname order by a.attrelid::regclass::text, a.attname), '[]') from pg_attribute a join pg_class c on c.oid = a.attrelid
             where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace and a.attnum > 0 and a.atttypid in ('int8'::regtype, 'int8[]'::regtype)
               and not exists (select 1 from holds_things h where h.tbl = a.attrelid and h.col = a.attname)
               and c.relname not like '_sqlx%' and a.attname not in ('id', 'n', 'total', 'points', 'pos', 'upto', 'size', 'arrived')",
        )
        .await;
    assert_eq!(
        others,
        json!([
            "copying.after",
            "copying.found",
            "copying.made",
            "copying_lacks.job",
            "copying_of.job",
            "copying_of.laid",
            "deed_in.deed",
            "fade_walk.after",
            "fade_walk.gone_after",
            "fade_walk.job",
            "fade_walk.turn",
            "part.within",
            "part_mine.part",
            "part_mine.within",
            "passed.exchange",
            "ranks_by.below",
            "removal.after",
            "whenever_done.whenever"
        ])
    );
    assert_eq!(
        w.one("select count(*) from act a join pg_proc p on p.oid = a.fn where a.gives is null")
            .await,
        0
    );
    // A maker's: one is a pointer like any other, a list is known to be one.
    let mut maker = w.maker(ada, "club").await;
    maker
        .execute(
            "create table club.team (thing bigint primary key, captain bigint, bench bigint[], score int);
             select add_kind('club.team'), shared_kind('club.team'), holds_thing('club.team', 'captain'), holds_thing('club.team', 'bench');",
        )
        .await
        .unwrap();
    assert!(
        maker
            .execute("select holds_thing('club.team', 'score')")
            .await
            .is_err()
    );
    let held =
        "select jsonb_agg(col order by col) from holds_things where tbl = 'club.team'::regclass";
    assert_eq!(w.one(held).await, json!(["bench", "captain", "thing"]));
    assert_eq!(
        w.one("select shared and not holds from kind where tbl = 'club.team'::regclass")
            .await,
        true
    );
    maker
        .execute("select drop_table('club.team')")
        .await
        .unwrap();
    assert_eq!(
        w.one("select count(*) from points_at p where not exists (select 1 from pg_class c where c.oid = p.tbl)")
            .await,
        0
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn unread_says_how_far_it_counted(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, room) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    let ask = async || w.ask(UNREAD, vec![Id(b), Ids(vec![room]), Count(1)]).await[0].clone();
    assert_eq!(ask().await["last"], Value::Null);
    w.say(a, room, "one").await;
    let two = w.say(a, room, "two").await;
    let pos = w
        .one(format!("select pos from placed where thing = {two}"))
        .await;
    let got = ask().await;
    assert_eq!((&got["n"], &got["last"]), (&json!(1), &pos));
    w.act(b, "read_to", json!({"place": room, "pos": pos}))
        .await;
    let got = ask().await;
    assert_eq!((&got["n"], &got["last"]), (&json!(0), &pos));
}

/// Every query, as people who may see less than there is: none gives the id of something they may not see.
/// People are named by what they said, so they don't count, and neither does what was asked about.
#[sqlx::test(migrations = "./migrations")]
async fn no_query_tells_of_what_may_not_be_seen(db: PgPool) {
    let w = World::new(db);
    // So that nothing else is mistaken for one.
    w.run("select setval(pg_get_serial_sequence('thing', 'id'), 7000000000)")
        .await;
    let [ada, bo, cy, dee] = [
        w.person("ada").await,
        w.person("bo").await,
        w.person("cy").await,
        w.person("dee").await,
    ];
    let (open, hall) = w.community(ada, true).await;
    let (closed, room) = w.community(ada, false).await;
    for p in [bo, dee] {
        w.act(p, "join_in", json!({"place": open})).await;
    }
    let keepers = w
        .make(
            ada,
            "create_role",
            json!({"place": open, "name": "keepers", "rank": 1}),
        )
        .await;
    // Dee keeps order, but isn't let into everything.
    let order = w
        .make(
            ada,
            "create_role",
            json!({"place": open, "name": "order", "rank": 2, "acts": ["moderate", "invite", "rule", "expel", "arrange"]}),
        )
        .await;
    w.act(ada, "give_role", json!({"role": order, "person": dee}))
        .await;
    let secret = w
        .make(
            ada,
            "create_channel",
            json!({"place": open, "name": "secret", "only": keepers}),
        )
        .await;
    w.act(
        ada,
        "include",
        json!({"group": order, "stand": "member", "who": closed}),
    )
    .await;
    let label = w
        .make(ada, "add_label", json!({"place": hall, "name": "q"}))
        .await;
    let away = w.say(ada, room, "a frog far away").await;
    for place in [hall, secret, room, ada] {
        let first = w
            .make(
                ada,
                "say",
                json!({"place": place, "text": "a frog", "mentions": [bo], "reply_to": away}),
            )
            .await;
        w.act(ada, "refer_to", json!({"thing": first, "target": secret}))
            .await;
        w.make(
            ada,
            "say",
            json!({"place": place, "text": "a frog again", "reply_to": first, "quotes": away}),
        )
        .await;
        w.make(
            ada,
            "open_poll",
            json!({"place": place, "question": "frog?", "options": ["x", "y"]}),
        )
        .await;
        w.make(
            ada,
            "create_event",
            json!({"place": place, "name": "frog walk", "starts": "2030-01-01T00:00:00Z", "place_in": secret}),
        )
        .await;
        w.act(ada, "pin", json!({"place": place, "thing": first}))
            .await;
        w.act(ada, "start_thread", json!({"on": first, "name": "aside"}))
            .await;
        let elsewhere = if place == room { secret } else { room };
        for shares in [true, false] {
            let both = w.say(ada, place, "a frog in two places").await;
            let hidden = w.say(ada, elsewhere, "a frog pointed at").await;
            w.act(
                ada,
                "put",
                json!({"thing": both, "place": elsewhere, "shares": shares}),
            )
            .await;
            w.act(
                ada,
                "put",
                json!({"thing": hidden, "place": place, "shares": false}),
            )
            .await;
        }
        let own = w.say(ada, place, "a frog for ada alone").await;
        w.act(
            ada,
            "allow",
            json!({"thing": own, "act": "see", "stand": "anyone", "yes": false}),
        )
        .await;
        w.act(ada, "rank_by", json!({"place": place, "ranking": "top"}))
            .await;
    }
    let labeled = w.say(ada, hall, "a labeled frog").await;
    w.act(
        ada,
        "label_it",
        json!({"thing": labeled, "labels": [label]}),
    )
    .await;
    // Bo's, kept by Ada where only she sees it.
    let bos = w.say(bo, hall, "bo's frog").await;
    let list = w.make(ada, "create_list", json!({"name": "kept"})).await;
    w.act(
        ada,
        "put",
        json!({"thing": bos, "place": list, "shares": false}),
    )
    .await;
    w.act(ada, "put", json!({"thing": bos, "place": secret}))
        .await;
    w.act(ada, "take_out", json!({"thing": bos, "place": secret}))
        .await;
    w.act(
        ada,
        "rename",
        json!({"thing": secret, "name": "more secret"}),
    )
    .await;
    for p in [bo, cy, dee] {
        for to in [ada, open] {
            w.act(p, "follow", json!({"place": to})).await;
        }
    }
    w.run("select rank_again()").await;

    let things: Vec<i64> = sqlx::query_scalar("select id from thing where id > 1 order by id")
        .fetch_all(&w.db)
        .await
        .unwrap();
    let people = [ada, bo, cy, dee];
    // What each takes after who asks. `T` is each thing in turn, and `A` all of them.
    let queries = [
        ("arranged", ARRANGED, "T, null, 50"),
        ("backlinks", BACKLINKS, "T, null, 50"),
        ("banned", BANNED, "T"),
        ("copying", COPYING, "50"),
        ("counts", COUNTS, "A, 1000"),
        ("deeds", DEEDS, "T, null, 50"),
        ("emojis", EMOJIS, "A"),
        ("epochs", EPOCHS, "T"),
        ("events", EVENTS, "A, '2020-01-01', 50"),
        ("feed", FEED, "null, null, 50, null"),
        ("feed", FEED, "null, null, 50, '{link|poll}'"),
        ("feed_of", FEED_OF, "null, null, 50, T, null"),
        ("feed_of", FEED_OF, "null, null, 50, T, '{link|poll}'"),
        ("filters", FILTERS, "T"),
        ("find", FIND, "'', 50"),
        ("follows", FOLLOWS, "T, true, null, 50"),
        ("follows", FOLLOWS, "T, false, null, 50"),
        ("have", HAVE, ""),
        ("held", HELD, "T"),
        ("here", HERE, "A"),
        ("holds", HOLDS, "T"),
        ("invites", INVITES, "T"),
        ("labeled", LABELED, "T, LABEL, null, 50"),
        ("labels", LABELS, "T"),
        ("layout", LAYOUT, "T"),
        ("lists", LISTS, "T, null"),
        ("may", MAY, "T, '{see}'"),
        ("members", MEMBERS, "T, null, null, 50"),
        ("mine", MINE, "null, 50"),
        ("my_places", MY_PLACES, ""),
        ("notices", NOTICES, "null, 50"),
        ("person", PERSON, "T, null"),
        ("pins", PINS, "T"),
        ("place", PLACE, "T, null, 50, null"),
        ("place", PLACE, "T, null, 50, '{link|poll}'"),
        ("place_from", PLACE_FROM, "T, 0, 50"),
        ("pages", PAGES, "T, null, null, 50, true"),
        ("poll", POLL, "T"),
        ("ranked", RANKED, "T, 'top', null, null, 50, null, 1000"),
        ("ranked", RANKED, "T, 'liked', null, null, 50, null, 1000"),
        ("replies", REPLIES, "T, 50, 3"),
        ("requests", REQUESTS, ""),
        ("roles", ROLES, "T"),
        ("search", SEARCH, ""),
        (
            "search_in",
            SEARCH_IN,
            "'frog', A, null, null, 50, null, null, null, null, null, null, null",
        ),
        (
            "search_in all",
            SEARCH_IN,
            "null, A, null, null, 50, null, null, null, null, null, null, null",
        ),
        (
            "search all",
            SEARCH,
            "null, null, null, null, 50, null, null, null, null, null, null, null",
        ),
        ("roles_of", ROLES_OF, "T, 3"),
        ("invite", INVITE, "'nothing'"),
        ("stories", STORIES, ""),
        ("threads", THREADS, "T, true, 50"),
        ("trends", TRENDS, "T, '2020-01-01', 50"),
        ("trending", TRENDING, "'2020-01-01', 50, 1000"),
        ("whom_to_follow", WHOM_TO_FOLLOW, "50, 1000"),
        (
            "search best",
            SEARCH,
            "'frog', null, null, null, 50, null, null, null, null, 'popular', 100, null",
        ),
        ("unread", UNREAD, "A, null"),
        ("versions", VERSIONS, "T"),
        ("welcome", WELCOME, "T"),
        ("whenevers", WHENEVERS, "T"),
        ("who", WHO, "T, 'liked', 50"),
    ];
    let mut leaks = BTreeSet::new();
    let mut db = w.db.acquire().await.unwrap();
    for me in [None, Some(cy), Some(bo), Some(dee)] {
        let me = me.map_or("null".to_owned(), |m: i64| m.to_string());
        let seen: Vec<i64> = sqlx::query_scalar(AssertSqlSafe(format!(
            "select id from thing where can({me}, 'see', id) or can({me}, 'see', id, true)"
        )))
        .fetch_all(&mut *db)
        .await
        .unwrap();
        for (name, sql, args) in &queries {
            let args = if *name == "search" {
                "'frog', null, null, null, 50, null, null, null, null, null, null, null"
            } else {
                args
            };
            let each = if args.contains('T') {
                &things[..]
            } else {
                &things[..1]
            };
            let mut t = db.begin().await.unwrap();
            t.execute(AssertSqlSafe(format!("prepare q as {sql}")))
                .await
                .unwrap_or_else(|e| panic!("{name}: {e}"));
            for thing in each {
                let args = args
                    .replace("LABEL", &label.to_string())
                    .replace('T', &thing.to_string())
                    .replace('A', &format!("array{things:?}"));
                let comma = if args.is_empty() { "" } else { ", " };
                // As text, whatever the columns are.
                let rows = t
                    .fetch_all(sqlx::raw_sql(AssertSqlSafe(format!(
                        "execute q({me}{comma}{args})"
                    ))))
                    .await
                    .unwrap_or_else(|e| panic!("{name}({me}, {args}): {e}"));
                for r in rows {
                    let all: String = (0..r.len())
                        .map(|i| {
                            r.try_get_unchecked::<Option<String>, _>(i)
                                .unwrap()
                                .unwrap_or_default()
                                + " "
                        })
                        .collect();
                    let ids = all
                        .split(|c: char| !c.is_ascii_digit())
                        .filter_map(|n| n.parse::<i64>().ok());
                    for id in ids.filter(|id| {
                        things.contains(id)
                            && id != thing
                            && !people.contains(id)
                            && !seen.contains(id)
                    }) {
                        leaks.insert((*name, me.clone(), id));
                    }
                }
            }
            t.rollback().await.unwrap();
            db.execute("deallocate all").await.unwrap();
        }
    }
    assert!(leaks.is_empty(), "{leaks:?}");
}
