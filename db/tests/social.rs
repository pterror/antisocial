//! What people do in the app every day.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

#[sqlx::test(migrations = "./migrations")]
async fn a_channel_is_paged_and_says_what_is_new(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let (server, general) = w.community(priya, true).await;
    w.act(tomek, "join_in", json!({"place": server})).await;
    let mut said = vec![];
    for n in 0..5 {
        said.push(w.say(priya, general, &format!("message {n}")).await);
    }
    let page = w
        .ask(PLACE, vec![Id(tomek), Id(general), NoId, Count(2)])
        .await;
    assert_eq!(ids(&page, "thing"), [said[4], said[3]]);
    let next = w
        .ask(
            PLACE,
            vec![
                Id(tomek),
                Id(general),
                Id(page[1]["pos"].as_i64().unwrap()),
                Count(10),
            ],
        )
        .await;
    assert_eq!(ids(&next, "thing"), [said[2], said[1], said[0]]);
    assert_eq!(next[0]["body"], "message 2");
    assert_eq!(next[0]["author_name"], "priya");

    let unread = w
        .ask(UNREAD, vec![Id(tomek), Ids(vec![general]), NoId])
        .await;
    assert_eq!(
        (unread[0]["n"].as_i64(), unread[0]["mentions"].as_i64()),
        (Some(5), Some(0))
    );
    w.act(
        tomek,
        "read_to",
        json!({"place": general, "pos": page[1]["pos"]}),
    )
    .await;
    // A slower device's older position doesn't take it back.
    w.act(
        tomek,
        "read_to",
        json!({"place": general, "pos": next[0]["pos"]}),
    )
    .await;
    w.act(
        priya,
        "say",
        json!({"place": general, "text": "@tomek look", "mentions": [tomek]}),
    )
    .await;
    w.act(
        priya,
        "say",
        json!({"place": general, "text": "@everyone look", "mentions": [server]}),
    )
    .await;
    let unread = w
        .ask(UNREAD, vec![Id(tomek), Ids(vec![general]), NoId])
        .await;
    assert_eq!(
        (unread[0]["n"].as_i64(), unread[0]["mentions"].as_i64()),
        (Some(3), Some(2))
    );
    let from = w
        .ask(
            PLACE_FROM,
            vec![
                Id(tomek),
                Id(general),
                Id(unread[0]["first"].as_i64().unwrap()),
                Count(1),
            ],
        )
        .await;
    assert_eq!(ids(&from, "thing"), [said[4]]);
    // What one writes oneself is never new to them.
    assert_eq!(
        w.ask(UNREAD, vec![Id(priya), Ids(vec![general]), NoId])
            .await[0]["n"],
        0
    );
    // Calling everyone takes leave to.
    assert_eq!(
        w.try_act(
            tomek,
            "say",
            json!({"place": general, "text": "@everyone", "mentions": [server]})
        )
        .await,
        Err("AN403".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_feed_has_what_is_followed_with_reposts_and_without_who_is_muted(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae, gloria] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
        w.person("gloria").await,
    ];
    for who in [tomek, dae] {
        w.act(priya, "follow", json!({"place": who})).await;
    }
    let a = w.say(tomek, tomek, "one").await;
    let b = w
        .say(gloria, gloria, "from someone priya doesn't follow")
        .await;
    let c = w.say(dae, dae, "two").await;
    w.act(
        tomek,
        "put",
        json!({"thing": b, "place": tomek, "shares": false}),
    )
    .await;
    let feed = w.ask(FEED, vec![Id(priya), NoId, NoId, Count(10)]).await;
    assert_eq!(ids(&feed, "thing"), [b, c, a]);
    assert_eq!(
        (feed[0]["actor"].as_i64(), feed[0]["author"].as_i64()),
        (Some(tomek), Some(gloria))
    );
    let rest = w
        .ask(
            FEED,
            vec![
                Id(priya),
                Id(feed[0]["pos"].as_i64().unwrap()),
                Id(b),
                Count(10),
            ],
        )
        .await;
    assert_eq!(ids(&rest, "thing"), [c, a]);

    // Gloria goes private: the repost is there only for Tomek, who put it there.
    w.act(gloria, "go_private", json!({})).await;
    let feed = w.ask(FEED, vec![Id(priya), NoId, NoId, Count(1)]).await;
    assert_eq!(ids(&feed, "thing"), [c]);
    let own = w.ask(FEED, vec![Id(tomek), NoId, NoId, Count(1)]).await;
    assert_eq!(
        (
            ids(&own, "thing"),
            own[0]["open"].as_bool(),
            &own[0]["body"]
        ),
        (vec![b], Some(false), &Value::Null)
    );
    w.act(priya, "mute", json!({"who": tomek})).await;
    assert_eq!(
        ids(
            &w.ask(FEED, vec![Id(priya), NoId, NoId, Count(10)]).await,
            "thing"
        ),
        [c]
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_private_account_is_seen_by_whom_it_approves(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek, dae] = [
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let post = w.say(priya, priya, "hi").await;
    w.act(tomek, "follow", json!({"place": priya})).await;
    // Whoever follows already is kept, all of them at once.
    w.act(priya, "go_private", json!({})).await;
    assert!(w.may(tomek, "see", post).await);
    assert!(!w.may(dae, "see", post).await);
    assert!(
        w.may(dae, "see", priya).await,
        "the page itself can still be found, to ask"
    );
    w.act(dae, "follow", json!({"place": priya})).await;
    let asks = w.ask(REQUESTS, vec![Id(priya)]).await;
    assert_eq!(
        (asks[0]["what"].as_str(), asks[0]["person"].as_i64()),
        (Some("follow"), Some(dae))
    );
    assert!(
        w.ask(FEED, vec![Id(dae), NoId, NoId, Count(5)])
            .await
            .is_empty()
    );
    w.act(priya, "approve", json!({"person": dae})).await;
    assert_eq!(
        ids(
            &w.ask(FEED, vec![Id(dae), NoId, NoId, Count(5)]).await,
            "thing"
        ),
        [post]
    );
    // One approval is a follower; both ways is a friendship; either ends it for both.
    let friends = async || {
        w.ask(PERSON, vec![Id(priya), Id(dae), NoId]).await[0]["friends"]
            .as_bool()
            .unwrap()
    };
    assert!(!friends().await);
    w.act(dae, "approve", json!({"person": priya})).await;
    assert!(friends().await);
    w.act(dae, "approve", json!({"person": priya, "yes": false}))
        .await;
    assert!(!friends().await);
    w.act(priya, "drop_follower", json!({"person": tomek}))
        .await;
    assert!(!w.may(tomek, "see", post).await);
    assert_eq!(
        w.ask(PERSON, vec![Id(dae), Id(priya), NoId]).await[0]["followers"],
        1
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn what_may_coexist_is_up_to_the_fact(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let post = w.say(priya, priya, "frogs").await;
    for (act, args) in [
        ("like", json!({})),
        ("like", json!({})),
        ("emoji", json!({"emoji": "🎉"})),
        ("emoji", json!({"emoji": "👍"})),
        ("vote", json!({"value": 1})),
        ("vote", json!({"value": -1})),
    ] {
        let mut args = args;
        args["thing"] = json!(post);
        w.act(tomek, act, args).await;
    }
    let card = &w
        .ask(PLACE, vec![Id(tomek), Id(priya), NoId, Count(1)])
        .await[0];
    assert_eq!(
        card["counts"],
        json!({"liked": 1, "reaction 🎉": 1, "reaction 👍": 1, "vote": [1, -1]})
    );
    assert_eq!(card["mine"].as_array().unwrap().len(), 4);
    w.act(tomek, "vote", json!({"thing": post, "value": 0}))
        .await;
    w.act(tomek, "like", json!({"thing": post, "yes": false}))
        .await;
    let card = &w
        .ask(PLACE, vec![Id(tomek), Id(priya), NoId, Count(1)])
        .await[0];
    assert_eq!(card["counts"], json!({"reaction 🎉": 1, "reaction 👍": 1}));
    // Taking back a like takes back the word of it.
    let told = w.ask(NOTICES, vec![Id(priya), NoTime, Count(10)]).await;
    assert_eq!(told.len(), 1, "{told:?}");
}

#[sqlx::test(migrations = "./migrations")]
async fn a_poll_keeps_its_own_rules(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let poll = w.make(priya, "open_poll", json!({"place": priya, "question": "which day", "options": ["sat", "sun", "mon"], "answers": 2})).await;
    let options = ids(&w.ask(POLL, vec![Id(tomek), Id(poll)]).await, "answer");
    w.act(
        tomek,
        "choose",
        json!({"poll": poll, "answers": [options[0], options[1]]}),
    )
    .await;
    assert_eq!(
        w.try_act(tomek, "choose", json!({"poll": poll, "answers": options}))
            .await,
        Err("AN409".into())
    );
    assert_eq!(
        w.try_act(tomek, "choose", json!({"poll": poll, "answers": [priya]}))
            .await,
        Err("AN404".into())
    );
    w.act(
        tomek,
        "choose",
        json!({"poll": poll, "answers": [options[2]]}),
    )
    .await;
    let now = w.ask(POLL, vec![Id(tomek), Id(poll)]).await;
    assert_eq!(ids(&now, "chosen"), [0, 0, 1]);
    assert_eq!(now[2]["mine"], true);
    // The clock is the server's, whatever a device says.
    w.run(format!(
        "update poll set ends = now() - interval '1 second' where thing = {poll}"
    ))
    .await;
    assert_eq!(
        w.try_act(
            tomek,
            "choose",
            json!({"poll": poll, "answers": [options[0]]})
        )
        .await,
        Err("AN410".into())
    );
    w.run(format!(
        "update poll set secret = true where thing = {poll}"
    ))
    .await;
    assert!(
        w.ask(
            WHO,
            vec![Id(priya), Id(options[2]), Text("chose"), Count(10)]
        )
        .await
        .is_empty()
    );
    w.run(format!(
        "update poll set secret = false where thing = {poll}"
    ))
    .await;
    assert_eq!(
        w.ask(
            WHO,
            vec![Id(priya), Id(options[2]), Text("chose"), Count(10)]
        )
        .await
        .len(),
        1
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn replies_make_a_tree(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let post = w.say(priya, priya, "post").await;
    let reply = |to: i64, text: &'static str| {
        w.make(
            tomek,
            "say",
            json!({"place": post, "text": text, "reply_to": to}),
        )
    };
    let a = reply(post, "a").await;
    let b = reply(post, "b").await;
    let aa = reply(a, "aa").await;
    w.act(priya, "vote", json!({"thing": b, "value": 1})).await;
    let tree = w
        .ask(REPLIES, vec![Id(priya), Id(post), Count(10), Count(5)])
        .await;
    assert_eq!(ids(&tree, "thing"), [b, a, aa]);
    assert_eq!(tree[1]["counts"]["refers reply"], 1);
    // One thing's audience is its place's, however deep.
    w.act(priya, "go_private", json!({})).await;
    let dae = w.person("dae").await;
    assert!(!w.may(dae, "see", aa).await);
    assert!(
        w.ask(BACKLINKS, vec![Id(dae), Id(post), NoId, Count(10)])
            .await
            .is_empty()
    );
    assert_eq!(
        w.ask(BACKLINKS, vec![Id(priya), Id(post), NoId, Count(10)])
            .await
            .len(),
        3,
        "two replies and where it is"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_forum_is_ranked(db: PgPool) {
    let w = World::new(db);
    let people = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let (server, forum) = w.community(people[0], true).await;
    w.run(format!(
        "insert into ranks_by values ({forum}, 'top'), ({forum}, 'hot')"
    ))
    .await;
    for p in &people[1..] {
        w.act(*p, "join_in", json!({"place": server})).await;
    }
    let [x, y, z] = [
        w.say(people[0], forum, "x").await,
        w.say(people[0], forum, "y").await,
        w.say(people[0], forum, "z").await,
    ];
    for p in people {
        w.act(p, "vote", json!({"thing": y, "value": 1})).await;
        w.act(p, "vote", json!({"thing": z, "value": -1})).await;
    }
    w.run("select rank_again()").await;
    let top = w
        .ask(
            RANKED,
            vec![
                Id(people[1]),
                Id(forum),
                Text("top"),
                NoId,
                NoId,
                Count(10),
                NoTime,
            ],
        )
        .await;
    assert_eq!(ids(&top, "thing"), [y, x, z]);
    let hot = w
        .ask(
            RANKED,
            vec![
                Id(people[1]),
                Id(forum),
                Text("hot"),
                NoId,
                NoId,
                Count(1),
                NoTime,
            ],
        )
        .await;
    assert_eq!(ids(&hot, "thing"), [y]);
}

#[sqlx::test(migrations = "./migrations")]
async fn there_is_one_conversation_between_two_people(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek, dae) = (
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    );
    let (a, b) = tokio::join!(
        w.act(priya, "converse", json!({"with": [tomek]})),
        w.act(tomek, "converse", json!({"with": [priya]}))
    );
    assert_eq!(a, b);
    let chat = a.as_i64().unwrap();
    let hi = w.say(priya, chat, "hi").await;
    assert!(w.may(tomek, "see", hi).await && !w.may(dae, "see", hi).await);
    // Neither is above the other.
    for who in [priya, tomek] {
        assert!(!w.may(who, "moderate", chat).await);
    }
    assert!(!w.may(tomek, "write", hi).await && w.may(priya, "write", hi).await);
    let places = w.ask(MY_PLACES, vec![Id(tomek)]).await;
    assert_eq!(places[0]["people"][0]["name"], "priya");
    // Who may write to me is a rule on me.
    w.act(
        dae,
        "no_rule",
        json!({"thing": dae, "act": "reach", "stand": "anyone", "reach": "itself"}),
    )
    .await;
    w.act(
        dae,
        "allow",
        json!({"thing": dae, "act": "reach", "stand": "friend", "who": dae, "reach": "itself"}),
    )
    .await;
    assert_eq!(
        w.try_act(priya, "converse", json!({"with": [dae]})).await,
        Err("AN403".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn words_are_found_by_whoever_may_see_them(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek, dae) = (
        w.person("priya").await,
        w.person("tomek").await,
        w.person("dae").await,
    );
    let (server, general) = w.community(priya, false).await;
    w.act(priya, "let_in", json!({"place": server, "person": tomek}))
        .await;
    w.act(tomek, "join_in", json!({"place": server})).await;
    let m = w
        .say(priya, general, "the lighthouse turns every nine seconds")
        .await;
    let titled = w
        .make(
            tomek,
            "say",
            json!({"place": tomek, "name": "Lighthouse", "text": "nine rooms"}),
        )
        .await;
    let find = async |who: i64, words: &'static str, places: Vec<i64>| {
        let found = if places.is_empty() {
            w.ask(
                SEARCH,
                vec![
                    Id(who),
                    Text(words),
                    NoId,
                    NoId,
                    NoId,
                    Count(10),
                    Texts(vec![]),
                    NoId,
                    NoTime,
                    NoTime,
                ],
            )
            .await
        } else {
            w.ask(
                SEARCH_IN,
                vec![
                    Id(who),
                    Text(words),
                    Ids(places),
                    NoId,
                    NoId,
                    Count(10),
                    Texts(vec![]),
                    NoId,
                    NoTime,
                    NoTime,
                ],
            )
            .await
        };
        ids(&found, "thing")
    };
    assert_eq!(
        find(tomek, "lighthouse nine", vec![]).await,
        [titled, m],
        "words of its name and its text together"
    );
    assert_eq!(find(dae, "lighthouse", vec![]).await, [titled]);
    assert_eq!(
        find(tomek, "lighthouse", vec![general]).await,
        [m],
        "only there"
    );
    assert_eq!(find(tomek, "lighthouse -rooms", vec![]).await, [m]);
    w.act(
        priya,
        "change",
        json!({"thing": m, "text": "the lamp turns"}),
    )
    .await;
    assert_eq!(
        find(tomek, "lighthouse", vec![general]).await,
        Vec::<i64>::new()
    );
    let there = w
        .ask(
            SEARCH_IN,
            vec![
                Id(tomek),
                Text("lamp"),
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
    assert_eq!(ids(&there, "thing"), [m]);
    // A saved list only points at it, twice is once, and what waits in a place isn't found there by others.
    let (list, kept) = (
        a_list(&w, tomek, 900_001).await,
        a_list(&w, tomek, 900_002).await,
    );
    w.run(format!("insert into placed (thing, place, actor, shares) values ({m}, {list}, {tomek}, false), ({m}, {kept}, {tomek}, false)")).await;
    assert_eq!(find(tomek, "lamp", vec![list, kept]).await, [m]);
    assert_eq!(find(tomek, "lamp", vec![list, general]).await, [m]);
    assert_eq!(
        find(dae, "lamp", vec![list, general]).await,
        Vec::<i64>::new()
    );
    w.run(format!(
        "insert into placed (thing, place, actor, held) values ({titled}, {general}, {tomek}, true)"
    ))
    .await;
    assert_eq!(find(priya, "nine", vec![general]).await, Vec::<i64>::new());
    w.run(format!(
        "update placed set held = false where thing = {titled} and place = {general}"
    ))
    .await;
    assert_eq!(find(priya, "nine", vec![general]).await, [titled]);
    assert_eq!(
        find(tomek, "nine", vec![general, tomek]).await,
        [titled],
        "in both, once"
    );
    w.run(format!(
        "delete from placed where thing = {titled} and place = {general}"
    ))
    .await;
    assert_eq!(find(priya, "nine", vec![general]).await, Vec::<i64>::new());
    let was = w.ask(VERSIONS, vec![Id(tomek), Id(m)]).await;
    assert_eq!(
        (was[0]["was"]["body"].as_str(), was[0]["actor"].as_i64()),
        (Some("the lighthouse turns every nine seconds"), Some(priya))
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_name_belongs_to_one_and_an_old_one_still_leads_there(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    assert_eq!(
        w.try_act(
            tomek,
            "take_handle",
            json!({"name": "priya", "thing": tomek})
        )
        .await,
        Err("AN409".into())
    );
    w.act(
        priya,
        "take_handle",
        json!({"name": "wren", "thing": priya}),
    )
    .await;
    assert_eq!(
        w.one("select thing from handle where within = 1 and name = 'priya'")
            .await,
        priya
    );
    assert_eq!(
        ids(
            &w.ask(FIND, vec![Id(tomek), Text("w"), Count(5)]).await,
            "thing"
        ),
        [priya]
    );
    w.act(
        tomek,
        "take_handle",
        json!({"name": "priya", "thing": tomek}),
    )
    .await;
    assert_eq!(
        w.one("select thing from handle where within = 1 and name = 'priya'")
            .await,
        tomek
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn taking_out_removing_and_erasing_are_three_things(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let (server, general) = w.community(priya, true).await;
    w.act(tomek, "join_in", json!({"place": server})).await;
    let m = w.say(tomek, general, "oops").await;
    w.act(tomek, "put", json!({"thing": m, "place": tomek}))
        .await;
    // Its place's keeper takes it out of there, and it's still Tomek's, on his page.
    w.act(
        priya,
        "take_out",
        json!({"thing": m, "place": general, "why": "off topic"}),
    )
    .await;
    assert!(
        w.ask(PLACE, vec![Id(tomek), Id(general), NoId, Count(5)])
            .await
            .is_empty()
    );
    assert_eq!(
        w.ask(PLACE, vec![Id(priya), Id(tomek), NoId, Count(5)])
            .await
            .len(),
        1
    );
    // Those who keep order in the server see it there too, and where it was.
    assert!(
        w.ask(DEEDS, vec![Id(priya), Id(server), NoId, Count(5)])
            .await
            .iter()
            .any(|d| d["did"] == "took out" && d["place"] == general)
    );
    assert_eq!(
        w.ask(DEEDS, vec![Id(priya), Id(general), NoId, Count(5)])
            .await[0]["why"],
        "off topic"
    );
    w.act(tomek, "remove", json!({"thing": m})).await;
    assert_eq!(
        w.one(format!("select count(*) from placed where thing = {m}"))
            .await,
        0
    );
    assert_eq!(
        w.one(format!(
            "select count(*) from history where thing = {m} and was->>'body' = 'oops'"
        ))
        .await,
        1
    );
    assert_eq!(
        w.try_act(priya, "forget", json!({"thing": m})).await,
        Err("AN404".into())
    );
    w.act(tomek, "forget", json!({"thing": m})).await;
    assert_eq!(
        w.one(format!("select count(*) from history where thing = {m}"))
            .await,
        0
    );
    // A removed place takes what was only in it, and leaves what's elsewhere too.
    let only = w.say(tomek, general, "only here").await;
    let both = w.say(tomek, general, "also there").await;
    w.act(tomek, "put", json!({"thing": both, "place": tomek}))
        .await;
    w.act(priya, "remove", json!({"thing": server})).await;
    let left = w
        .one(format!(
            "select array_agg(id) from thing where id in ({only}, {both}, {general})"
        ))
        .await;
    assert_eq!(left, json!([both]));
}

#[sqlx::test(migrations = "./migrations")]
async fn things_are_arranged_moved_and_in_two_places_at_once(db: PgPool) {
    let w = World::new(db);
    let priya = w.person("priya").await;
    let page = w
        .make(priya, "say", json!({"place": priya, "name": "roadtrip"}))
        .await;
    let other = w
        .make(priya, "say", json!({"place": priya, "name": "packing"}))
        .await;
    let mut blocks = vec![];
    for (text, rank) in [("a", "a"), ("b", "b"), ("c", "c")] {
        blocks.push(
            w.make(
                priya,
                "say",
                json!({"place": page, "text": text, "rank": rank, "quiet": true}),
            )
            .await,
        );
    }
    let order = async |place: i64| {
        ids(
            &w.ask(ARRANGED, vec![Id(priya), Id(place), NoText, Count(10)])
                .await,
            "thing",
        )
    };
    // Two moves at once each do what their mover saw.
    tokio::join!(
        w.act(
            priya,
            "move",
            json!({"thing": blocks[2], "from": page, "to": page, "rank": "0"})
        ),
        w.act(
            priya,
            "move",
            json!({"thing": blocks[0], "from": page, "to": page, "rank": "d"})
        )
    );
    assert_eq!(order(page).await, [blocks[2], blocks[1], blocks[0]]);
    w.act(
        priya,
        "move",
        json!({"thing": blocks[1], "from": page, "to": other, "rank": "a"}),
    )
    .await;
    assert_eq!(
        (order(page).await, order(other).await),
        (vec![blocks[2], blocks[0]], vec![blocks[1]])
    );
    w.act(
        priya,
        "put",
        json!({"thing": blocks[1], "place": page, "rank": "b"}),
    )
    .await;
    assert_eq!(order(page).await, [blocks[2], blocks[1], blocks[0]]);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_story_ends_and_a_post_waits_for_its_time(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    w.act(tomek, "follow", json!({"place": priya})).await;
    let story = w
        .make(
            priya,
            "say",
            json!({"place": priya, "text": "today", "until": "2999-01-01"}),
        )
        .await;
    assert_eq!(w.ask(STORIES, vec![Id(tomek)]).await[0]["unseen"], 1);
    w.act(tomek, "view", json!({"thing": story})).await;
    assert_eq!(w.ask(STORIES, vec![Id(tomek)]).await[0]["unseen"], 0);
    assert_eq!(
        w.ask(WHO, vec![Id(priya), Id(story), Text("viewed"), Count(5)])
            .await
            .len(),
        1
    );
    assert!(
        w.ask(WHO, vec![Id(tomek), Id(story), Text("viewed"), Count(5)])
            .await
            .is_empty()
    );
    w.run(format!(
        "update placed set until = now() - interval '1 second' where thing = {story}"
    ))
    .await;
    assert!(w.ask(STORIES, vec![Id(tomek)]).await.is_empty());
    assert!(!w.may(tomek, "see", story).await && w.may(priya, "see", story).await);

    w.act(
        priya,
        "do_later",
        json!({"at": "2000-01-01", "act": "say", "args": {"place": priya, "text": "scheduled"}}),
    )
    .await;
    w.act(
        tomek,
        "do_later",
        json!({"at": "2000-01-01", "act": "rename", "args": {"thing": priya, "name": "mine"}}),
    )
    .await;
    w.act(
        tomek,
        "do_later",
        json!({"at": "2999-01-01", "act": "say", "args": {"place": tomek, "text": "not yet"}}),
    )
    .await;
    // As often as it takes: a busy machine does fewer in one portion.
    let done = async || w.one("select run_later()").await.as_i64().unwrap();
    assert_eq!(done().await + done().await, 2);
    assert_eq!(
        w.ask(PLACE, vec![Id(tomek), Id(priya), NoId, Count(1)])
            .await[0]["body"],
        "scheduled"
    );
    let told = w.ask(NOTICES, vec![Id(tomek), NoTime, Count(5)]).await;
    assert!(
        told[0]["why"]
            .as_str()
            .unwrap()
            .starts_with("not done: rename"),
        "{told:?}"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn each_hears_what_they_chose_to(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let (server, general) = w.community(priya, true).await;
    w.act(tomek, "join_in", json!({"place": server})).await;
    let whys = async |who: i64| {
        let rows = w.ask(NOTICES, vec![Id(who), NoTime, Count(20)]).await;
        rows.iter()
            .map(|r| r["why"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let m = w.say(priya, general, "hello").await;
    w.act(tomek, "like", json!({"thing": m})).await;
    w.act(
        tomek,
        "say",
        json!({"place": general, "text": "hi", "reply_to": m}),
    )
    .await;
    w.act(tomek, "follow", json!({"place": priya})).await;
    assert_eq!(whys(priya).await, ["follow", "reply", "liked"]);
    // Nothing from this server but replies; a wish about a place reaches what's in it.
    w.act(
        priya,
        "hear",
        json!({"place": server, "why": "*", "yes": false}),
    )
    .await;
    w.act(
        priya,
        "hear",
        json!({"place": server, "why": "reply", "yes": true}),
    )
    .await;
    w.act(tomek, "emoji", json!({"thing": m, "emoji": "🎉"}))
        .await;
    w.act(
        tomek,
        "say",
        json!({"place": general, "text": "again", "reply_to": m}),
    )
    .await;
    assert_eq!(whys(priya).await, ["reply", "follow", "reply", "liked"]);
    // Everything from one channel.
    w.act(tomek, "hear", json!({"place": general, "why": "in"}))
        .await;
    w.say(priya, general, "news").await;
    w.act(
        priya,
        "say",
        json!({"place": general, "text": "@everyone", "mentions": [server]}),
    )
    .await;
    assert_eq!(whys(tomek).await[..2], ["mention", "in"].map(str::to_owned));
    w.act(priya, "mute", json!({"who": tomek})).await;
    w.act(
        tomek,
        "say",
        json!({"place": general, "text": "still there?", "reply_to": m}),
    )
    .await;
    assert_eq!(whys(priya).await.len(), 4);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_file_is_seen_wherever_it_is_shown(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let (_, general) = w.community(priya, false).await;
    w.run("insert into file values ('\\xabcd', 1000, 'image/webp', 1000)")
        .await;
    let picture = w.thing(priya).await;
    w.run(format!("insert into media values ({picture}, '\\xabcd')"))
        .await;
    w.act(
        priya,
        "say",
        json!({"place": general, "text": "look", "with": [picture]}),
    )
    .await;
    assert!(!w.may(tomek, "see", picture).await);
    w.act(
        priya,
        "say",
        json!({"place": priya, "text": "look, all", "with": [picture]}),
    )
    .await;
    assert!(w.may(tomek, "see", picture).await);
    assert_eq!(w.one("select count(*) from file").await, 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn the_rest_of_the_queries_answer(db: PgPool) {
    let w = World::new(db);
    let (priya, tomek) = (w.person("priya").await, w.person("tomek").await);
    let (server, general) = w.community(priya, true).await;
    w.act(tomek, "join_in", json!({"place": server})).await;
    assert_eq!(
        ids(&w.ask(HOLDS, vec![Id(tomek), Id(server)]).await, "thing"),
        [general]
    );
    let members = w
        .ask(
            MEMBERS,
            vec![Id(tomek), Id(server), NoText, NoId, Count(10)],
        )
        .await;
    assert_eq!(ids(&members, "person"), [priya, tomek]);
    let party = w.say(priya, general, "pond day").await;
    w.run(format!(
        "insert into event values ({party}, now() + interval '1 day')"
    ))
    .await;
    w.act(tomek, "rsvp", json!({"event": party, "answer": "yes"}))
        .await;
    let events = w
        .ask(
            EVENTS,
            vec![
                Id(tomek),
                Ids(vec![general]),
                Time("2020-01-01T00:00:00Z"),
                Count(5),
            ],
        )
        .await;
    assert_eq!(ids(&events, "thing"), [party]);
    assert_eq!(events[0]["counts"]["going yes"], 1);
    let tags = w
        .make(priya, "say", json!({"place": priya, "name": "tags"}))
        .await;
    let frogs = w
        .make(priya, "say", json!({"place": tags, "name": "frogs"}))
        .await;
    w.act(
        priya,
        "put",
        json!({"thing": party, "place": frogs, "shares": false}),
    )
    .await;
    let trends = w
        .ask(
            TRENDS,
            vec![Id(tomek), Id(tags), Time("2020-01-01T00:00:00Z"), Count(5)],
        )
        .await;
    assert_eq!(
        (ids(&trends, "tag"), trends[0]["n"].as_i64()),
        (vec![frogs], Some(1))
    );
    let may = w
        .ask(
            MAY,
            vec![Id(tomek), Id(party), Texts(vec!["see", "write", "react"])],
        )
        .await;
    assert_eq!(
        may.iter()
            .map(|m| m["yes"].as_bool().unwrap())
            .collect::<Vec<_>>(),
        [true, false, true]
    );
    w.run(format!("insert into part (place, rank, module) values ({server}, 'a', 'feed'), ({server}, 'b', 'members')")).await;
    w.run(format!("insert into part_mine (person, place, key, hidden) select {tomek}, place, id::text, true from part where module = 'members'")).await;
    // One's own changes stay changes: what the place adds later is there for everyone.
    w.run(format!(
        "insert into part (place, rank, module) values ({server}, 'c', 'pins')"
    ))
    .await;
    let modules = async |who: i64| {
        w.ask(LAYOUT, vec![Id(who), Id(server)])
            .await
            .iter()
            .map(|p| p["module"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        (modules(priya).await.len(), modules(tomek).await),
        (3, vec!["feed".to_owned(), "pins".to_owned()])
    );
    assert!(w.ask(MINE, vec![Id(priya), NoId, Count(100)]).await.len() >= 5);
    let rows = w
        .one(format!(
            "select jsonb_agg(row_) from rows_of(array[{party}, {general}])"
        ))
        .await;
    assert_eq!(rows.as_array().unwrap().len(), 2);
    w.act(tomek, "set_mine", json!({"key": "theme", "value": "dark"}))
        .await;
    w.act(
        tomek,
        "set_mine",
        json!({"key": "nickname", "value": "p", "about": priya}),
    )
    .await;
    assert_eq!(
        w.one(format!(
            "select count(*) from setting where person = {tomek}"
        ))
        .await,
        2
    );
}

/// Somewhere of their own to point at things from.
async fn a_list(w: &World, person: i64, id: i64) -> i64 {
    w.run(format!("insert into thing (id, author) values ({id}, {person}); insert into placed (thing, place, actor) values ({id}, {person}, {person})")).await;
    id
}

#[sqlx::test(migrations = "./migrations")]
async fn a_hidden_poll_tells_those_who_voted(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let args = json!({"place": a, "question": "which?", "options": ["tea", "milk"], "hidden": true, "ends": "2100-01-01"});
    let poll = w.make(a, "open_poll", args).await;
    let options = ids(&w.ask(POLL, vec![Id(b), Id(poll)]).await, "answer");
    let chosen = async |me: i64| {
        let rows = w.ask(POLL, vec![Id(me), Id(poll)]).await;
        let who = w
            .ask(WHO, vec![Id(me), Id(options[0]), Text("chose"), Count(10)])
            .await
            .len();
        assert!(
            rows[0]["hidden"] == true
                && who
                    == if rows[0]["chosen"].is_null() {
                        0
                    } else {
                        rows[0]["chosen"].as_i64().unwrap() as usize
                    }
        );
        [rows[0]["chosen"].clone(), rows[1]["chosen"].clone()]
    };
    w.act(b, "choose", json!({"poll": poll, "answers": [options[0]]}))
        .await;
    assert_eq!(chosen(a).await, [Value::Null, Value::Null]);
    assert_eq!(chosen(b).await, [json!(1), json!(0)]);
    // Nothing that others get along with the poll says so.
    assert_eq!(
        w.one(format!("select counts_of({})", options[0])).await,
        Value::Null
    );
    w.act(c, "choose", json!({"poll": poll, "answers": [options[1]]}))
        .await;
    w.act(b, "choose", json!({"poll": poll, "answers": [options[1]]}))
        .await;
    assert_eq!(chosen(c).await, [json!(0), json!(2)]);
    w.act(b, "choose", json!({"poll": poll, "answers": []}))
        .await;
    assert_eq!(chosen(b).await, [Value::Null, Value::Null]);
    w.act(a, "end_poll", json!({"poll": poll})).await;
    assert_eq!(chosen(a).await, [json!(0), json!(1)]);
}
