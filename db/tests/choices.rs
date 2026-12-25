//! What people and places choose for themselves: who sees private parts, what a block hides, how long things are kept,
//! what becomes of one's words.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

async fn texts(w: &World, who: i64, place: i64) -> Vec<String> {
    let rows = w
        .ask(PLACE, vec![Id(who), Id(place), NoId, Count(100)])
        .await;
    rows.iter()
        .filter_map(|r| r["body"].as_str().map(str::to_owned))
        .collect()
}
/// `can`, `allowed` and the listing of the place agree.
async fn agree(w: &World, who: i64, place: i64) {
    let rows = w.one(format!("select coalesce(jsonb_agg(jsonb_build_array(p.thing, can({who}, 'see', p.thing), p.thing in (select x from allowed({who}, 'see', array[p.thing]) x),
        p.thing in (select c.thing from contents({who}, {place}) c))), '[]') from placed p where p.place = {place} and p.shares")).await;
    for r in rows.as_array().unwrap() {
        assert!(r[1] == r[2] && r[2] == r[3], "{who} in {place}: {r}");
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn who_runs_a_place_sees_its_private_parts_if_it_says_so(db: PgPool) {
    let w = World::new(db);
    let [owner, admin, few, other] = [
        w.person("owner").await,
        w.person("admin").await,
        w.person("few").await,
        w.person("other").await,
    ];
    let (place, _) = w.community(owner, true).await;
    for p in [admin, few, other] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let admins = w
        .make(
            owner,
            "create_role",
            json!({"place": place, "name": "admins", "rank": 1, "acts": ["manage"]}),
        )
        .await;
    let some = w
        .make(
            owner,
            "create_role",
            json!({"place": place, "name": "few", "rank": 5}),
        )
        .await;
    w.act(owner, "give_role", json!({"role": admins, "person": admin}))
        .await;
    w.act(owner, "give_role", json!({"role": some, "person": few}))
        .await;
    let private = w
        .make(
            owner,
            "create_channel",
            json!({"place": place, "name": "private", "only": some}),
        )
        .await;
    w.say(few, private, "between us").await;
    let sees = async |who| {
        agree(&w, who, private).await;
        w.may(who, "see", private).await
    };
    // As it was: its owner does, and those who run it by a role don't.
    assert_eq!(
        [
            sees(owner).await,
            sees(admin).await,
            sees(few).await,
            sees(other).await
        ],
        [true, false, true, false]
    );
    w.act(owner, "oversee", json!({"place": place, "yes": true}))
        .await;
    assert_eq!(
        [
            sees(owner).await,
            sees(admin).await,
            sees(few).await,
            sees(other).await
        ],
        [true, true, true, false]
    );
    // Also for a role made afterwards.
    let more = w
        .make(
            owner,
            "create_role",
            json!({"place": place, "name": "more admins", "rank": 2, "acts": ["manage"]}),
        )
        .await;
    w.act(owner, "give_role", json!({"role": more, "person": other}))
        .await;
    assert!(sees(other).await);
    // Nobody but those it's for.
    w.act(owner, "oversee", json!({"place": place, "yes": false}))
        .await;
    assert_eq!(
        [
            sees(owner).await,
            sees(admin).await,
            sees(few).await,
            sees(other).await
        ],
        [false, false, true, false]
    );
    assert!(w.may(owner, "manage", private).await && w.may(owner, "see", place).await);
    // Someone sent away from the whole is out of its private parts too, whatever is said there.
    w.act(owner, "oversee", json!({"place": place, "yes": null}))
        .await;
    assert_eq!(
        [sees(owner).await, sees(admin).await, sees(few).await],
        [true, false, true]
    );
    assert_eq!(
        w.try_act(few, "oversee", json!({"place": place, "yes": true}))
            .await,
        Err("AN403".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_block_hides_me_where_i_say(db: PgPool) {
    let w = World::new(db);
    let [priya, sam, owner, fourth] = [
        w.person("priya").await,
        w.person("sam").await,
        w.person("owner").await,
        w.person("fourth").await,
    ];
    let (place, channel) = w.community(owner, true).await;
    for p in [priya, sam, fourth] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let group = w
        .make(
            owner,
            "start_group",
            json!({"name": "three", "people": [priya, sam]}),
        )
        .await;
    let (hers, hers_channel) = w.community(priya, true).await;
    w.act(sam, "join_in", json!({"place": hers})).await;
    w.say(priya, priya, "on my page").await;
    let here = w.say(priya, channel, "in the channel").await;
    w.say(priya, group, "in the group").await;
    w.say(priya, hers_channel, "in my own place").await;
    let sees = async || {
        for p in [priya, channel, group, hers_channel] {
            agree(&w, sam, p).await;
        }
        [
            texts(&w, sam, priya).await.len(),
            texts(&w, sam, channel).await.len(),
            texts(&w, sam, group).await.len(),
            texts(&w, sam, hers_channel).await.len(),
        ]
    };
    assert_eq!(sees().await, [1, 1, 1, 1]);
    // As it was: hidden everywhere.
    w.act(priya, "block", json!({"who": sam})).await;
    assert_eq!(sees().await, [0, 0, 0, 0]);
    // Only where they'd come to me.
    w.act(priya, "block", json!({"who": sam, "shared": false}))
        .await;
    assert_eq!(sees().await, [0, 1, 1, 1]);
    assert!(
        !w.may(sam, "react", here).await
            && !w.may(sam, "reach", priya).await
            && !w.may(sam, "see", priya).await
    );
    assert_eq!(
        w.try_act(sam, "like", json!({"thing": here})).await,
        Err("AN403".into())
    );
    // Someone else's block isn't loosened by it.
    w.say(fourth, channel, "from the fourth").await;
    w.act(fourth, "block", json!({"who": sam})).await;
    assert_eq!(texts(&w, sam, channel).await, ["in the channel"]);
    w.act(priya, "block", json!({"who": sam, "yes": false}))
        .await;
    assert_eq!(sees().await[0], 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_place_says_how_long_it_keeps_things(db: PgPool) {
    let w = World::new(db);
    let owner = w.person("owner").await;
    let (place, channel) = w.community(owner, true).await;
    let (_, elsewhere) = w.community(owner, true).await;
    let mut things = vec![];
    for c in [channel, elsewhere] {
        let [edited, removed] = [
            w.say(owner, c, "first").await,
            w.say(owner, c, "gone soon").await,
        ];
        w.act(owner, "change", json!({"thing": edited, "text": "second"}))
            .await;
        w.act(
            owner,
            "remove",
            json!({"thing": removed, "why": "it said something"}),
        )
        .await;
        things.push([edited, removed]);
    }
    let kept = async |t: i64| {
        w.one(format!("select count(*) from history where thing = {t}"))
            .await
            .as_i64()
            .unwrap()
    };
    let sweep = async || while w.one("select forget_old(3)").await == json!(false) {};
    sweep().await;
    assert_eq!([kept(things[0][0]).await, kept(things[0][1]).await], [1, 1]);
    // The channel is in the place, and says nothing of its own.
    w.act(
        owner,
        "keep_for",
        json!({"place": place, "what": "changed", "lasts": "0"}),
    )
    .await;
    w.act(
        owner,
        "keep_for",
        json!({"place": place, "what": "removed", "lasts": "30 days"}),
    )
    .await;
    sweep().await;
    assert_eq!([kept(things[0][0]).await, kept(things[0][1]).await], [0, 1]);
    w.run("update gone set at = at - interval '31 days'; update fade set at = at - interval '31 days'").await;
    sweep().await;
    assert_eq!(kept(things[0][1]).await, 0);
    assert_eq!(
        w.one(format!(
            "select why from deed where thing = {} and did = 'removed'",
            things[0][1]
        ))
        .await,
        Value::Null
    );
    assert_eq!([kept(things[1][0]).await, kept(things[1][1]).await], [1, 1]);
    // What it said still holds for what was in it, once it's gone itself; something nearer goes first.
    w.act(
        owner,
        "keep_for",
        json!({"place": channel, "what": "removed", "lasts": "1 day"}),
    )
    .await;
    let last = w.say(owner, channel, "last").await;
    w.act(owner, "remove", json!({"thing": place})).await;
    sweep().await;
    assert_eq!(kept(last).await, 1);
    w.run(
        "update gone set at = at - interval '2 days'; update fade set at = at - interval '2 days'",
    )
    .await;
    sweep().await;
    assert!(kept(last).await == 0 && kept(place).await > 0);
    // The world's own is for everywhere that says nothing.
    w.run("insert into keeping values (1, 'changed', '0'), (1, 'removed', '0')")
        .await;
    sweep().await;
    assert_eq!([kept(things[1][0]).await, kept(things[1][1]).await], [0, 0]);
}

/// priya's words in a channel, with a reply in one of them, and on her page, with sam's there too.
async fn wrote(w: &World) -> [i64; 9] {
    let [priya, sam, owner] = [
        w.person("priya").await,
        w.person("sam").await,
        w.person("owner").await,
    ];
    w.act(
        priya,
        "allow",
        json!({"thing": priya, "act": "add", "stand": "anyone"}),
    )
    .await;
    let (place, channel) = w.community(owner, true).await;
    for p in [priya, sam] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let alone = w.say(priya, channel, "alone").await;
    let answered = w.say(priya, channel, "answered").await;
    let reply = w.say(sam, answered, "a reply").await;
    let page = w.say(priya, priya, "on my page").await;
    let theirs = w.say(sam, priya, "hello priya").await;
    let removed = w.say(priya, channel, "taken back").await;
    w.act(priya, "remove", json!({"thing": removed})).await;
    w.act(
        priya,
        "change",
        json!({"thing": alone, "text": "alone, still"}),
    )
    .await;
    [
        priya, sam, channel, alone, answered, reply, page, theirs, removed,
    ]
}

#[sqlx::test(migrations = "./migrations")]
async fn everything_i_wrote_can_go(db: PgPool) {
    let w = World::new(db);
    let [
        priya,
        sam,
        channel,
        alone,
        answered,
        reply,
        page,
        theirs,
        removed,
    ] = wrote(&w).await;
    // A place of hers with others in it is theirs too, and one with nobody else in it is hers.
    let (ours, ours_channel) = w.community(priya, true).await;
    w.act(sam, "join_in", json!({"place": ours})).await;
    w.say(priya, ours_channel, "welcome").await;
    let (mine, _) = w.community(priya, false).await;
    // In one place first.
    w.act(priya, "remove_mine", json!({"place": channel})).await;
    // On a busy machine some of it is left for later.
    while w.one("select run_later()").await != json!(0) {}
    assert_eq!(texts(&w, sam, channel).await.len(), 0);
    assert_eq!(texts(&w, sam, answered).await, ["a reply"]);
    assert_eq!(texts(&w, sam, priya).await.len(), 2);
    let left = async |t: i64| {
        w.one(format!("select (select count(*) from thing where id = {t}) + (select count(*) from history where thing = {t})")).await
    };
    for (t, n) in [
        (alone, 0),
        (removed, 0),
        (answered, 1),
        (reply, 1),
        (page, 1),
    ] {
        assert_eq!(left(t).await, n, "{t}");
    }
    // Everywhere, a few at a time.
    w.act(priya, "remove_mine", json!({"up_to": 2})).await;
    while w.one("select run_later()").await != json!(0) {}
    assert_eq!(texts(&w, sam, priya).await, ["hello priya"]);
    for (t, n) in [
        (page, 0),
        (theirs, 1),
        (mine, 0),
        (ours, 1),
        (ours_channel, 1),
    ] {
        assert_eq!(left(t).await, n, "{t}");
    }
    assert_eq!(w.one(format!("select count(*) from history where was::text like '%alone%' or was::text like '%taken back%' or was::text like '%on my page%' or was::text like '%welcome%' and actor = {priya}")).await, 0);
    assert_eq!(
        w.one(format!("select name from named where thing = {ours}"))
            .await,
        "pond people"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn someone_can_go_and_leave_their_words(db: PgPool) {
    let w = World::new(db);
    let [priya, sam, channel, alone, _, _, page, theirs, _] = wrote(&w).await;
    w.act(priya, "delete_me", json!({})).await;
    while w.one("select run_later()").await != json!(0) {}
    let mut there = texts(&w, sam, channel).await;
    there.sort();
    assert_eq!(there, ["alone, still", "answered"]);
    assert_eq!(
        w.one(format!("select count(*) from thing where id = {priya}"))
            .await,
        0
    );
    assert_eq!(w.one(format!("select jsonb_build_array(t.author, p.actor) from thing t join placed p on p.thing = t.id where t.id = {alone}")).await, json!([null, null]));
    // The page is there for whoever has a link into it, and is nobody's.
    assert!(
        w.may(sam, "see", page).await
            && w.may(sam, "see", theirs).await
            && w.may(sam, "delete", theirs).await
    );
    assert_eq!(
        w.one("select count(*) from history where was::text like '%priya\"%'")
            .await,
        0
    );
    assert!(
        w.try_act(priya, "say", json!({"place": channel, "text": "x"}))
            .await
            .is_err()
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn someone_can_go_with_all_their_words(db: PgPool) {
    let w = World::new(db);
    let [priya, sam, channel, alone, answered, reply, page, theirs, _] = wrote(&w).await;
    // What was exchanged still adds up without them.
    let unit = w.make(sam, "mint", json!({"name": "leaf"})).await;
    w.act(sam, "issue_it", json!({"unit": unit, "to": priya, "n": 5}))
        .await;
    w.act(priya, "give_it", json!({"unit": unit, "to": sam, "n": 2}))
        .await;
    let key = w
        .one(format!("select key from thing where id = {priya}"))
        .await;
    w.act(priya, "delete_me", json!({"words_stay": false}))
        .await;
    while w.one("select run_later()").await != json!(0) {}
    assert_eq!(texts(&w, sam, channel).await.len(), 0);
    assert_eq!(w.one(format!("select jsonb_agg(id order by id) from thing where id in ({alone}, {answered}, {reply}, {page}, {theirs})")).await, json!([answered, reply, theirs]));
    assert_eq!(texts(&w, sam, answered).await, ["a reply"]);
    assert!(w.may(sam, "see", theirs).await);
    assert_eq!(
        w.one(format!("select sum(n) from amount where unit = {unit}"))
            .await,
        0
    );
    assert_eq!(
        w.one(format!(
            "select count(*) from thing where key = '{}'",
            key.as_str().unwrap()
        ))
        .await,
        1,
        "a key never means anything else"
    );
    let sql = sqlx::AssertSqlSafe(format!(
        "update thing set key = gen_random_uuid() where id = {sam}"
    ));
    assert_eq!(
        sqlx::query(sql).execute(&w.db).await.map_err(code).err(),
        Some("AN403".into())
    );
    assert_eq!(w.one(format!("select (select count(*) from named where thing = {priya}) + (select count(*) from member where person = {priya}) + (select count(*) from may where thing = {priya}) + (select count(*) from history where thing = {priya})")).await, 0);
    assert!(!w.may(sam, "see", priya).await);
}

/// Nobody deletes someone else by code that was allowed to do something for them.
#[sqlx::test(migrations = "./migrations")]
async fn a_makers_act_cannot_end_someone(db: PgPool) {
    let w = World::new(db);
    let [cook, priya] = [w.person("cook").await, w.person("priya").await];
    let mut m = w.maker(cook, "kitchen").await;
    use sqlx::Executor;
    for f in ["remove_mine()", "delete_me()"] {
        assert!(
            m.execute(sqlx::AssertSqlSafe(format!("select {f}")))
                .await
                .is_err()
        );
    }
    // What they made is still there for everyone when its maker goes, and nobody can log in as them.
    m.execute(include_str!("../examples/kitchen.sql"))
        .await
        .unwrap();
    let r = w
        .make(
            priya,
            "kitchen.write_down",
            json!({"place": priya, "name": "egg", "steps": "boil"}),
        )
        .await;
    let as_them = m;
    drop(as_them);
    w.act(cook, "delete_me", json!({})).await;
    while w.one("select run_later()").await != json!(0) {}
    w.act(priya, "kitchen.cook", json!({"recipe": r, "stars": 5}))
        .await;
    assert_eq!(
        w.one("select rolcanlogin from pg_roles r join maker_role m on m.role = r.oid")
            .await,
        false
    );
}
