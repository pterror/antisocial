//! Who may do what.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

#[sqlx::test(migrations = "./migrations")]
async fn answering_is_not_rewriting(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, mod_] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("mod").await,
    ];
    let post = w.say(priya, priya, "mine").await;
    assert!(
        w.may(tomek, "add", post).await
            && w.may(tomek, "react", post).await
            && !w.may(tomek, "write", post).await
    );
    assert!(
        !w.may(tomek, "add", priya).await,
        "answering a post isn't posting on her page"
    );
    assert!(w.may(None, "see", post).await, "someone not signed in");
    let (server, general) = w.community(priya, true).await;
    for p in [tomek, mod_] {
        w.act(p, "join_in", json!({"place": server})).await;
    }
    let role = w
        .make(
            priya,
            "create_role",
            json!({"place": server, "name": "mod", "rank": 10, "acts": ["moderate"]}),
        )
        .await;
    w.act(priya, "give_role", json!({"role": role, "person": mod_}))
        .await;
    let m = w.say(tomek, general, "hello").await;
    // A moderator removes a message and can't put words in it; neither can the owner.
    assert!(
        w.may(mod_, "delete", m).await
            && !w.may(mod_, "write", m).await
            && !w.may(mod_, "edit", server).await
    );
    assert!(!w.may(priya, "write", m).await && w.may(tomek, "write", m).await);
    assert_eq!(
        w.try_act(priya, "change", json!({"thing": m, "text": "ha"}))
            .await,
        Err("AN403".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_private_channel_is_for_its_role_and_a_ban_reaches_everywhere(db: PgPool) {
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
    let artists = w
        .make(
            priya,
            "create_role",
            json!({"place": server, "name": "artists", "rank": 5}),
        )
        .await;
    let studio = w
        .make(
            priya,
            "create_channel",
            json!({"place": server, "name": "studio", "only": artists}),
        )
        .await;
    assert!(!w.may(tomek, "see", studio).await && !w.may(tomek, "add", studio).await);
    w.act(
        priya,
        "give_role",
        json!({"role": artists, "person": tomek}),
    )
    .await;
    assert!(w.may(tomek, "see", studio).await && w.may(tomek, "add", studio).await);
    assert!(
        w.may(priya, "see", studio).await,
        "whoever runs the server isn't locked out"
    );
    // Something not shown looks like something that isn't there.
    assert_eq!(
        w.try_act(dae, "say", json!({"place": studio, "text": "hi"}))
            .await,
        Err("AN404".into())
    );
    assert_eq!(
        w.try_act(dae, "say", json!({"place": 999999, "text": "hi"}))
            .await,
        Err("AN404".into())
    );

    w.act(
        priya,
        "quiet_down",
        json!({"place": server, "person": tomek, "until": "2999-01-01"}),
    )
    .await;
    assert!(
        w.may(tomek, "see", studio).await
            && !w.may(tomek, "add", studio).await
            && !w.may(tomek, "add", general).await
    );
    w.say(tomek, tomek, "elsewhere he may").await;
    w.run("update may set until = now() - interval '1 second' where stand = 'self' and not yes")
        .await;
    assert!(w.may(tomek, "add", studio).await, "it ended by itself");

    let m = w.say(tomek, general, "spam").await;
    w.act(
        priya,
        "send_away",
        json!({"place": server, "person": tomek, "ban": true, "sweep": "1 hour", "why": "spam"}),
    )
    .await;
    assert!(!w.may(tomek, "see", general).await && !w.may(tomek, "see", server).await);
    assert_eq!(
        w.try_act(tomek, "join_in", json!({"place": server})).await,
        Err("AN404".into())
    );
    assert_eq!(
        w.one(format!("select count(*) from placed where thing = {m}"))
            .await,
        0
    );
    assert_eq!(
        w.ask(DEEDS, vec![Id(priya), Id(server), NoId, Count(1)])
            .await[0]["why"],
        "spam"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn nobody_reaches_above_themselves(db: PgPool) {
    let w = World::new(db);
    let [owner, high, low] = [
        w.person("owner").await,
        w.person("high").await,
        w.person("low").await,
    ];
    let (server, _) = w.community(owner, true).await;
    for p in [high, low] {
        w.act(p, "join_in", json!({"place": server})).await;
    }
    let admin = w.make(owner, "create_role", json!({"place": server, "name": "admin", "rank": 1, "acts": ["roles", "moderate", "rule"]})).await;
    let helper = w
        .make(
            owner,
            "create_role",
            json!({"place": server, "name": "helper", "rank": 9, "acts": ["moderate"]}),
        )
        .await;
    w.act(owner, "give_role", json!({"role": admin, "person": high}))
        .await;
    w.act(high, "give_role", json!({"role": helper, "person": low}))
        .await;
    let no = Err("AN403".to_owned());
    assert_eq!(
        w.try_act(high, "give_role", json!({"role": admin, "person": low}))
            .await,
        no
    );
    assert_eq!(
        w.try_act(low, "send_away", json!({"place": server, "person": high}))
            .await,
        no
    );
    assert_eq!(
        w.try_act(high, "send_away", json!({"place": server, "person": owner}))
            .await,
        no
    );
    assert_eq!(
        w.try_act(
            high,
            "allow",
            json!({"thing": server, "act": "manage", "stand": "self", "who": high})
        )
        .await,
        no
    );
    w.act(high, "send_away", json!({"place": server, "person": low}))
        .await;
    assert_eq!(
        w.one(format!("select count(*) from member where person = {low}"))
            .await,
        0,
        "with the roles they had"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn refusing_someone_holds_wherever_they_meet(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek] = [w.person("priya").await, w.person("tomek").await];
    let (server, general) = w.community(priya, true).await;
    w.act(tomek, "join_in", json!({"place": server})).await;
    let there = w.say(priya, general, "in the server").await;
    let page = w.say(priya, priya, "on her page").await;
    let words = async || {
        w.ask(PLACE, vec![Id(tomek), Id(general), NoId, Count(9)])
            .await
            .len()
    };
    assert_eq!(words().await, 1);
    w.act(priya, "block", json!({"who": tomek})).await;
    assert!(
        !w.may(tomek, "see", there).await
            && !w.may(tomek, "see", page).await
            && !w.may(tomek, "react", page).await
    );
    assert_eq!(words().await, 0);
    assert_eq!(
        w.try_act(tomek, "converse", json!({"with": [priya]})).await,
        Err("AN404".into())
    );
    // Taking it back gives nothing that wasn't there before.
    w.act(priya, "go_private", json!({})).await;
    w.act(priya, "block", json!({"who": tomek, "yes": false}))
        .await;
    assert!(w.may(tomek, "see", there).await && !w.may(tomek, "see", page).await);
    // Or only this: he may read, and not answer.
    w.act(
        priya,
        "block",
        json!({"who": tomek, "acts": ["add", "react"]}),
    )
    .await;
    assert!(w.may(tomek, "see", there).await && !w.may(tomek, "react", there).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_right_can_follow_from_something_being_true(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let (server, _) = w.community(priya, true).await;
    for p in [tomek, dae] {
        w.act(p, "join_in", json!({"place": server})).await;
    }
    let gamers = w
        .make(
            priya,
            "create_role",
            json!({"place": server, "name": "gamers", "rank": 50}),
        )
        .await;
    let arcade = w
        .make(
            priya,
            "create_channel",
            json!({"place": server, "name": "arcade", "only": gamers}),
        )
        .await;
    let ask = w.make(priya, "open_poll", json!({"place": server, "question": "what do you like", "options": ["games", "tea"], "answers": null})).await;
    let games = w.ask(POLL, vec![Id(priya), Id(ask)]).await[0]["answer"]
        .as_i64()
        .unwrap();
    // Whoever chose it has the role. Nothing has to run for that to be so.
    w.run(format!(
        "insert into includes values ({gamers}, 'chose', {games})"
    ))
    .await;
    assert!(!w.may(tomek, "see", arcade).await);
    w.act(tomek, "choose", json!({"poll": ask, "answers": [games]}))
        .await;
    assert!(w.may(tomek, "see", arcade).await && !w.may(dae, "see", arcade).await);
    w.act(tomek, "choose", json!({"poll": ask, "answers": []}))
        .await;
    assert!(!w.may(tomek, "see", arcade).await);
    // Groups of groups, even in a circle.
    let club = w
        .make(
            priya,
            "create_role",
            json!({"place": server, "name": "club", "rank": 60}),
        )
        .await;
    w.run(format!("insert into includes values ({gamers}, 'member', {club}), ({club}, 'member', {gamers}), ({club}, 'friend', {priya})")).await;
    assert!(!w.may(dae, "see", arcade).await);
    w.act(priya, "approve", json!({"person": dae})).await;
    w.act(dae, "approve", json!({"person": priya})).await;
    assert!(w.may(dae, "see", arcade).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn one_may_add_without_reading_or_wait_to_be_let_in(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let box_ = w
        .make(
            priya,
            "start_group",
            json!({"name": "suggestions", "people": []}),
        )
        .await;
    w.run(format!(
        "insert into may (thing, act, stand) values ({box_}, 'add', 'anyone')"
    ))
    .await;
    let note = w.say(tomek, box_, "more frogs").await;
    w.say(dae, box_, "fewer").await;
    assert!(
        w.ask(PLACE, vec![Id(tomek), Id(box_), NoId, Count(5)])
            .await
            .is_empty()
    );
    assert!(w.may(tomek, "write", note).await && !w.may(tomek, "see", box_).await);
    assert_eq!(
        w.ask(PLACE, vec![Id(priya), Id(box_), NoId, Count(5)])
            .await
            .len(),
        2
    );

    let (server, wall) = w.community(priya, true).await;
    w.run(format!(
        "insert into may (thing, act, stand) values ({wall}, 'suggest', 'anyone')"
    ))
    .await;
    assert_eq!(
        w.try_act(tomek, "say", json!({"place": server, "text": "x"}))
            .await,
        Err("AN403".into())
    );
    let held = w.say(tomek, wall, "may I").await;
    let sees = async |who: i64| {
        w.ask(PLACE, vec![Id(who), Id(wall), NoId, Count(5)])
            .await
            .len()
    };
    assert_eq!(
        (
            sees(tomek).await,
            sees(dae).await,
            w.may(dae, "see", held).await
        ),
        (1, 0, false)
    );
    assert_eq!(
        ids(&w.ask(HELD, vec![Id(priya), Id(wall)]).await, "thing"),
        [held]
    );
    w.act(priya, "let_stay", json!({"thing": held, "place": wall}))
        .await;
    assert_eq!((sees(dae).await, w.may(dae, "see", held).await), (1, true));
}

#[sqlx::test(migrations = "./migrations")]
async fn invites_run_out_and_give_roles(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let (server, general) = w.community(priya, false).await;
    let helper = w
        .make(
            priya,
            "create_role",
            json!({"place": server, "name": "helper", "rank": 9, "acts": ["moderate"]}),
        )
        .await;
    w.act(
        priya,
        "make_invite",
        json!({"place": server, "code": "frog", "uses": 1, "roles": [helper]}),
    )
    .await;
    assert_eq!(
        w.act(tomek, "use_invite", json!({"code": "frog"})).await,
        server
    );
    assert!(w.may(tomek, "moderate", general).await);
    assert_eq!(
        w.try_act(dae, "use_invite", json!({"code": "frog"})).await,
        Err("AN410".into())
    );
    assert_eq!(
        w.try_act(dae, "make_invite", json!({"place": server, "code": "mine"}))
            .await,
        Err("AN404".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn places_inside_each_other_and_places_with_many_ways_in(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek] = [w.person("priya").await, w.person("tomek").await];
    let a = w
        .make(priya, "start_group", json!({"name": "a", "people": []}))
        .await;
    let b = w
        .make(priya, "start_group", json!({"name": "b", "people": []}))
        .await;
    w.run(format!(
        "insert into placed (thing, place) values ({a}, {b}), ({b}, {a})"
    ))
    .await;
    let m = w.say(priya, a, "round and round").await;
    assert!(!w.may(tomek, "see", m).await && w.may(priya, "see", m).await);
    w.run(format!("insert into member values ({b}, {tomek})"))
        .await;
    assert!(w.may(tomek, "see", m).await, "through b, which a is in");
    // Twenty layers of two is a million paths and forty places.
    w.run(format!(
        "do $$ declare last bigint[] := array[{m}]; next bigint[]; t bigint; u bigint; begin
           for i in 1..20 loop
             next := '{{}}';
             for j in 1..2 loop
               insert into thing default values returning id into t; next := next || t;
               foreach u in array last loop insert into placed (thing, place) values (u, t); end loop;
             end loop;
             last := next;
           end loop; end $$"
    ))
    .await;
    let dae = w.person("dae").await;
    let started = std::time::Instant::now();
    assert!(!w.may(dae, "see", m).await);
    assert!(
        started.elapsed().as_millis() < 500,
        "{:?}",
        started.elapsed()
    );
}

/// Deleting any thing looks through every table that points at things; without an index each look reads the whole table.
#[sqlx::test(migrations = "./migrations")]
async fn every_pointer_has_an_index(db: PgPool) {
    let w = World::new(db);
    let bare = w
        .one(
            "select coalesce(jsonb_agg(c.conrelid::regclass || ' ' || c.conname), '[]') from pg_constraint c
             where c.contype = 'f' and c.confrelid = 'thing'::regclass and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indpred is null
               and i.indkey[0] = c.conkey[1])",
        )
        .await;
    assert_eq!(bare, json!([]));
}

/// `allowed` is `can` about many things at once. Worlds made at random, rings and refusals included, find where they differ.
#[sqlx::test(migrations = "./migrations")]
async fn asking_about_many_is_asking_about_each(db: PgPool) {
    let w = World::new(db);
    let world = "
        delete from thing where id <> 1;
        -- The ids are given out again, which never happens otherwise.
        delete from gone;
        insert into thing (id, author) select g, case when g > 10 and random() < 0.7 then 2 + floor(random() * 8)::int end from generate_series(2, 45) g order by g;
        insert into placed (thing, place, actor, shares, held, until)
          select t, p, 2 + floor(random() * 8)::int, random() < 0.9, random() < 0.1, case when random() < 0.1 then now() + (random() - 0.5) * interval '1 day' end
          from (select distinct 2 + floor(random() * 44)::int t, 11 + floor(random() * 35)::int p from generate_series(1, 55)) x where t <> p;
        insert into member (of, person) select distinct 11 + floor(random() * 35)::int, 2 + floor(random() * 8)::int from generate_series(1, 40);
        insert into approved select distinct a, b from (select 2 + floor(random() * 8)::int a, 2 + floor(random() * 8)::int b from generate_series(1, 25)) x where a <> b;
        insert into includes select distinct 11 + floor(random() * 35)::int, (array['member', 'friend', 'approved'])[1 + floor(random() * 3)::int], 2 + floor(random() * 44)::int from generate_series(1, 12);
        insert into refuses select distinct 2 + floor(random() * 8)::int, 2 + floor(random() * 8)::int, (array['enter', 'react'])[1 + floor(random() * 2)::int] from generate_series(1, 4);
        insert into may (thing, act, stand, who, reach, yes, until, weight)
          select case when random() < 0.05 then 1 else 2 + floor(random() * 44)::int end, (array['see', 'enter', 'manage', 'react'])[1 + floor(random() * 4)::int],
            (array['self', 'anyone', 'author', 'member', 'member', 'friend', 'approved'])[1 + floor(random() * 7)::int], 2 + floor(random() * 44)::int,
            (array['both', 'both', 'itself', 'inside'])[1 + floor(random() * 4)::int], random() < 0.7,
            case when random() < 0.1 then now() + (random() - 0.5) * interval '1 day' end,
            floor(random() * 4)::int - 1
          from generate_series(1, 45) on conflict do nothing;";
    let differ = "select coalesce(jsonb_agg(jsonb_build_array(p.me, a.act, i.inside, t.id)), '[]')
        from (select null::bigint me union all select generate_series(2, 9)) p, unnest('{see,react,write}'::text[]) a(act), (values (true), (false)) i(inside), thing t
        where can(p.me, a.act, t.id, i.inside) <> (t.id in (select x from allowed(p.me, a.act, array(select id from thing), i.inside) x))";
    let mut yes = 0;
    for seed in 0..16 {
        w.run(format!(
            "select setseed({}); {world}",
            f64::from(seed) / 60.0
        ))
        .await;
        assert_eq!(w.one(differ).await, json!([]), "seed {seed}");
        yes += w
            .one("select count(*) from generate_series(2, 9) p, thing t where can(p, 'see', t.id)")
            .await
            .as_i64()
            .unwrap();
    }
    assert!(
        yes > 500,
        "worlds where nobody may do anything show nothing: {yes}"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn everyone_but_the_muted(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let (server, general) = w.community(priya, true).await;
    for who in [tomek, dae] {
        w.act(who, "join_in", json!({"place": server})).await;
    }
    let muted = w
        .make(
            priya,
            "create_role",
            json!({"place": server, "name": "muted", "rank": 5}),
        )
        .await;
    w.act(priya, "give_role", json!({"role": muted, "person": dae}))
        .await;
    let rule = |weight: i32| json!({"thing": general, "act": "add", "stand": "member", "who": muted, "yes": false, "weight": weight});
    // Someone else's list of whom to keep out works the same way, by being a group.
    w.act(
        priya,
        "allow",
        json!({"thing": general, "act": "add", "stand": "member", "who": server}),
    )
    .await;
    w.act(priya, "allow", rule(0)).await;
    assert!(w.may(dae, "add", general).await, "of equal weight, yes");
    w.act(priya, "allow", rule(1)).await;
    assert!(!w.may(dae, "add", general).await && w.may(dae, "see", general).await);
    assert!(w.may(tomek, "add", general).await && w.may(priya, "add", general).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn someone_restricted_is_heard_once_agreed_to(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let post = w.say(priya, priya, "look").await;
    for (act, yes) in [("add", false), ("suggest", true)] {
        w.act(priya, "allow", json!({"thing": priya, "act": act, "stand": "self", "who": tomek, "yes": yes, "reach": "inside"})).await;
    }
    let his = w.say(tomek, post, "hm").await;
    let hers = w.say(dae, post, "nice").await;
    let seen = async |who: i64| {
        ids(
            &w.ask(PLACE, vec![Id(who), Id(post), NoId, Count(9)]).await,
            "thing",
        )
    };
    assert_eq!(seen(tomek).await, [hers, his]);
    assert_eq!(seen(dae).await, [hers]);
    w.act(priya, "let_stay", json!({"thing": his, "place": post}))
        .await;
    assert_eq!(seen(dae).await, [hers, his]);
}

#[sqlx::test(migrations = "./migrations")]
async fn people_write_their_own_name_and_nobody_elses(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    w.act(priya, "rename", json!({"thing": priya, "name": "Priya R"}))
        .await;
    w.act(priya, "change", json!({"thing": priya, "text": "potter"}))
        .await;
    let post = w.say(priya, priya, "mine").await;
    let answer = w.say(tomek, post, "hello").await;
    for (by, act, args) in [
        (tomek, "rename", json!({"thing": priya, "name": "x"})),
        (tomek, "change", json!({"thing": priya, "text": "x"})),
        (priya, "change", json!({"thing": answer, "text": "x"})),
    ] {
        assert_eq!(w.try_act(by, act, args).await, Err("AN403".to_owned()));
    }
    assert_eq!(
        w.one(format!(
            "select to_jsonb(name) from named where thing = {priya}"
        ))
        .await,
        json!("Priya R")
    );
}

/// What may not be done with an act is refused by whoever keeps order above, whatever anybody nearer says.
#[sqlx::test(migrations = "./migrations")]
async fn an_act_can_be_ruled_out_by_what_it_is_done_with(db: PgPool) {
    let w = World::new(db);
    let [ada, bo, cy] = [
        w.person("ada").await,
        w.person("bo").await,
        w.person("cy").await,
    ];
    let (server, general) = w.community(ada, true).await;
    let (other, _) = w.community(ada, true).await;
    for p in [bo, cy] {
        for s in [server, other] {
            w.act(p, "join_in", json!({"place": s})).await;
        }
    }
    let post = w.say(bo, general, "a post").await;
    let no = || Err("AN403".to_owned());
    let against = json!({"thing": server, "act": "vote", "given": "$.value < 0"});
    assert_eq!(w.try_act(bo, "allow_with", against.clone()).await, no());
    w.act(ada, "allow_with", against).await;
    let vote = async |who, thing, value: Value| {
        w.try_act(who, "vote", json!({"thing": thing, "value": value}))
            .await
    };
    assert_eq!(vote(cy, post, json!(-1)).await, no());
    // Nor as text, nor by whoever owns the place.
    assert_eq!(vote(cy, post, json!("-7")).await, no());
    assert_eq!(vote(ada, post, json!(-1)).await, no());
    assert_eq!(vote(cy, post, json!(1)).await, Ok(Value::Null));
    // What's elsewhere as well is ruled by those places too: it takes all of them.
    let may = async |who, act: &'static str, thing| {
        w.ask(MAY, vec![Id(who), Id(thing), Texts(vec![act])]).await[0]["yes"].clone()
    };
    assert_eq!(may(cy, "vote {\"value\": -1}", post).await, false);
    assert_eq!(may(cy, "vote {\"value\": 1}", post).await, true);
    assert_eq!(may(cy, "vote {oh", post).await, false);
    w.act(ada, "put", json!({"thing": general, "place": other}))
        .await;
    assert_eq!(may(cy, "vote {\"value\": -1}", post).await, true);
    w.act(ada, "take_out", json!({"thing": general, "place": other}))
        .await;
    // Its author has say over the post, and can only add to what's ruled out.
    w.act(
        bo,
        "allow_with",
        json!({"thing": post, "act": "vote", "given": "$.value < 0", "yes": true}),
    )
    .await;
    w.act(
        bo,
        "allow_with",
        json!({"thing": post, "act": "emoji", "given": "$.emoji == \"x\""}),
    )
    .await;
    assert_eq!(vote(cy, post, json!(-1)).await, no());
    assert_eq!(
        w.try_act(cy, "emoji", json!({"thing": post, "emoji": "x"}))
            .await,
        no()
    );
    w.act(cy, "emoji", json!({"thing": post, "emoji": "y"}))
        .await;
    // Some can be spared, by the same place.
    w.act(
        ada,
        "allow_with",
        json!({"thing": server, "act": "vote", "given": "$.value < 0", "stand": "self", "who": cy, "yes": true}),
    )
    .await;
    assert_eq!(vote(cy, post, json!(-1)).await, Ok(Value::Null));
    assert_eq!(vote(bo, post, json!(-1)).await, no());
    w.act(
        ada,
        "no_rule_with",
        json!({"thing": server, "act": "vote", "given": "$.value < 0"}),
    )
    .await;
    assert_eq!(vote(bo, post, json!(-1)).await, Ok(Value::Null));
    // By the key of something, as it was sent, however it's written.
    let key = w
        .one(format!("select key from thing where id = {cy}"))
        .await;
    let key = key.as_str().unwrap();
    w.act(
        ada,
        "allow_with",
        json!({"thing": server, "act": "say", "given": format!("$.mentions[*] == \"{key}\"")}),
    )
    .await;
    for k in [
        key.to_owned(),
        format!("{}{}", &key[..9], key[9..].to_uppercase()),
    ] {
        assert_eq!(
            w.try_act(
                bo,
                "say",
                json!({"place": general, "text": "hey", "mentions": [k]})
            )
            .await,
            no()
        );
    }
    w.act(bo, "say", json!({"place": general, "text": "hey"}))
        .await;
    for bad in ["$.value <", "", "value"] {
        let args = json!({"thing": server, "act": "vote", "given": bad});
        assert_eq!(
            w.try_act(ada, "allow_with", args).await,
            Err("AN400".into()),
            "{bad}"
        );
    }
}
