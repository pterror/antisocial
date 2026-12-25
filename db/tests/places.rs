//! What people do with a place without being makers.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

async fn members(w: &World, group: i64) -> i64 {
    w.one(format!("select count(*) from member where of = {group}"))
        .await
        .as_i64()
        .unwrap()
}

#[sqlx::test(migrations = "./migrations")]
async fn a_group_is_run_by_the_people_in_it(db: PgPool) {
    let w = World::new(db);
    let [a, b, c, d] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
        w.person("d").await,
    ];
    let group = w
        .make(a, "start_group", json!({"name": "us", "people": [b, c, d]}))
        .await;
    let words = w.say(c, group, "mine").await;
    w.act(
        b,
        "send_away",
        json!({"place": group, "person": d, "ban": true}),
    )
    .await;
    assert_eq!(members(&w, group).await, 3);
    assert!(!w.may(d, "see", group).await);
    assert_eq!(
        w.try_act(d, "send_away", json!({"place": group, "person": a}))
            .await,
        Err("AN404".into())
    );
    // Words stay their author's, and sweeping them away isn't part of it.
    assert_eq!(
        w.try_act(b, "remove", json!({"thing": words})).await,
        Err("AN403".into())
    );
    assert_eq!(
        w.try_act(
            b,
            "send_away",
            json!({"place": group, "person": c, "sweep": "1 day"})
        )
        .await,
        Err("AN403".into())
    );
    // They change its rules: from now on only a keeps order. And not so that nobody could.
    assert_eq!(w.try_act(b, "no_rule", json!({"thing": group, "act": "rule", "stand": "member", "who": group, "reach": "itself"})).await, Err("AN409".into()));
    w.act(
        b,
        "allow",
        json!({"thing": group, "act": "moderate", "stand": "self", "who": a}),
    )
    .await;
    w.act(
        b,
        "allow",
        json!({"thing": group, "act": "rule", "stand": "self", "who": a}),
    )
    .await;
    w.act(
        a,
        "no_rule",
        json!({"thing": group, "act": "expel", "stand": "member", "who": group, "reach": "itself"}),
    )
    .await;
    w.act(
        a,
        "no_rule",
        json!({"thing": group, "act": "rule", "stand": "member", "who": group, "reach": "itself"}),
    )
    .await;
    assert_eq!(
        w.try_act(b, "send_away", json!({"place": group, "person": a}))
            .await,
        Err("AN403".into())
    );
    w.act(a, "remove", json!({"thing": words})).await;
    w.act(a, "send_away", json!({"place": group, "person": c}))
        .await;
    assert_eq!(members(&w, group).await, 2);

    // Or run by some of them from the start.
    let led = w
        .make(
            a,
            "start_group",
            json!({"name": "led", "people": [b, c], "run_by": [b]}),
        )
        .await;
    assert_eq!(
        w.try_act(a, "send_away", json!({"place": led, "person": c}))
            .await,
        Err("AN403".into())
    );
    w.act(b, "send_away", json!({"place": led, "person": a}))
        .await;
    assert_eq!(
        w.try_act(
            a,
            "start_group",
            json!({"name": "x", "people": [b], "run_by": [c]})
        )
        .await,
        Err("AN400".into())
    );
    // In a community, someone of the same rank is still out of reach.
    let (place, _) = w.community(a, true).await;
    let mods = w
        .make(
            a,
            "create_role",
            json!({"place": place, "name": "mods", "rank": 3, "acts": ["moderate"]}),
        )
        .await;
    for p in [b, c] {
        w.act(p, "join_in", json!({"place": place})).await;
        w.act(a, "give_role", json!({"role": mods, "person": p}))
            .await;
    }
    assert_eq!(
        w.try_act(b, "send_away", json!({"place": place, "person": c}))
            .await,
        Err("AN403".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_place_filters_what_is_said_in_it(db: PgPool) {
    let w = World::new(db);
    let [owner, sam] = [w.person("owner").await, w.person("sam").await];
    let (place, channel) = w.community(owner, true).await;
    w.act(sam, "join_in", json!({"place": place})).await;
    let add = async |args: Value| w.make(owner, "add_filter", args).await;
    let f = add(json!({"place": place, "what": "frog soup", "why": "we like frogs"})).await;
    add(json!({"place": place, "how": "pattern", "what": "https?://", "does": "hold"})).await;
    add(json!({"place": channel, "how": "text", "what": "NEWT", "does": "tell"})).await;
    let says = async |text: &str| {
        w.try_act(sam, "say", json!({"place": channel, "text": text}))
            .await
    };
    assert_eq!(says("I had frog and soup").await, Err("AN403".into()));
    let fine = says("I had a newton").await.unwrap().as_i64().unwrap();
    assert_eq!(w.one(format!("select count(*) from notice where person = {owner} and why = 'filter' and item = {fine}")).await, 1);
    // An edit is something said too, a name, a comment deep inside, and what a maker's kind says.
    assert_eq!(
        w.try_act(sam, "change", json!({"thing": fine, "text": "frog soup"}))
            .await,
        Err("AN403".into())
    );
    assert_eq!(
        w.try_act(sam, "say", json!({"place": fine, "name": "frog soup"}))
            .await,
        Err("AN403".into())
    );
    let mut m = w.maker(owner, "kitchen").await;
    sqlx::Executor::execute(&mut m, include_str!("../examples/kitchen.sql"))
        .await
        .unwrap();
    assert_eq!(
        w.try_act(
            sam,
            "kitchen.write_down",
            json!({"place": channel, "name": "dinner", "steps": "make frog soup"})
        )
        .await,
        Err("AN403".into())
    );
    // Somewhere else it can be said, and those who keep order can say it here.
    w.say(sam, sam, "frog soup").await;
    w.say(owner, channel, "no frog soup please").await;
    // Held until someone lets it stay.
    let held = says("see https://example.org")
        .await
        .unwrap()
        .as_i64()
        .unwrap();
    assert!(w.may(sam, "see", held).await && !w.may(None, "see", held).await);
    assert_eq!(
        w.ask(HELD, vec![Id(owner), Id(channel), NoId, Count(10)])
            .await
            .len(),
        1
    );
    w.act(owner, "let_stay", json!({"thing": held, "place": channel}))
        .await;
    assert!(w.may(None, "see", held).await);
    assert_eq!(w.ask(FILTERS, vec![Id(owner), Id(place)]).await.len(), 2);
    assert_eq!(w.ask(FILTERS, vec![Id(sam), Id(place)]).await.len(), 0);
    assert_eq!(
        w.try_act(sam, "no_filter", json!({"id": f})).await,
        Err("AN403".into())
    );
    assert_eq!(
        w.try_act(
            owner,
            "add_filter",
            json!({"place": place, "how": "pattern", "what": "("})
        )
        .await,
        Err("AN400".into())
    );
    w.act(owner, "no_filter", json!({"id": f})).await;
    says("frog soup").await.unwrap();
}

#[sqlx::test(migrations = "./migrations")]
async fn several_people_appear_as_one(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let (place, channel) = w.community(a, true).await;
    for p in [b, c] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let shop = w
        .make(
            a,
            "create_profile",
            json!({"name": "The Pond Shop", "about": "nets", "people": [b]}),
        )
        .await;
    assert_eq!(
        w.try_act(b, "appear_as", json!({"profile": shop})).await,
        Err("AN403".into())
    );
    w.act(b, "join_in", json!({"place": shop})).await;
    w.act(b, "appear_as", json!({"profile": shop})).await;
    w.act(a, "appear_as", json!({"profile": shop, "place": channel}))
        .await;
    assert_eq!(
        w.try_act(c, "appear_as", json!({"profile": shop})).await,
        Err("AN403".into())
    );
    for p in [a, b, c] {
        w.say(p, channel, "hi").await;
    }
    let names = async || {
        let mut n: Vec<_> = w
            .ask(PLACE, vec![Id(c), Id(channel), NoId, Count(10)])
            .await
            .iter()
            .map(|r| r["author_name"].as_str().unwrap().to_owned())
            .collect();
        n.sort();
        n
    };
    assert_eq!(names().await, ["The Pond Shop", "The Pond Shop", "c"]);
    // Any of them changes it for all.
    w.act(b, "rename", json!({"thing": shop, "name": "Pond & Co"}))
        .await;
    w.act(
        b,
        "change",
        json!({"thing": shop, "text": "nets and buckets"}),
    )
    .await;
    assert_eq!(names().await, ["Pond & Co", "Pond & Co", "c"]);
    let page = &w.ask(PERSON, vec![Id(c), Id(b), NoId]).await[0];
    assert_eq!(
        [&page["name"], &page["about"], &page["profile"]],
        [
            &json!("Pond & Co"),
            &json!("nets and buckets"),
            &json!(shop)
        ]
    );
    let list = w
        .ask(MEMBERS, vec![Id(a), Id(place), NoText, NoId, Count(10)])
        .await;
    assert_eq!(
        list.iter()
            .map(|m| m["name"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["Pond & Co", "a", "c"]
    );
    // And someone no longer one of them doesn't.
    w.act(a, "send_away", json!({"place": shop, "person": b}))
        .await;
    assert_eq!(names().await, ["Pond & Co", "b", "c"]);
    w.act(a, "appear_as", json!({"profile": null, "place": channel}))
        .await;
    assert_eq!(names().await, ["a", "b", "c"]);
}

async fn settle(w: &World) -> i64 {
    let mut n = 0;
    loop {
        let did = w.one("select run_later()").await.as_i64().unwrap();
        n += did;
        if did == 0 {
            return n;
        }
        assert!(n < 100_000);
    }
}
async fn said(w: &World, place: i64, text: &str) -> i64 {
    w.one(format!("select count(*) from placed p join said s using (thing) where p.place = {place} and s.body like '{text}'")).await.as_i64().unwrap()
}

#[sqlx::test(migrations = "./migrations")]
async fn when_this_happens_do_that(db: PgPool) {
    let w = World::new(db);
    let [owner, sam, eve] = [
        w.person("owner").await,
        w.person("sam").await,
        w.person("eve \"$thing\"").await,
    ];
    let (place, channel) = w.community(owner, true).await;
    let best = w
        .make(
            owner,
            "create_channel",
            json!({"place": place, "name": "best"}),
        )
        .await;
    let rule = async |who, args: Value| w.try_act(who, "when_then", args).await;
    rule(owner, json!({"place": place, "what": "member", "act": "say", "args": {"place": channel, "text": "welcome {name}", "mentions": ["$by"]}})).await.unwrap();
    rule(owner, json!({"place": place, "what": "member", "ends": true, "act": "say", "args": {"place": channel, "text": "bye {name}"}})).await.unwrap();
    rule(owner, json!({"place": channel, "what": "liked", "at_least": {"liked": 2}, "once": true, "act": "put", "args": {"thing": "$thing", "place": best, "shares": false}})).await.unwrap();
    let mine = rule(sam, json!({"place": channel, "what": "placed", "words": "buckets", "act": "like", "args": {"thing": "$thing"}})).await.unwrap();
    for p in [sam, eve] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    settle(&w).await;
    assert_eq!(
        [
            said(&w, channel, "welcome sam").await,
            said(&w, channel, "welcome eve \"$thing\"").await
        ],
        [1, 1]
    );
    let post = w.say(owner, channel, "buckets for sale").await;
    w.say(owner, channel, "nets for sale").await;
    settle(&w).await;
    assert_eq!(w.one("select count(*) from liked").await, 1);
    assert_eq!(
        w.one(format!("select count(*) from placed where place = {best}"))
            .await,
        0
    );
    w.act(eve, "like", json!({"thing": post})).await;
    w.act(owner, "like", json!({"thing": post})).await;
    settle(&w).await;
    assert_eq!(
        w.one(format!(
            "select count(*) from placed where place = {best} and thing = {post}"
        ))
        .await,
        1
    );
    w.act(eve, "leave", json!({"place": place})).await;
    settle(&w).await;
    assert_eq!(said(&w, channel, "bye eve%").await, 1);

    // Each hears only of what they may see, and does only what they may do.
    let private = w.make(owner, "create_channel", json!({"place": place, "name": "p", "only": w.make(owner, "create_role", json!({"place": place, "name": "r", "rank": 3})).await})).await;
    rule(sam, json!({"place": place, "what": "placed", "act": "say", "args": {"place": sam, "text": "something was said"}})).await.unwrap();
    rule(
        sam,
        json!({"place": place, "what": "placed", "act": "remove", "args": {"thing": "$thing"}}),
    )
    .await
    .unwrap();
    w.say(owner, private, "secret").await;
    settle(&w).await;
    assert_eq!(said(&w, sam, "something was said").await, 0);
    let stays = w.say(owner, channel, "stays").await;
    settle(&w).await;
    assert_eq!(said(&w, sam, "something was said").await, 1);
    assert!(w.may(sam, "see", stays).await);
    assert!(
        w.one(format!(
            "select count(*) from notice where person = {sam} and why like 'not done: remove%'"
        ))
        .await
        .as_i64()
            >= Some(1)
    );
    assert_eq!(
        rule(
            eve,
            json!({"place": private, "what": "placed", "act": "like"})
        )
        .await,
        Err("AN404".into())
    );
    assert_eq!(
        rule(
            eve,
            json!({"place": eve, "what": "nonsense", "act": "like"})
        )
        .await,
        Err("AN404".into())
    );

    // Whose rules it is can take away anyone's there.
    assert_eq!(w.ask(WHENEVERS, vec![Id(sam), NoId]).await.len(), 3);
    assert_eq!(
        w.ask(WHENEVERS, vec![Id(owner), Id(channel)]).await.len(),
        2
    );
    assert_eq!(
        w.try_act(eve, "no_when", json!({"id": mine})).await,
        Err("AN403".into())
    );
    w.act(owner, "no_when", json!({"id": mine})).await;
}

/// Rules that set each other off stop, and so does someone with too many of them.
#[sqlx::test(migrations = "./migrations")]
async fn rules_that_go_round_stop(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let echo =
        json!({"place": a, "what": "placed", "act": "say", "args": {"place": a, "text": "echo"}});
    w.act(
        a,
        "allow",
        json!({"thing": a, "act": "add", "stand": "anyone"}),
    )
    .await;
    w.act(a, "when_then", echo.clone()).await;
    w.say(b, a, "hello").await;
    settle(&w).await;
    assert_eq!(said(&w, a, "echo").await, 10);
    w.run("update bound set n = 3 where what = 'steps'").await;
    w.say(b, a, "hello").await;
    settle(&w).await;
    assert_eq!(said(&w, a, "echo").await, 13);
    // Two of them double at each step. The hour's limit ends that, and says so once.
    w.act(a, "when_then", echo.clone()).await;
    w.run(format!("update bound set n = 1000000 where what = 'steps'; insert into bound values ('runs an hour', {a}, 300), ('rules', {a}, 2)")).await;
    w.say(b, a, "hello").await;
    settle(&w).await;
    assert_eq!(said(&w, a, "echo").await, 300);
    assert_eq!(
        w.one(format!(
            "select count(*) from notice where person = {a} and why like '%more in an hour%'"
        ))
        .await,
        1
    );
    assert_eq!(w.try_act(a, "when_then", echo).await, Err("AN403".into()));
}

/// What a maker brings can be waited for, and be what's done.
#[sqlx::test(migrations = "./migrations")]
async fn rules_know_what_makers_bring(db: PgPool) {
    let w = World::new(db);
    let [cook, a] = [w.person("cook").await, w.person("a").await];
    let mut m = w.maker(cook, "kitchen").await;
    sqlx::Executor::execute(&mut m, include_str!("../examples/kitchen.sql"))
        .await
        .unwrap();
    let r = w
        .make(
            a,
            "kitchen.write_down",
            json!({"place": a, "name": "egg", "steps": "boil"}),
        )
        .await;
    w.act(a, "when_then", json!({"place": a, "what": "kitchen.cooked", "fits": {"stars": 5}, "act": "kitchen.write_down",
        "args": {"place": a, "name": "again", "steps": "as {name} did"}})).await;
    w.act(cook, "kitchen.cook", json!({"recipe": r, "stars": 4}))
        .await;
    settle(&w).await;
    assert_eq!(w.one("select count(*) from kitchen.recipe").await, 1);
    w.run("delete from kitchen.cooked").await;
    w.act(cook, "kitchen.cook", json!({"recipe": r, "stars": 5}))
        .await;
    settle(&w).await;
    assert_eq!(
        w.one("select jsonb_agg(steps order by thing) from kitchen.recipe")
            .await,
        json!(["boil", "as cook did"])
    );
}

/// One of someone's rules whose act never ends is stopped, told of, and not tried again.
#[sqlx::test(migrations = "./migrations")]
async fn what_never_ends_is_not_tried_for_ever(db: PgPool) {
    let w = World::new(db);
    let [cook, a] = [w.person("cook").await, w.person("a").await];
    let mut m = w.maker(cook, "kitchen").await;
    sqlx::Executor::execute(&mut m, "create function kitchen.stubborn() returns void language plpgsql as $$ begin
          for i in 1..60 loop begin perform pg_sleep(1); exception when query_canceled then null; end; end loop; end $$;
        select add_act('kitchen.stubborn', 'kitchen.stubborn')").await.unwrap();
    w.run("update bound set n = 1 where what like 'seconds%'")
        .await;
    w.act(
        a,
        "do_later",
        json!({"at": "2020-01-01", "act": "kitchen.stubborn"}),
    )
    .await;
    w.act(
        a,
        "do_later",
        json!({"at": "2020-01-02", "act": "say", "args": {"place": a, "text": "after"}}),
    )
    .await;
    let minding = async {
        loop {
            w.one("select mind_makers()").await;
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
    };
    let working = async {
        assert!(
            sqlx::query("select run_later()")
                .execute(&w.db)
                .await
                .is_err()
        );
        // Until the server hears of it, it may start on it again.
        while sqlx::query("select run_later()")
            .execute(&w.db)
            .await
            .is_err()
        {}
        settle(&w).await;
    };
    tokio::select! { () = minding => unreachable!(), () = working => () }
    assert_eq!(said(&w, a, "after").await, 1);
    assert_eq!(
        w.one(format!(
            "select count(*) from notice where person = {a} and why like '%took too long'"
        ))
        .await,
        1
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn somebodys_own_page_is_shared(db: PgPool) {
    let w = World::new(db);
    let [ada, bo, cy] = [
        w.person("ada").await,
        w.person("bo").await,
        w.person("cy").await,
    ];
    let before = w.say(ada, ada, "from before").await;
    assert_eq!(
        w.try_act(bo, "say", json!({"place": ada, "text": "x"}))
            .await,
        Err("AN403".into())
    );
    w.act(ada, "share_profile", json!({"people": [bo]})).await;
    // Not before they've agreed to it.
    assert_eq!(
        w.try_act(bo, "appear_as", json!({"profile": ada})).await,
        Err("AN403".into())
    );
    w.act(bo, "join_in", json!({"place": ada})).await;
    w.act(bo, "appear_as", json!({"profile": ada, "place": ada}))
        .await;
    let post = w.say(bo, ada, "by both of us").await;
    let page = w.ask(PLACE, vec![Id(cy), Id(ada), NoId, Count(10)]).await;
    let names: Vec<_> = page
        .iter()
        .map(|r| {
            (
                r["thing"].as_i64().unwrap(),
                r["author_name"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(names, [(post, "ada"), (before, "ada")]);
    w.act(bo, "rename", json!({"thing": ada, "name": "ada & bo"}))
        .await;
    // It stays hers: he can't let others in, nor read or change what else is hers.
    for (act, args) in [
        ("share_profile", json!({"people": [cy]})),
        ("say", json!({"place": bo, "text": "still his own"})),
    ] {
        w.act(bo, act, args).await;
    }
    assert!(
        !w.may(bo, "invite", ada).await
            && !w.may(bo, "manage", ada).await
            && !w.may(bo, "write", before).await
    );
    assert_eq!(
        w.try_act(cy, "join_in", json!({"place": ada})).await,
        Err("AN403".into())
    );
    w.act(ada, "share_profile", json!({"people": [bo], "yes": false}))
        .await;
    assert_eq!(
        w.try_act(bo, "say", json!({"place": ada, "text": "x"}))
            .await,
        Err("AN403".into())
    );
    let page = w.ask(PLACE, vec![Id(cy), Id(ada), NoId, Count(10)]).await;
    assert_eq!(page[0]["author_name"], "bo");
    // Whoever leaves by themselves doesn't appear as it any more either.
    w.act(ada, "share_profile", json!({"people": [cy]})).await;
    w.act(cy, "join_in", json!({"place": ada})).await;
    w.act(cy, "appear_as", json!({"profile": ada})).await;
    w.act(cy, "leave", json!({"place": ada})).await;
    assert_eq!(
        w.one(format!(
            "select to_jsonb(count(*)) from known_as where person = {cy} and profile is not null"
        ))
        .await,
        0
    );
}
