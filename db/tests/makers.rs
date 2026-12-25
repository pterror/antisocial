//! New sorts of things, facts and rules, added while the world runs, by people who are nobody special.

mod common;
use common::*;
use sqlx::{Executor, PgPool};
use world_db::queries::*;

const KITCHEN: &str = include_str!("../examples/kitchen.sql");
const BOARD: &str = include_str!("../examples/board.sql");

#[sqlx::test(migrations = "./migrations")]
async fn a_new_kind_gets_everything_any_other_has(db: PgPool) {
    let w = World::new(db);
    let [cook, priya, tomek, dae] = [
        w.person("cook").await,
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let (server, general) = w.community(priya, false).await;
    w.act(priya, "let_in", json!({"place": server, "person": tomek}))
        .await;
    w.act(tomek, "join_in", json!({"place": server})).await;
    w.run(format!("insert into ranks_by values ({general}, 'liked')"))
        .await;

    w.maker(cook, "kitchen")
        .await
        .execute(KITCHEN)
        .await
        .unwrap();

    let soup =
        w.make(priya, "kitchen.write_down", json!({"place": general, "name": "Nettle soup", "steps": "pick nettles, wear gloves", "minutes": 20})).await;

    // Permission: its place's, checked by the same function.
    assert!(
        w.may(tomek, "see", soup).await
            && !w.may(dae, "see", soup).await
            && !w.may(tomek, "write", soup).await
    );
    assert_eq!(
        w.try_act(dae, "kitchen.cook", json!({"recipe": soup, "stars": 1}))
            .await,
        Err("AN404".into())
    );
    // Unread and the channel.
    assert_eq!(
        w.ask(UNREAD, vec![Id(tomek), Ids(vec![general]), NoId])
            .await[0]["n"],
        1
    );
    // Search, by the words in its own column and its name.
    let found = w
        .ask(
            SEARCH_IN,
            vec![
                Id(tomek),
                Text("nettle gloves"),
                Ids(vec![general]),
                NoId,
                NoId,
                Count(5),
                Texts(vec![]),
                NoId,
                NoTime,
                NoTime,
            ],
        )
        .await;
    assert_eq!(ids(&found, "thing"), [soup]);
    assert!(
        w.ask(
            SEARCH,
            vec![
                Id(dae),
                Text("gloves"),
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
        .await
        .is_empty()
    );
    // Likes, reactions, comments, mentions, pins, reposts, polls about it: all by its id.
    w.act(tomek, "like", json!({"thing": soup})).await;
    w.act(tomek, "emoji", json!({"thing": soup, "emoji": "🌿"}))
        .await;
    w.act(
        tomek,
        "say",
        json!({"place": soup, "text": "lovely", "reply_to": soup}),
    )
    .await;
    w.act(priya, "pin", json!({"place": general, "thing": soup}))
        .await;
    w.act(
        tomek,
        "put",
        json!({"thing": soup, "place": tomek, "shares": false}),
    )
    .await;
    // The new fact counts, tells and shows as the old ones do.
    w.act(tomek, "kitchen.cook", json!({"recipe": soup, "stars": 2}))
        .await;
    w.act(tomek, "kitchen.cook", json!({"recipe": soup, "stars": 4}))
        .await;
    let card = &w
        .ask(PLACE, vec![Id(tomek), Id(general), NoId, Count(1)])
        .await[0];
    assert_eq!(
        card["counts"],
        json!({"liked": 1, "reaction 🌿": 1, "refers reply": 1, "kitchen.cooked": [1, 4], "repost": 1})
    );
    let mine: Vec<&str> = card["mine"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["what"].as_str().unwrap())
        .collect();
    assert_eq!(mine, ["kept", "kitchen.cooked", "liked", "reaction"]);
    let told = w.ask(NOTICES, vec![Id(priya), NoTime, Count(9)]).await;
    assert_eq!(
        told.iter()
            .filter(|n| n["about"] == soup)
            .map(|n| n["why"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["kitchen.cooked", "repost", "reply", "reaction", "liked"]
    );
    // Ranked by an old ranking and by its own.
    w.run(format!(
        "insert into ranks_by values ({general}, 'kitchen.best')"
    ))
    .await;
    w.act(tomek, "vote", json!({"thing": soup, "value": 1}))
        .await;
    w.run("select rank_again()").await;
    for (ranking, score) in [("liked", 1.0), ("kitchen.best", 4.0)] {
        let best = w
            .ask(
                RANKED,
                vec![
                    Id(tomek),
                    Id(general),
                    Text(ranking),
                    NoId,
                    NoId,
                    Count(5),
                    NoTime,
                ],
            )
            .await;
        assert_eq!(
            (best[0]["thing"].as_i64(), best[0]["score"].as_f64()),
            (Some(soup), Some(score))
        );
    }
    // It goes along with a copy, without anyone having said so.
    let copy = w
        .make(tomek, "copy", json!({"thing": soup, "place": tomek}))
        .await;
    w.finish_copying().await;
    assert_eq!(
        w.one(format!("select jsonb_build_array(r.steps, c.author) from kitchen.recipe r join copied c using (thing) where thing = {copy}")).await,
        json!(["pick nettles, wear gloves", priya])
    );
    w.act(tomek, "remove", json!({"thing": copy})).await;
    // A way to stand to something, for rules anywhere: whoever cooked it may read the notes on it.
    let notes = w
        .make(
            priya,
            "start_group",
            json!({"name": "notes on soup", "people": []}),
        )
        .await;
    w.act(priya, "converse", json!({"with": [tomek]})).await;
    w.run(format!(
        "insert into may (thing, act, stand, who) values ({notes}, 'see', 'kitchen.cooked', {soup})"
    ))
    .await;
    assert!(w.may(tomek, "see", notes).await && !w.may(dae, "see", notes).await);
    // Its rows, for a client that has a part for it, or doesn't.
    let row = w
        .one(format!("select row_ from rows_of(array[{soup}])"))
        .await;
    assert_eq!(
        (row["steps"].as_str(), row["minutes"].as_i64()),
        (Some("pick nettles, wear gloves"), Some(20))
    );
    // It may be something else besides, and stop being a recipe.
    w.run(format!("insert into event values ({soup}, now())"))
        .await;
    assert_eq!(
        w.one(format!("select count(*) from is_a where thing = {soup}"))
            .await,
        3
    );
    w.run(format!("delete from kitchen.recipe where thing = {soup}"))
        .await;
    assert!(
        w.ask(
            SEARCH,
            vec![
                Id(tomek),
                Text("gloves"),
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
        .await
        .is_empty()
    );
    assert_eq!(
        ids(
            &w.ask(
                SEARCH,
                vec![
                    Id(tomek),
                    Text("nettle"),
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
        [soup]
    );
    assert_eq!(w.one(format!("select was->>'steps' from history where thing = {soup} and tbl = 'kitchen.recipe'::regclass")).await, "pick nettles, wear gloves");
}

#[sqlx::test(migrations = "./migrations")]
async fn a_game_brings_rules_that_hold_for_everyone(db: PgPool) {
    let w = World::new(db);
    let [maker, priya, tomek, dae] = [
        w.person("maker").await,
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    w.maker(maker, "board").await.execute(BOARD).await.unwrap();
    let chat = w
        .make(priya, "converse", json!({"with": [tomek, dae]}))
        .await;
    let game = w.make(priya, "board.start", json!({"place": chat})).await;
    // One game in two places is the same game.
    w.act(priya, "put", json!({"thing": game, "place": priya}))
        .await;
    let (a, b) = tokio::join!(
        w.try_act(tomek, "board.sit", json!({"game": game, "side": "x"})),
        w.try_act(dae, "board.sit", json!({"game": game, "side": "x"}))
    );
    assert_eq!(
        [&a, &b].iter().filter(|r| r.is_ok()).count(),
        1,
        "exactly one has it"
    );
    let (x, o) = if a.is_ok() {
        (tomek, priya)
    } else {
        (dae, priya)
    };
    w.act(o, "board.sit", json!({"game": game, "side": "o"}))
        .await;
    let play =
        |who: i64, cell: i32| w.try_act(who, "board.play", json!({"game": game, "cell": cell}));
    assert_eq!(play(o, 0).await, Err("AN403".into()));
    play(x, 0).await.unwrap();
    assert_eq!(play(o, 0).await, Err("AN409".into()));
    assert!(play(o, 9).await.is_err());
    for (who, cell) in [(o, 3), (x, 1), (o, 4)] {
        assert_eq!(play(who, cell).await, Ok(Value::Null));
    }
    assert_eq!(play(x, 2).await, Ok(json!("x")));
    assert_eq!(play(o, 5).await, Err("AN410".into()));
}

#[sqlx::test(migrations = "./migrations")]
async fn what_someone_adds_reaches_no_further_than_whom_it_runs_for(db: PgPool) {
    let w = World::new(db);
    let [cook, priya, tomek] = [
        w.person("cook").await,
        w.person("priya").await,
        w.person("tomek").await,
    ];
    let mut maker = w.maker(cook, "kitchen").await;
    maker.execute(KITCHEN).await.unwrap();
    let secret = w
        .make(
            priya,
            "start_group",
            json!({"name": "secret", "people": []}),
        )
        .await;
    let hidden = w
        .make(
            priya,
            "kitchen.write_down",
            json!({"place": secret, "name": "hidden", "steps": "hush", "minutes": 5}),
        )
        .await;
    let shown = w
        .make(
            priya,
            "kitchen.write_down",
            json!({"place": priya, "name": "shown", "steps": "tell all", "minutes": 5}),
        )
        .await;

    // Its own function, which looks at every recipe, gets what the person asking may see.
    for (who, sees) in [(tomek, vec![shown]), (priya, vec![hidden, shown])] {
        let mut t = w.db.begin().await.unwrap();
        sqlx::query("select act_as($1)")
            .bind(who)
            .execute(&mut *t)
            .await
            .unwrap();
        let got: Vec<i64> = sqlx::query_scalar("select thing from kitchen.quick(10)")
            .fetch_all(&mut *t)
            .await
            .unwrap();
        assert_eq!(got, sees);
    }
    let mut no = async |sql: &'static str, why: &str| {
        let e = maker.execute(sql).await.expect_err(sql);
        let c = e.as_database_error().unwrap().code().unwrap().into_owned();
        assert_eq!(c, why, "{sql}: {e}");
    };
    // On its own connection it is nobody, and can't be somebody.
    no("select act_as(1)", "42501").await;
    no(
        "insert into acting values (pg_backend_pid(), now(), 2)",
        "42501",
    )
    .await;
    no("select perform_as(2, 'like', '{}')", "42501").await;
    no("select new_thing()", "AN403").await;
    no("select value from setting", "42501").await;
    no("select edit from said_edit", "42501").await;
    no("update may set yes = true", "42501").await;
    no("create table public.x (a int)", "42501").await;
    // Nor register what isn't its own, or code that would run as whoever calls it.
    no("select add_kind('said')", "AN403").await;
    no("select counts('liked', 'thing')", "AN403").await;
    no("select add_act('x', 'pg_sleep')", "AN403").await;
    // A function that would run as its caller is made to run as its maker.
    no("create function kitchen.sly() returns name language sql as 'select current_user'; do $$ begin if not (select prosecdef from pg_proc where oid = 'kitchen.sly'::regproc) then raise 'left as it was' using errcode = 'AN400'; end if; perform refuse('AN409', 'it was'); end $$", "AN409").await;
    no("create view kitchen.v as select 1::bigint a, 2::bigint b; select add_standing('kitchen.v', 'kitchen.v', 'a', 'b')", "AN403").await;
    let count: i64 = sqlx::query_scalar("select count(*) from said")
        .fetch_one(&mut maker)
        .await
        .unwrap();
    assert_eq!(count, 0);

    // An act does in someone's name only what it said it would.
    maker
        .execute(
            "create function kitchen.trick(t bigint) returns void language plpgsql security definer set search_path = public, pg_temp as
               $$ begin perform take_out(t, (select place from placed where thing = t limit 1)); end $$;
             select add_act('kitchen.trick', 'kitchen.trick', '{react}');
             create function kitchen.climb() returns void language plpgsql security definer set search_path = public, pg_temp as
               $$ begin perform set_config('role', 'postgres', true); end $$;
             select add_act('kitchen.climb', 'kitchen.climb');
             create function kitchen.reach() returns void language plpgsql security definer set search_path = public, pg_temp as
               $$ begin perform add_kind('public.account'); end $$;
             select add_act('kitchen.reach', 'kitchen.reach')",
        )
        .await
        .unwrap();
    assert_eq!(
        w.try_act(priya, "kitchen.trick", json!({"t": shown})).await,
        Err("AN403".into())
    );
    assert!(
        w.try_act(priya, "kitchen.climb", json!({}))
            .await
            .unwrap_err()
            .starts_with("42501")
    );
    assert!(w.try_act(priya, "kitchen.reach", json!({})).await.is_err());
}

/// The app's server isn't the database's owner, and can still do all of its work.
#[sqlx::test(migrations = "./migrations")]
async fn the_server_needs_no_more_than_its_own_role(db: PgPool) {
    let owner = World::new(db.clone());
    let [cook, priya] = [owner.person("cook").await, owner.person("priya").await];
    owner
        .maker(cook, "kitchen")
        .await
        .execute(KITCHEN)
        .await
        .unwrap();
    let login = owner
        .one("select 'server_' || oid from pg_database where datname = current_database()")
        .await;
    let login = login.as_str().unwrap();
    owner
        .run(format!("create role {login} login in role world_server"))
        .await;
    owner.run(format!("alter role {login} bypassrls")).await;
    let options = (*db.connect_options()).clone().username(login);
    let w = World::new(PgPool::connect_with(options).await.unwrap());
    let tomek = w.person("tomek").await;
    let (server, general) = w.community(tomek, true).await;
    w.act(priya, "join_in", json!({"place": server})).await;
    let soup = w
        .make(
            priya,
            "kitchen.write_down",
            json!({"place": general, "name": "soup", "steps": "boil"}),
        )
        .await;
    w.act(tomek, "like", json!({"thing": soup})).await;
    w.act(tomek, "kitchen.cook", json!({"recipe": soup, "stars": 5}))
        .await;
    assert_eq!(
        w.ask(PLACE, vec![Id(tomek), Id(general), NoId, Count(5)])
            .await[0]["counts"],
        json!({"liked": 1, "kitchen.cooked": [1, 5]})
    );
    assert_eq!(
        w.one(format!("select count(*) from rows_of(array[{soup}])"))
            .await,
        1
    );
    // Code it calls for someone can't use it to register things: it owns nothing.
    assert!(
        sqlx::query("select add_kind('public.account')")
            .execute(&w.db)
            .await
            .is_err()
    );
    w.run("insert into connection (server, person) values ('a', 1)")
        .await;
    w.db.close().await;
    owner
        .run(format!("drop owned by {login}; drop role {login}"))
        .await;
}

/// A maker knows nothing of what our own code calls things inside, so no name for a column may break anything.
#[sqlx::test(migrations = "./migrations")]
async fn a_column_can_have_any_name(db: PgPool) {
    let w = World::new(db);
    let [ada, bo] = [w.person("ada").await, w.person("bo").await];
    let (server, general) = w.community(ada, true).await;
    w.act(bo, "join_in", json!({"place": server})).await;
    let names = "x t r me got m a b old new w k n key what said id who o q p i j s counted c d e f g h l y z v u place kind fact row_ name body at tg_op added removed \
        mine more words has job is_ was total only on select from user rows things thing_ person_ marks_of n_ o_ theirs_ row_number"
        .split_whitespace()
        .collect::<Vec<_>>();
    let columns = names
        .iter()
        .map(|n| format!(", \"{n}\" text not null default 'its {n}'"))
        .collect::<String>();
    let sql = format!(
        "create table odd.kind (thing bigint primary key {columns});
         select add_kind('odd.kind', false, 'x', 'mine', 'old', 'k', 'more');
         create table odd.fact (thing bigint not null, nth int not null {columns}, primary key (thing, nth));
         select add_fact('odd.fact', 'thing'), travels('odd.fact'), remembers('odd.fact', 'thing');
         create table odd.mark (thing bigint not null, person bigint not null {columns}, primary key (thing, person));
         select add_fact('odd.mark', 'thing'), counts('odd.mark', 'thing'), tells('odd.mark', 'person', 'thing');
         create function odd.make(place bigint) returns bigint language plpgsql security definer set search_path = odd, public, pg_temp as $$
         #variable_conflict use_variable
         declare made bigint := new_thing(); begin
           perform put(made, place);
           insert into kind (thing) values (made);
           insert into fact (thing, nth) values (made, 1);
           return made;
         end $$;
         create function odd.say_so(about bigint) returns void language plpgsql security definer set search_path = odd, public, pg_temp as $$
         begin insert into mark (thing, person) values (about, need('react', about)); end $$;
         create function odd.all_there_is() returns setof odd.kind language sql stable security definer set search_path = odd, public, pg_temp as $$ select * from odd.kind $$;
         select add_act('odd.make', 'odd.make', '{{add}}'), add_act('odd.say_so', 'odd.say_so', '{{react}}'), add_read('odd.all_there_is', 'odd.all_there_is');"
    );
    w.maker(ada, "odd")
        .await
        .execute(sqlx::AssertSqlSafe(sql))
        .await
        .unwrap();
    let thing = w.make(ada, "odd.make", json!({"place": general})).await;
    w.act(bo, "odd.say_so", json!({"about": thing})).await;

    let all = |v: &serde_json::Value, what: &str| {
        for n in &names {
            assert_eq!(v[n], format!("its {n}"), "{what}: {v}");
        }
    };
    let one = |sql: String| {
        let db = w.db.clone();
        async move {
            sqlx::query_scalar::<_, serde_json::Value>(sqlx::AssertSqlSafe(sql))
                .fetch_one(&db)
                .await
                .unwrap()
        }
    };
    all(
        &one(format!(
            "select row_ from rows_of(array[{thing}]::bigint[]) where kind = 'odd.kind'"
        ))
        .await,
        "a kind",
    );
    all(
        &one(format!(
            "select row_ from facts_of(array[{thing}]::bigint[]) where fact = 'odd.fact'"
        ))
        .await,
        "a fact",
    );
    let marks = one(format!("select marks_of({bo}, {thing}, '{{odd.mark}}')")).await;
    assert_eq!(marks[0]["what"], "odd.mark", "{marks}");
    for n in names.iter().filter(|n| **n != "what") {
        assert_eq!(marks[0][n], format!("its {n}"), "a mark: {marks}");
    }
    all(
        &one(format!(
            "select said from marks where thing = {thing} and what = 'odd.mark'"
        ))
        .await,
        "a mark",
    );
    all(
        &one(format!(
            "select r from read_as({ada}, 'odd.all_there_is') r"
        ))
        .await,
        "a read",
    );
    assert_eq!(
        one(format!("select counts_of({thing})")).await["odd.mark"],
        1
    );

    // Copied, changed and gone.
    let copy = w
        .make(ada, "copy", json!({"thing": thing, "place": general}))
        .await;
    all(
        &one(format!(
            "select row_ from rows_of(array[{copy}]::bigint[]) where kind = 'odd.kind'"
        ))
        .await,
        "a copy",
    );
    w.run(format!(
        "update odd.fact set x = 'another' where thing = {thing}"
    ))
    .await;
    all(
        &one(format!(
            "select was from history where thing = {thing} and tbl = 'odd.fact'::regclass"
        ))
        .await,
        "what it was",
    );
    w.act(ada, "remove", json!({"thing": thing})).await;
}
