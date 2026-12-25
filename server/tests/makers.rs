//! What someone adds while everybody goes on, and gets everything that built-in things get.

mod common;
use common::*;
use std::time::Duration;

#[tokio::test(flavor = "multi_thread")]
async fn a_kind_added_while_it_runs_is_like_any_other() {
    let t = Test::new("kitchen").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.open("place", json!({"place": room})).await;
    ada.open("place", json!({"place": room})).await;
    assert_eq!(ada.try_act("kitchen.write_down", json!({"place": room})).await["code"], "AN404");

    t.maker(ada.key(), "kitchen", include_str!("../../db/examples/kitchen.sql")).await;

    let soup = ada.make("kitchen.write_down", json!({"place": room, "name": "Soup", "steps": "boil water", "minutes": 20})).await;
    let m = bo.find("the recipe", |m| m["thing"] == json!(soup) && m.get("in").is_some()).await;
    assert_eq!(m["item"]["is"]["kitchen.recipe"], json!({"steps": "boil water", "minutes": 20}), "{m}");
    assert_eq!(m["item"]["is"]["named"]["name"], "Soup");

    // A fact about it: counted, told, and one's own.
    bo.open("who", json!({"thing": soup, "fact": "kitchen.cooked"})).await;
    let (n, _) = ada.open("notices", json!({})).await;
    bo.act("kitchen.cook", json!({"recipe": soup, "stars": 4})).await;
    let m = ada.find("the count", |m| m["thing"] == json!(soup) && m.get("counts").is_some()).await;
    assert_eq!(m["counts"]["kitchen.cooked"], json!([1, 4]), "{m}");
    let m = bo.find("mine", |m| m["mine"] == json!(soup)).await;
    assert_eq!((m["marks"][0]["what"].as_str(), m["marks"][0]["stars"].as_i64()), (Some("kitchen.cooked"), Some(4)));
    let m = bo.find("who cooked it", |m| m.get("view").is_some() && m.to_string().contains("stars")).await;
    assert_eq!(m["rows"][0][2]["person"], json!(bo.key()));
    let m = ada.find("the notice", |m| m["view"] == n && !m["rows"].as_array().unwrap().is_empty()).await;
    assert_eq!((m["rows"][0][2]["why"].as_str(), &m["rows"][0][2]["about"]), (Some("kitchen.cooked"), &json!(soup)), "{m}");

    // Its row changes, and only that is sent.
    t.run(format!("update kitchen.recipe set minutes = 25 where thing = {}", t.id(soup).await)).await;
    let m = bo.find("the change", |m| m["thing"] == json!(soup) && m.get("is").is_some()).await;
    assert_eq!(m["is"], json!({"kitchen.recipe": {"steps": "boil water", "minutes": 25}}));

    // Asked for by name, kept up to date, and only what they may see.
    let (n, m) = bo.open("kitchen.quick", json!({"minutes": 30})).await;
    assert_eq!(m["rows"][0][2]["thing"], json!(soup), "{m}");
    let hidden = ada.make("create_community", json!({"name": "secret kitchen"})).await;
    let secret = ada.make("kitchen.write_down", json!({"place": hidden, "name": "Secret", "steps": "?", "minutes": 1})).await;
    let tea = ada.make("kitchen.write_down", json!({"place": room, "name": "Tea", "steps": "wait", "minutes": 5})).await;
    let m = bo.find("the tea", |m| m["view"] == n && ids(m).contains(&tea)).await;
    assert!(!m.to_string().contains(&secret.to_string()));
    let (_, m) = ada.open("kitchen.quick", json!({"minutes": 30})).await;
    assert!(ids(&m).contains(&secret));

    // Whoever has cooked it may see what's for them.
    let table = ada.make("create_channel", json!({"place": place, "name": "for cooks"})).await;
    ada.act("allow", json!({"thing": table, "act": "see", "stand": "anyone", "yes": false})).await;
    ada.act("allow", json!({"thing": table, "act": "see", "stand": "kitchen.cooked", "who": soup, "weight": 1})).await;
    let mut cy = t.person(&s, "cy").await;
    cy.act("join_in", json!({"place": place})).await;
    let (_, m) = cy.open("holds", json!({"place": place})).await;
    assert!(!ids(&m).contains(&table));
    assert!(ids(&bo.open("holds", json!({"place": place})).await.1).contains(&table));
    cy.act("kitchen.cook", json!({"recipe": soup, "stars": 5})).await;
    cy.find("the table", |m| m.get("rows").is_some() && ids(m).contains(&table)).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn code_that_does_not_end_is_stopped_and_holds_up_nobody() {
    let t = Test::new("bounds").await;
    let mut config = t.config();
    config.mind_every = Duration::from_millis(200);
    let s = world_server::start(config).await.unwrap();
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    t.run("update bound set n = 3 where what = 'seconds'; update bound set n = 4 where what = 'seconds to stop'").await;
    t.maker(
        ada.key(),
        "loops",
        "create function loops.forever(place bigint) returns void language plpgsql security definer set search_path = loops, public, pg_temp as $$
           begin loop perform 1; end loop; end $$;
         create function loops.deaf(place bigint) returns void language plpgsql security definer set search_path = loops, public, pg_temp as $$
           begin loop begin perform pg_sleep(0.01); exception when query_canceled then null; end; end loop; end $$;
         create function loops.look() returns setof int language plpgsql stable security definer set search_path = loops, public, pg_temp as $$
           begin loop perform 1; end loop; end $$;
         select add_act('loops.forever', 'loops.forever', '{see}');
         select add_act('loops.deaf', 'loops.deaf', '{see}');
         select add_read('loops.look', 'loops.look');",
    )
    .await;

    let began = std::time::Instant::now();
    // With as many as there are connections for it, twice.
    let mut mad = vec![];
    for act in ["loops.forever", "loops.deaf", "loops.forever", "loops.deaf"] {
        let mut c = bo.who.connect(&s).await;
        mad.push(tokio::spawn(async move { c.try_act(act, json!({"place": room})).await }));
    }
    let mut looks = bo.who.connect(&s).await;
    looks.send(json!({"open": 1, "view": "loops.look", "args": {}})).await;
    ada.open("place", json!({"place": room})).await;
    let mut slowest = Duration::ZERO;
    for n in 0..100 {
        let at = std::time::Instant::now();
        bo.say(room, &format!("{n}")).await;
        ada.find("what's said", |m| m["in"] == json!(room)).await;
        slowest = slowest.max(at.elapsed());
    }
    for m in mad {
        let m = m.await.unwrap();
        assert!(m.get("refused").is_some(), "{m}");
    }
    looks.find("that it's refused", |m| m["view"] == 1 && m.get("refused").is_some()).await;
    let took = began.elapsed();
    s.stop().await;
    // Last, as what fails before leaves code running that no server is there to stop.
    assert!(slowest < Duration::from_millis(2800), "others go on meanwhile: {slowest:?}");
    assert!(took < Duration::from_secs(20), "{took:?}");
}

/// No server is left to stop it then, and Postgres can't open its log to another before it ends.
#[test]
fn code_that_does_not_end_ends_with_its_server() {
    let ours = tokio::runtime::Runtime::new().unwrap();
    let theirs = tokio::runtime::Runtime::new().unwrap();
    let t = ours.block_on(Test::new("orphans"));
    let s = theirs.block_on(async { tokio::spawn(world_server::start(t.config())).await.unwrap().unwrap() });
    let going = "select count(*) from pg_stat_activity where datname = current_database() and state = 'active' and query like '%perform_as%' and pid <> pg_backend_pid()";
    ours.block_on(async {
        let mut ada = t.person(&s, "ada").await;
        let (_, room) = ada.community(&t, true).await;
        t.maker(
            ada.key(),
            "loops",
            "create function loops.deaf(place bigint) returns void language plpgsql security definer set search_path = loops, public, pg_temp as $$
               begin loop begin perform pg_sleep(0.01); exception when query_canceled then null; end; end loop; end $$;
             select add_act('loops.deaf', 'loops.deaf', '{see}')",
        )
        .await;
        ada.ask("loops.deaf", json!({"place": room})).await;
        while t.one::<i64>(going).await == 0 {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    });
    std::mem::forget(s);
    theirs.shutdown_background();
    ours.block_on(async {
        let end = tokio::time::Instant::now() + Duration::from_secs(60);
        while t.one::<i64>(going).await > 0 {
            assert!(tokio::time::Instant::now() < end, "it goes on without its server");
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    });
}

const TABLES: &str = "
    create table hall.tables (thing bigint primary key, left_ bigint, seats int not null default 2);
    select add_kind('hall.tables');
    create table hall.waits (at_ bigint not null references hall.tables on delete cascade, n int not null, whom bigint, q text default 'q', n_ int, x text, primary key (at_, n));
    select add_fact('hall.waits', 'at_');
    create function hall.put_out(place bigint) returns bigint language plpgsql security definer set search_path = hall, public, pg_temp as $$
    declare id bigint := new_thing();
    begin perform put(id, place); insert into tables (thing) values (id); return id; end $$;
    create function hall.sit(at_ bigint) returns void language plpgsql security definer set search_path = hall, public, pg_temp as $$
    begin update tables set left_ = need('react', at_) where thing = at_; end $$;
    create function hall.wait_for(at_ bigint) returns void language plpgsql security definer set search_path = hall, public, pg_temp as $$
    begin insert into waits values (wait_for.at_, (select count(*) from waits w where w.at_ = wait_for.at_), need('react', wait_for.at_)); end $$;
    create function hall.all_tables() returns setof hall.tables language sql stable security definer set search_path = hall, public, pg_temp as $$ select * from tables $$;
    select add_act('hall.put_out', 'hall.put_out', '{add}'), add_act('hall.sit', 'hall.sit', '{react}'), add_act('hall.wait_for', 'hall.wait_for', '{react}');
    select add_read('hall.all_tables', 'hall.all_tables')";

/// What a table is can change with no row of what's registered changing: only Postgres's own tables say so.
#[tokio::test(flavor = "multi_thread")]
async fn a_table_that_changes_while_it_is_open_is_shown_as_it_is() {
    let t = Test::new("reshaped").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    t.maker(ada.key(), "hall", TABLES).await;
    let [one, two] = [ada.make("hall.put_out", json!({"place": room})).await, ada.make("hall.put_out", json!({"place": room})).await];
    ada.act("hall.sit", json!({"at": two})).await;
    ada.act("hall.wait_for", json!({"at": two})).await;

    let (_, m) = bo.open("place", json!({"place": room})).await;
    // Its maker hasn't said that it's a thing, so it's a number like any other.
    assert!(row(&m, two)["item"]["is"]["hall.tables"]["left_"].is_number(), "{m}");
    let (facts, _) = bo.open("facts", json!({"thing": two, "fact": "hall.waits"})).await;
    let (theirs, m) = bo.open("hall.all_tables", json!({})).await;
    assert_eq!(m["rows"].as_array().unwrap().len(), 2, "{m}");
    ada.settle().await;
    bo.settle().await;

    // Said in a transaction of its own: whoever has it open is told, though no row changed.
    t.run("select holds_thing('hall.tables', 'left_'), holds_thing('hall.waits', 'whom')").await;
    let is = |m: &Value, thing| m["thing"] == json!(thing) && m["is"].get("hall.tables").is_some();
    let m = bo.find("who sits there", |m| is(m, two)).await;
    assert_eq!(m["is"]["hall.tables"], json!({"left_": ada.key(), "seats": 2}), "{m}");
    let m = bo.find("who waits", |m| m["view"] == facts).await;
    assert_eq!(m["rows"][0][2], json!({"at_": two, "n": 0, "whom": ada.key(), "q": "q", "n_": null, "x": null}), "{m}");
    let m = bo.find("the tables", |m| m["view"] == theirs && m.to_string().contains(&ada.key().to_string())).await;
    assert!(!m.to_string().contains("\"thing\":1"), "{m}");
    // And a row that changes afterwards is right too.
    ada.act("hall.sit", json!({"at": one})).await;
    let m = bo.find("who sits at the other", |m| is(m, one) && m["is"]["hall.tables"]["left_"] == json!(ada.key())).await;
    assert_eq!(m["is"]["hall.tables"]["left_"], json!(ada.key()), "{m}");
    bo.settle().await;

    // A column more, one by another name, and one less.
    for (sql, now) in [
        ("alter table hall.tables add column said text not null default 'taken'", json!({"left_": ada.key(), "seats": 2, "said": "taken"})),
        ("alter table hall.tables rename column left_ to by_whom", json!({"by_whom": ada.key(), "seats": 2, "said": "taken"})),
        (
            "alter table hall.tables alter column seats type text using 'as many as ' || seats",
            json!({"by_whom": ada.key(), "seats": "as many as 2", "said": "taken"}),
        ),
        ("alter table hall.tables drop column said", json!({"by_whom": ada.key(), "seats": "as many as 2"})),
        (
            "alter table hall.tables add column twice text generated always as (seats || seats) stored",
            json!({"by_whom": ada.key(), "seats": "as many as 2", "twice": "as many as 2as many as 2"}),
        ),
    ] {
        t.run(sql).await;
        let m = bo.find(sql, |m| is(m, two)).await;
        assert_eq!(m["is"]["hall.tables"], now, "{sql}: {m}");
    }
    // Whoever comes now gets the same as whoever was there, and nobody is sent a number for a thing.
    let (_, m) = ada.open("place", json!({"place": room})).await;
    assert_eq!(row(&m, two)["item"]["is"]["hall.tables"]["by_whom"], json!(ada.key()));

    // What's opened at the very moment that it changes: its answer goes by what it was read from.
    for n in 0..20 {
        let sql = format!(
            "alter table hall.tables add column more{n} bigint; update hall.tables set more{n} = {}; select holds_thing('hall.tables', 'more{n}')",
            t.id(ada.key()).await
        );
        let change = t.run(sql);
        let look = async {
            for _ in 0..5 {
                let (v, m) = bo.open("place", json!({"place": room})).await;
                let got = &row(&m, one)["item"]["is"]["hall.tables"][format!("more{n}")];
                assert!(got.is_null() || got == &json!(ada.key()), "{n}: {got}");
                bo.send(json!({"close": v})).await;
            }
        };
        tokio::join!(change, look);
    }
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_game_is_shown_with_who_plays() {
    let t = Test::new("board").await;
    let s = t.serve().await;
    let mut ada = t.person(&s, "ada").await;
    let mut bo = t.person(&s, "bo").await;
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;
    bo.open("place", json!({"place": room})).await;
    t.maker(ada.key(), "board", include_str!("../../db/examples/board.sql")).await;
    let game = ada.make("board.start", json!({"place": room})).await;
    let m = bo.find("the game", |m| m["thing"] == json!(game) && m.get("in").is_some()).await;
    assert_eq!(m["item"]["is"]["board.game"], json!({"x": null, "o": null, "winner": null}), "{m}");
    ada.act("board.sit", json!({"game": game, "side": "x"})).await;
    let m = bo.find("who plays", |m| m["thing"] == json!(game) && m.get("is").is_some()).await;
    assert_eq!(m["is"]["board.game"], json!({"x": ada.key(), "o": null, "winner": null}), "{m}");
    s.stop().await;
}
