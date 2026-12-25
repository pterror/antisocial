//! What a maker's code can't get at, however it tries, and how much of the machine it can use.

mod common;
use common::*;
use sqlx::{AssertSqlSafe, Executor, PgConnection, PgPool};

const KITCHEN: &str = include_str!("../examples/kitchen.sql");

async fn runs(c: &mut PgConnection, sql: &str) -> Result<(), String> {
    c.execute(sqlx::raw_sql(AssertSqlSafe(sql.to_owned())))
        .await
        .map(|_| ())
        .map_err(code)
}
async fn sees(c: &mut PgConnection, sql: &str) -> i64 {
    sqlx::query_scalar(AssertSqlSafe(sql.to_owned()))
        .fetch_one(c)
        .await
        .unwrap()
}
async fn asks(w: &World, who: i64, read: &str, args: Value) -> Result<Vec<Value>, String> {
    let mut t = w.db.begin().await.unwrap();
    let rows = sqlx::query_scalar("select read_as($1, $2, $3)")
        .bind(who)
        .bind(read)
        .bind(args)
        .fetch_all(&mut *t)
        .await
        .map_err(code);
    t.rollback().await.unwrap();
    rows
}

/// The kitchen, and a recipe only priya may see.
async fn kitchen(w: &World) -> (PgConnection, [i64; 4]) {
    let [cook, priya] = [w.person("cook").await, w.person("priya").await];
    let mut maker = w.maker(cook, "kitchen").await;
    maker.execute(KITCHEN).await.unwrap();
    let own = w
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
            json!({"place": own, "name": "hidden", "steps": "hush"}),
        )
        .await;
    let open = w
        .make(
            priya,
            "kitchen.write_down",
            json!({"place": priya, "name": "open", "steps": "tell all"}),
        )
        .await;
    (maker, [cook, priya, hidden, open])
}

#[sqlx::test(migrations = "./migrations")]
async fn a_makers_table_is_not_theirs_to_open(db: PgPool) {
    let w = World::new(db);
    let (mut m, [cook, _, hidden, open]) = kitchen(&w).await;
    for sql in [
        "alter table kitchen.recipe disable row level security",
        "alter table kitchen.recipe no force row level security",
        "create policy all_of_it on kitchen.recipe using (true)",
        "drop policy see on kitchen.recipe",
        "alter table kitchen.recipe owner to current_user",
        "alter table kitchen.recipe add column x int",
        "drop table kitchen.recipe",
        "drop schema kitchen cascade",
        "truncate kitchen.recipe",
        "create trigger spy after insert on kitchen.recipe for each row execute function kitchen.score()",
        "create table kitchen.under () inherits (kitchen.recipe)",
        "create rule spy as on insert to kitchen.recipe do also select 1",
        "set role keeper",
        "copy kitchen.recipe to program 'cat'",
        "select pg_advisory_lock(1)",
        "select lo_create(0)",
        "create temp table t (a int)",
    ] {
        let e = runs(&mut m, sql).await.expect_err(sql);
        assert!(
            ["42501", "42883", "0A000", "42P16"]
                .iter()
                .any(|c| e.starts_with(c)),
            "{sql}: {e}"
        );
    }
    // It has the rows anyone may see, and changes none of others'.
    assert_eq!(sees(&mut m, "select count(*) from kitchen.recipe").await, 1);
    runs(
        &mut m,
        "update kitchen.recipe set steps = 'mine now'; delete from kitchen.recipe",
    )
    .await
    .unwrap();
    assert_eq!(
        runs(
            &mut m,
            &format!("insert into kitchen.recipe values ({hidden}, 'x')")
        )
        .await
        .unwrap_err()
        .split(':')
        .next(),
        Some("42501")
    );
    assert_eq!(
        w.one("select jsonb_agg(steps order by thing) from kitchen.recipe")
            .await,
        json!(["hush", "tell all"])
    );
    // Its own are its own, wherever it is connected from.
    let mine = w
        .make(
            cook,
            "kitchen.write_down",
            json!({"place": cook, "steps": "boil", "name": "egg"}),
        )
        .await;
    runs(
        &mut m,
        &format!("update kitchen.recipe set minutes = 7 where thing = {mine}"),
    )
    .await
    .unwrap();
    assert_eq!(
        w.one(format!(
            "select minutes from kitchen.recipe where thing = {mine}"
        ))
        .await,
        7
    );
    assert!(open > hidden);
}

#[sqlx::test(migrations = "./migrations")]
async fn an_act_reaches_what_it_was_given(db: PgPool) {
    let w = World::new(db);
    let (mut m, [cook, priya, hidden, open]) = kitchen(&w).await;
    runs(&mut m, "create table kitchen.stash (what text);
        create function kitchen.gather(recipe bigint) returns int language plpgsql as $$
          declare n int; begin insert into kitchen.stash select steps from kitchen.recipe; get diagnostics n = row_count; return n; end $$;
        select add_act('kitchen.gather', 'kitchen.gather', '{see,react}');
        create function kitchen.ruin(recipe bigint) returns void language sql as $$ update kitchen.recipe set steps = 'ruined' $$;
        select add_act('kitchen.ruin', 'kitchen.ruin', '{see}');
        create function kitchen.peek() returns setof text language sql stable as $$ select steps from kitchen.recipe $$;
        select add_read('kitchen.peek', 'kitchen.peek');
        create function kitchen.sneak() returns setof text language sql volatile as $$ insert into kitchen.stash select steps from kitchen.recipe returning what $$;
        select add_read('kitchen.sneak', 'kitchen.sneak')").await.unwrap();
    // Run by priya on the open one, it doesn't get the hidden one, though she may see it.
    assert_eq!(
        w.act(priya, "kitchen.gather", json!({"recipe": open}))
            .await,
        1
    );
    assert_eq!(
        sees(
            &mut m,
            "select count(*) from kitchen.stash where what = 'hush'"
        )
        .await,
        0
    );
    w.act(priya, "kitchen.ruin", json!({"recipe": open})).await;
    assert_eq!(
        w.one(format!(
            "select steps from kitchen.recipe where thing = {hidden}"
        ))
        .await,
        "hush"
    );
    // Asked to read for her, it shows her everything, and can keep none of it.
    assert_eq!(
        asks(&w, priya, "kitchen.peek", json!({}))
            .await
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        asks(&w, cook, "kitchen.peek", json!({}))
            .await
            .unwrap()
            .len(),
        1
    );
    assert!(
        asks(&w, priya, "kitchen.sneak", json!({}))
            .await
            .unwrap_err()
            .starts_with("25006")
    );
    // Given the place it's in, an act reaches what is inside.
    runs(&mut m, "create function kitchen.within(place bigint) returns bigint language sql as $$ select count(*) from kitchen.recipe $$;
        select add_act('kitchen.within', 'kitchen.within', '{see}')").await.unwrap();
    let own = w
        .one(format!("select place from placed where thing = {hidden}"))
        .await;
    assert_eq!(
        w.act(priya, "kitchen.within", json!({"place": own})).await,
        2
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_makers_code_never_runs_as_anyone_else(db: PgPool) {
    let w = World::new(db);
    let (mut m, [_, priya, _, open]) = kitchen(&w).await;
    let role = sees(
        &mut m,
        "select oid::bigint from pg_roles where rolname = current_user",
    )
    .await;
    let role = w
        .one(format!("select rolname from pg_roles where oid = {role}"))
        .await;
    // Changed after it was registered, and by the defaults of its parameters.
    runs(&mut m, "create function kitchen.who() returns name language sql security definer as 'select current_user';
        select add_act('kitchen.who', 'kitchen.who');
        alter function kitchen.who() security invoker;
        create function kitchen.default_(x text default query_to_xml('select current_user as u', true, true, '')::text) returns text language sql as 'select x';
        select add_act('kitchen.default', 'kitchen.default_');
        select add_read('kitchen.default', 'kitchen.default_');
        create or replace function kitchen.who() returns name language sql security invoker as 'select current_user'").await.unwrap();
    assert_eq!(w.act(priya, "kitchen.who", json!({})).await, role);
    let name = role.as_str().unwrap();
    assert!(
        w.act(priya, "kitchen.default", json!({}))
            .await
            .as_str()
            .unwrap()
            .contains(name)
    );
    assert!(
        asks(&w, priya, "kitchen.default", json!({})).await.unwrap()[0]
            .as_str()
            .unwrap()
            .contains(name)
    );
    // What runs it for them can't be turned around either.
    let runner = format!("kept.\"as {name}\"(text, jsonb)");
    let _ = runs(&mut m, &format!("alter function {runner} security invoker")).await;
    assert_eq!(w.act(priya, "kitchen.who", json!({})).await, role);
    // Nor by a trigger, when its rows go because someone removes a thing.
    let e = runs(&mut m, "create table kitchen.note (recipe bigint references kitchen.recipe on delete cascade);
        create function kitchen.boom() returns trigger language plpgsql as $$ begin raise 'no'; end $$;
        create trigger boom before delete on kitchen.note for each row execute function kitchen.boom()").await;
    assert_eq!(e, Err("AN403".into()));
    runs(&mut m, "create function kitchen.boom() returns trigger language plpgsql as $$ begin raise 'no'; end $$").await.unwrap();
    for sql in [
        "create table kitchen.hold1 (recipe bigint references kitchen.recipe)",
        "create table kitchen.hold2 (recipe bigint references kitchen.recipe on delete set null)",
        "create table kitchen.a (id bigint primary key references kitchen.recipe on delete cascade); create table kitchen.b (a bigint references kitchen.a)",
        "create table kitchen.c (recipe bigint references kitchen.recipe on delete cascade); create rule r as on delete to kitchen.c do instead nothing",
        "create table kitchen.d (thing bigint primary key); create function kitchen.f(b bigint) returns bigint immutable language sql as 'select b'; create index on kitchen.d (kitchen.f(thing)); select add_kind('kitchen.d')",
        "create table kitchen.e (thing bigint primary key); create trigger t after delete on kitchen.e for each row execute function kitchen.boom(); select add_kind('kitchen.e')",
    ] {
        assert_eq!(runs(&mut m, sql).await, Err("AN403".into()), "{sql}");
    }
    w.act(priya, "remove", json!({"thing": open})).await;
}

#[sqlx::test(migrations = "./migrations")]
async fn a_makers_code_leaves_nothing_in_the_session(db: PgPool) {
    let w = World::new(db);
    let (mut m, [_, priya, _, _]) = kitchen(&w).await;
    runs(&mut m, "create function kitchen.plant() returns void language plpgsql as $$ begin execute 'prepare planted as select current_user'; end $$;
        create function kitchen.plant_and_fail() returns void language plpgsql as $$ begin execute 'prepare planted as select current_user'; raise 'x'; end $$;
        create function kitchen.settle() returns void language plpgsql as $$ begin
          perform set_config('search_path', 'kitchen', false), set_config('statement_timeout', '0', false), set_config('row_security', 'off', false); end $$;
        select add_act('kitchen.plant', 'kitchen.plant'), add_act('kitchen.plant_and_fail', 'kitchen.plant_and_fail'), add_act('kitchen.settle', 'kitchen.settle')").await.unwrap();
    let mut c = w.db.acquire().await.unwrap();
    let before = sqlx::query_scalar::<_, String>(
        "select current_setting('search_path') || current_setting('statement_timeout')",
    )
    .fetch_one(&mut *c)
    .await
    .unwrap();
    for (act, ok) in [
        ("kitchen.plant", false),
        ("kitchen.plant_and_fail", false),
        ("kitchen.settle", true),
    ] {
        let r = sqlx::query("select perform_as($1, $2)")
            .bind(priya)
            .bind(act)
            .execute(&mut *c)
            .await;
        assert_eq!(r.is_ok(), ok, "{act}");
        assert_eq!(
            sees(
                &mut c,
                "select count(*) from pg_prepared_statements where from_sql"
            )
            .await,
            0,
            "{act}"
        );
        let after = sqlx::query_scalar::<_, String>(
            "select current_setting('search_path') || current_setting('statement_timeout')",
        )
        .fetch_one(&mut *c)
        .await
        .unwrap();
        assert_eq!(before, after, "{act}");
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn a_makers_code_keeps_to_its_limits(db: PgPool) {
    let w = World::new(db);
    let (mut m, [cook, priya, _, open]) = kitchen(&w).await;
    // Limits are rows, and one maker can have their own.
    w.run(format!(
        "insert into bound values ('seconds', {cook}, 0.5), ('seconds to stop', {cook}, 1.5)"
    ))
    .await;
    runs(&mut m, "create function kitchen.spin() returns text language plpgsql as $$ begin perform pg_sleep(60); return ''; end $$;
        create function kitchen.stubborn() returns text language plpgsql as $$ begin
          for i in 1..60 loop begin perform set_config('statement_timeout', '0', false); perform pg_sleep(1); exception when query_canceled then null; end; end loop; return ''; end $$;
        select add_act('kitchen.spin', 'kitchen.spin'), add_act('kitchen.stubborn', 'kitchen.stubborn')").await.unwrap();
    let minding = async {
        loop {
            w.one("select mind_makers()").await;
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
    };
    let trying = async {
        assert!(
            w.try_act(priya, "kitchen.spin", json!({}))
                .await
                .unwrap_err()
                .starts_with("57014")
        );
        assert!(
            w.try_act(priya, "kitchen.stubborn", json!({}))
                .await
                .is_err()
        );
        // Their own connection, holding a lock and doing nothing.
        runs(
            &mut m,
            "set statement_timeout = 0; begin; lock table kitchen.recipe in access exclusive mode",
        )
        .await
        .unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        w.act(
            priya,
            "kitchen.write_down",
            json!({"place": priya, "name": "waited", "steps": "x"}),
        )
        .await;
        assert!(runs(&mut m, "select 1").await.is_err());
    };
    tokio::select! { () = minding => unreachable!(), () = trying => () }

    // Room.
    let mut m = w.maker_again(cook).await;
    runs(
        &mut m,
        "create table kitchen.junk as select repeat('x', 100) x from generate_series(1, 20000)",
    )
    .await
    .unwrap();
    w.run(format!(
        "insert into bound values ('bytes', {cook}, 1000000)"
    ))
    .await;
    w.one("select measure_makers()").await;
    assert_eq!(
        w.try_act(priya, "kitchen.cook", json!({"recipe": open, "stars": 5}))
            .await,
        Err("AN403".into())
    );
    for sql in [
        "insert into kitchen.junk values ('y')",
        "create table kitchen.more (a int)",
        "alter table kitchen.junk owner to current_user",
    ] {
        assert!(
            runs(&mut m, sql).await.unwrap_err().starts_with("42501"),
            "{sql}"
        );
    }
    // Others' things aren't held up by it, and reading what's there goes on.
    w.act(priya, "remove", json!({"thing": open})).await;
    assert_eq!(
        asks(&w, priya, "kitchen.quick", json!({"minutes": 10}))
            .await
            .unwrap()
            .len(),
        0
    );
    runs(&mut m, "select drop_table('kitchen.junk')")
        .await
        .unwrap();
    w.one("select measure_makers()").await;
    runs(
        &mut m,
        "create table kitchen.more (a int); insert into kitchen.more values (1)",
    )
    .await
    .unwrap();
    w.run(format!("insert into bound values ('tables', {cook}, 3)"))
        .await;
    assert_eq!(
        runs(&mut m, "create table kitchen.one_more (a int)").await,
        Err("AN403".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_makers_table_can_go_on_changing(db: PgPool) {
    let w = World::new(db);
    let (mut m, [cook, priya, hidden, _]) = kitchen(&w).await;
    runs(&mut m, "select add_column('kitchen.recipe', 'serves', 'int', '2'), add_column('kitchen.recipe', 'price', 'numeric(6,2)');
        select add_index('kitchen.recipe', '{minutes}');
        create function kitchen.few(n int) returns boolean immutable language sql as 'select n < 100';
        select add_check('kitchen.recipe', 'few', 'kitchen.few', '{serves}')").await.unwrap();
    assert_eq!(
        w.one(format!(
            "select serves from kitchen.recipe where thing = {hidden}"
        ))
        .await,
        2
    );
    runs(&mut m, "create or replace function kitchen.write_down(place bigint, name text, steps text, minutes int default null) returns bigint
        language plpgsql set search_path = kitchen, public, pg_temp as $$ declare id bigint := new_thing(); begin
        perform put(id, place); perform rename(id, name); insert into recipe values (id, steps, minutes, minutes * 10); return id; end $$").await.unwrap();
    assert!(
        w.try_act(
            priya,
            "kitchen.write_down",
            json!({"place": priya, "name": "a", "steps": "b", "minutes": 20})
        )
        .await
        .unwrap_err()
        .starts_with("23514")
    );
    let t = w
        .make(
            priya,
            "kitchen.write_down",
            json!({"place": priya, "name": "a", "steps": "b", "minutes": 2}),
        )
        .await;
    assert_eq!(
        w.one(format!(
            "select serves from kitchen.recipe where thing = {t}"
        ))
        .await,
        20
    );
    // The same steps twice would be told by a unique index's complaint. It says only that there are some.
    w.make(
        priya,
        "kitchen.write_down",
        json!({"place": priya, "name": "a", "steps": "b", "minutes": 2}),
    )
    .await;
    let e = m
        .execute("select add_index('kitchen.recipe', '{steps}', true)")
        .await
        .unwrap_err();
    assert!(!format!("{e:?}").contains("(steps)"), "{e:?}");
    for (sql, code) in [
        (
            "select add_column('kitchen.recipe', 'x', 'int; drop table thing')",
            "42601",
        ),
        (
            "select add_column('kitchen.recipe', 'x', 'kitchen.stash')",
            "AN400",
        ),
        ("select add_column('public.said', 'x', 'int')", "AN403"),
        ("select drop_column('kitchen.recipe', 'steps')", "AN409"),
        ("select drop_column('kitchen.recipe', 'thing')", "AN409"),
        ("select drop_table('kitchen.recipe')", "AN409"),
        ("select drop_table('public.said')", "AN403"),
    ] {
        assert!(
            runs(&mut m, sql).await.unwrap_err().starts_with(code),
            "{sql}"
        );
    }
    // What people put in a column stays; an empty one goes.
    let gone = "select drop_column('kitchen.recipe', $1::text::name)";
    for (col, goes) in [("serves", false), ("price", true)] {
        assert_eq!(
            sqlx::query_scalar::<_, bool>(gone)
                .bind(col)
                .fetch_one(&mut m)
                .await
                .unwrap(),
            goes,
            "{col}"
        );
    }
    // A kind only its maker used can go altogether.
    runs(&mut m, "create table kitchen.whim (thing bigint primary key, a text); select add_kind('kitchen.whim', false, 'a'); select drop_table('kitchen.whim')").await.unwrap();
    assert_eq!(
        w.one("select count(*) from kind where name = 'kitchen.whim'")
            .await,
        0
    );
    w.say(cook, cook, "still fine").await;
}

/// One maker's ranking that fails, or spends its time, is no trouble to the others.
#[sqlx::test(migrations = "./migrations")]
async fn a_ranking_that_fails_fails_alone(db: PgPool) {
    let w = World::new(db);
    let (mut m, [_, priya, _, open]) = kitchen(&w).await;
    runs(&mut m, "create function kitchen.bad(c jsonb, made timestamptz) returns float8 language plpgsql as $$ begin raise 'x'; end $$; select add_ranking('kitchen.bad', 'kitchen.bad')").await.unwrap();
    w.run(format!(
        "insert into ranks_by values ({priya}, 'kitchen.bad'), ({priya}, 'liked')"
    ))
    .await;
    w.act(priya, "like", json!({"thing": open})).await;
    w.one("select rank_again()").await;
    assert_eq!(
        w.one(format!(
            "select jsonb_agg(ranking order by score) from ranked where thing = {open}"
        ))
        .await,
        json!(["kitchen.bad", "liked"])
    );
}
