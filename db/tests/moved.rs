//! What moving an app to the schema turned up (0019).

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

fn no() -> Result<Value, String> {
    Err("AN403".into())
}
async fn role(w: &World, who: i64, place: i64, name: &str, rank: i32, acts: Value) -> i64 {
    w.make(
        who,
        "create_role",
        json!({"place": place, "name": name, "rank": rank, "acts": acts}),
    )
    .await
}
async fn give(w: &World, who: i64, role: i64, person: i64) {
    w.act(who, "give_role", json!({"role": role, "person": person}))
        .await;
}

#[sqlx::test(migrations = "./migrations")]
async fn rank_counts_for_all_that_is_done_to_roles_and_people(db: PgPool) {
    let w = World::new(db);
    let [owner, high, low, plain] = [
        w.person("owner").await,
        w.person("high").await,
        w.person("low").await,
        w.person("plain").await,
    ];
    let (place, general) = w.community(owner, true).await;
    for p in [high, low, plain] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let all = json!(["moderate", "roles", "rule", "edit", "style"]);
    let admins = role(&w, owner, place, "admins", 1, all.clone()).await;
    let mods = role(&w, owner, place, "mods", 5, all).await;
    let fans = role(&w, owner, place, "fans", 9, json!([])).await;
    give(&w, owner, admins, high).await;
    give(&w, owner, mods, low).await;

    let on_role = |r: i64| {
        vec![
            ("remove", json!({"thing": r})),
            ("rename", json!({"thing": r, "name": "x"})),
            ("change_role", json!({"role": r, "color": "red"})),
            ("set_picture", json!({"thing": r, "use": "icon"})),
            (
                "allow",
                json!({"thing": r, "act": "call", "stand": "anyone"}),
            ),
            ("give_role", json!({"role": r, "person": plain})),
            (
                "give_role",
                json!({"role": r, "person": high, "yes": false}),
            ),
            (
                "include",
                json!({"group": r, "who": plain, "stand": "self"}),
            ),
            (
                "allow",
                json!({"thing": place, "act": "moderate", "stand": "member", "who": r, "yes": false}),
            ),
            (
                "allow",
                json!({"thing": general, "act": "see", "stand": "member", "who": r, "yes": false}),
            ),
            (
                "no_rule",
                json!({"thing": place, "act": "moderate", "stand": "member", "who": r}),
            ),
            (
                "make_invite",
                json!({"place": place, "code": "c", "roles": [r]}),
            ),
        ]
    };
    for r in [admins, mods] {
        for (act, args) in on_role(r) {
            assert_eq!(
                w.try_act(low, act, args.clone()).await,
                no(),
                "{act} {args}"
            );
        }
    }
    let on_person = |p: i64, at: i64| {
        vec![
            ("send_away", json!({"place": at, "person": p})),
            (
                "quiet_down",
                json!({"place": at, "person": p, "until": "2100-01-01"}),
            ),
            (
                "allow",
                json!({"thing": at, "act": "see", "stand": "self", "who": p, "yes": false}),
            ),
            (
                "no_rule",
                json!({"thing": at, "act": "manage", "stand": "self", "who": p}),
            ),
        ]
    };
    for p in [owner, high] {
        // In a channel as in the whole.
        for (act, args) in on_person(p, place).into_iter().chain(on_person(p, general)) {
            assert_eq!(
                w.try_act(low, act, args.clone()).await,
                no(),
                "{act} {args}"
            );
        }
        assert_eq!(
            w.try_act(
                low,
                "be_known_as",
                json!({"place": place, "person": p, "name": "x"})
            )
            .await,
            no()
        );
    }
    // A role stays in its place, so nobody stands high elsewhere by one of their own.
    let mine = w.community(plain, true).await.0;
    let crown = role(&w, plain, mine, "crown", -9, json!([])).await;
    for act in [
        ("put", json!({"thing": crown, "place": general})),
        ("move", json!({"thing": crown, "from": mine, "to": general})),
    ] {
        assert_eq!(w.try_act(plain, act.0, act.1).await, Err("AN400".into()));
    }
    assert_eq!(
        w.try_act(low, "take_out", json!({"thing": admins, "place": place}))
            .await,
        Err("AN400".into())
    );

    // Whoever is quieted doesn't let themself speak again.
    w.act(
        high,
        "quiet_down",
        json!({"place": place, "person": low, "until": "2100-01-01"}),
    )
    .await;
    assert_eq!(
        w.try_act(low, "let_back", json!({"place": place, "person": low}))
            .await,
        no()
    );
    assert_eq!(
        w.try_act(
            low,
            "no_rule",
            json!({"thing": place, "act": "add", "stand": "self", "who": low})
        )
        .await,
        no()
    );
    w.act(high, "let_back", json!({"place": place, "person": low}))
        .await;

    // All of it can be done to who and what is below.
    for (act, args) in on_role(fans).into_iter().skip(1) {
        w.act(low, act, args).await;
    }
    w.act(low, "remove", json!({"thing": fans})).await;
    for (act, args) in on_person(plain, general)
        .into_iter()
        .chain(on_person(plain, place))
    {
        w.act(low, act, args).await;
    }
    w.act(owner, "remove", json!({"thing": admins})).await;
}

#[sqlx::test(migrations = "./migrations")]
async fn whoever_makes_a_channel_for_some_is_in_it(db: PgPool) {
    let w = World::new(db);
    let [owner, a, b] = [
        w.person("owner").await,
        w.person("a").await,
        w.person("b").await,
    ];
    let (place, _) = w.community(owner, true).await;
    for p in [a, b] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let keepers = role(&w, owner, place, "keepers", 1, json!(["moderate"])).await;
    let hidden = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "h", "only": keepers}),
        )
        .await;
    let read = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "r", "only": keepers, "seen": true}),
        )
        .await;
    let own = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "o", "only": a}),
        )
        .await;
    for c in [hidden, read, own] {
        w.say(a, c, "me too").await;
        assert_eq!(w.may(b, "see", c).await, c == read);
        assert!(!w.may(b, "add", c).await);
    }
    // They let others in by name, who are out again with the place.
    w.act(
        a,
        "allow",
        json!({"thing": hidden, "act": "enter", "stand": "self", "who": b}),
    )
    .await;
    assert!(w.may(b, "add", hidden).await);
    w.act(b, "leave", json!({"place": place})).await;
    w.act(b, "join_in", json!({"place": place})).await;
    assert!(!w.may(b, "see", hidden).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_conversation_is_pinned_in_and_called(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let two = w.make(a, "converse", json!({"with": [b]})).await;
    let group = w
        .make(
            a,
            "start_group",
            json!({"name": "g", "people": [b], "run_by": [a]}),
        )
        .await;
    w.run(format!("insert into connection (id, server, person, doing) values (gen_random_uuid(), 't', {b}, 'here')")).await;
    for at in [two, group] {
        let m = w.say(a, at, "remember").await;
        w.act(b, "pin", json!({"place": at, "thing": m})).await;
        assert_eq!(ids(&w.ask(PINS, vec![Id(a), Id(at)]).await, "thing"), [m]);
        assert_eq!(w.try_act(b, "remove", json!({"thing": m})).await, no());
        assert_eq!(
            w.try_act(b, "take_out", json!({"thing": m, "place": at}))
                .await,
            no()
        );
        assert!(
            w.try_act(c, "pin", json!({"place": at, "thing": m}))
                .await
                .is_err()
        );
        w.make(
            a,
            "say",
            json!({"place": at, "text": "@here", "here": true}),
        )
        .await;
    }
    w.run("select run_later()").await;
    assert_eq!(
        w.one(format!(
            "select count(*) from notice where person = {b} and why = 'call'"
        ))
        .await,
        2
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn mentions_follow_an_edit(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let (place, general) = w.community(a, true).await;
    for p in [b, c] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let told = async |who: i64| {
        ids(
            &w.ask(NOTICES, vec![Id(who), NoTime, Count(5)]).await,
            "item",
        )
    };
    let m = w
        .make(
            b,
            "say",
            json!({"place": general, "text": "@a", "mentions": [a]}),
        )
        .await;
    w.act(
        b,
        "change",
        json!({"thing": m, "text": "@c", "mentions": [c]}),
    )
    .await;
    assert_eq!((told(a).await, told(c).await), (vec![], vec![m]));
    w.act(b, "change", json!({"thing": m, "text": "@c!"})).await;
    assert_eq!(told(c).await, [m]);
    // A group is called only by who may.
    assert_eq!(
        w.try_act(
            b,
            "change",
            json!({"thing": m, "text": "all", "mentions": [place]})
        )
        .await,
        no()
    );
    w.act(b, "change", json!({"thing": m, "text": "", "mentions": []}))
        .await;
    assert!(told(c).await.is_empty());
}

#[sqlx::test(migrations = "./migrations")]
async fn what_was_done_says_to_what_and_where(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, general) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    let r = role(&w, a, place, "helpers", 5, json!([])).await;
    give(&w, a, r, b).await;
    let last = async || {
        w.ask(DEEDS, vec![Id(a), Id(place), NoId, Count(1)])
            .await
            .remove(0)
    };
    let d = last().await;
    assert_eq!(
        (&d["did"], &d["thing"], &d["other"], &d["other_name"]),
        (
            &json!("gave a role"),
            &json!(b),
            &json!(r),
            &json!("helpers")
        )
    );
    w.act(
        a,
        "make_invite",
        json!({"place": place, "code": "x", "roles": [r]}),
    )
    .await;
    let d = last().await;
    assert_eq!(
        (&d["did"], &d["who"], &d["other"]),
        (&json!("made an invitation"), &json!(a), &json!(r))
    );
    let m = w.say(b, general, "eel").await;
    w.act(a, "remove", json!({"thing": m, "why": "eels"})).await;
    let d = last().await;
    assert_eq!(
        (&d["did"], &d["whose"], &d["place"], &d["why"]),
        (
            &json!("removed"),
            &json!(b),
            &json!(general),
            &json!("eels")
        )
    );
    let c = w
        .make(a, "create_channel", json!({"place": place, "name": "pool"}))
        .await;
    w.act(a, "remove", json!({"thing": c})).await;
    let d = last().await;
    assert_eq!(
        (&d["thing"], &d["thing_name"], &d["place"]),
        (&Value::Null, &json!("pool"), &json!(place))
    );
    // One that not everyone saw isn't named to those who keep order.
    let c = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "secret", "only": r}),
        )
        .await;
    w.act(a, "remove", json!({"thing": c})).await;
    assert_eq!(last().await["thing_name"], Value::Null);
}

#[sqlx::test(migrations = "./migrations")]
async fn all_of_a_community_or_of_ones_conversations_is_heard(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, general) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    let other = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "other"}),
        )
        .await;
    let r = role(&w, a, place, "r", 5, json!([])).await;
    let hidden = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "hidden", "only": r}),
        )
        .await;
    let two = w.make(a, "converse", json!({"with": [b]})).await;
    let thread = w
        .make(a, "start_thread", json!({"on": general, "name": "t"}))
        .await;
    let heard = async || {
        let mut h = ids(
            &w.ask(NOTICES, vec![Id(b), NoTime, Count(50)]).await,
            "about",
        );
        h.sort_unstable();
        h.dedup();
        h
    };
    let each = [general, other, hidden, two, thread];
    for at in each {
        w.say(a, at, "news").await;
    }
    assert!(heard().await.is_empty());
    w.act(b, "hear", json!({"place": place, "why": "in"})).await;
    assert_eq!(heard().await, [general, other]);
    let n = &w.ask(NOTICES, vec![Id(b), NoTime, Count(1)]).await[0];
    assert_eq!(
        (&n["place"], &n["within"], &n["within_name"]),
        (
            &json!(other),
            &json!(place),
            &w.one(format!("select name from named where thing = {place}"))
                .await
        )
    );
    // What's said of a channel holds over what's said of the whole, and so does a mute.
    w.act(b, "hear", json!({"place": other, "why": "*", "yes": false}))
        .await;
    assert_eq!(heard().await, [general]);
    w.act(b, "say", json!({"place": thread, "text": "me too"}))
        .await;
    assert_eq!(heard().await, [general, thread]);
    w.act(b, "mute", json!({"who": place})).await;
    assert!(heard().await.is_empty());
    w.act(b, "hear", json!({"place": b, "why": "in"})).await;
    assert_eq!(heard().await, [two]);
}

#[sqlx::test(migrations = "./migrations")]
async fn threads_say_how_much_and_what_last(db: PgPool) {
    let w = World::new(db);
    let a = w.person("a").await;
    let (_, general) = w.community(a, true).await;
    let post = w
        .make(
            a,
            "start_thread",
            json!({"on": general, "name": "from nothing", "text": "one"}),
        )
        .await;
    let m = w.say(a, general, "hm").await;
    let about = w
        .make(a, "start_thread", json!({"on": m, "name": "about it"}))
        .await;
    let two = w.say(a, post, "two").await;
    let rows = w
        .ask(THREADS, vec![Id(a), Id(general), Yes(false), Count(9)])
        .await;
    assert_eq!(ids(&rows, "thing"), [post, about]);
    assert_eq!(
        (
            &rows[0]["said"],
            &rows[0]["newest"],
            &rows[0]["newest_body"],
            &rows[0]["newest_by"],
            &rows[0]["under"],
            &rows[0]["on"]
        ),
        (
            &json!(2),
            &json!(two),
            &json!("two"),
            &json!(a),
            &json!(general),
            &json!(general)
        )
    );
    assert_eq!(
        (
            &rows[1]["said"],
            &rows[1]["newest"],
            &rows[1]["under"],
            &rows[1]["on"]
        ),
        (&json!(0), &Value::Null, &json!(general), &json!(m))
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn search_is_narrowed_and_says_where(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, general) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    w.run("insert into file values ('\\xab', 3, 'image/png', 3), ('\\xcd', 3, 'audio/ogg', 3)")
        .await;
    let picture = w.make(a, "add_media", json!({"file": "ab"})).await;
    let sound = w.make(b, "add_media", json!({"file": "cd"})).await;
    let old = w.say(a, general, "frog https://example.org").await;
    w.run(format!(
        "update thing set made_at = '2020-01-01' where id <= {old}"
    ))
    .await;
    w.run(format!("update placed set pos = extract(epoch from '2020-01-01'::timestamptz) * 1000000 where thing = {old}")).await;
    let seen = w
        .make(a, "say", json!({"place": general, "with": [picture]}))
        .await;
    let heard = w
        .make(
            b,
            "say",
            json!({"place": general, "text": "frog", "with": [sound], "mentions": [a]}),
        )
        .await;
    let elsewhere = w.say(b, b, "frog").await;
    let find = async |words: Option<&'static str>,
                      by: Option<i64>,
                      has: Vec<&'static str>,
                      whom: Option<i64>,
                      since: Option<&'static str>,
                      until: Option<&'static str>| {
        let words = || words.map_or(NoText, Text);
        let rest = || {
            vec![
                Texts(has.clone()),
                whom.map_or(NoId, Id),
                since.map_or(NoTime, Time),
                until.map_or(NoTime, Time),
            ]
        };
        let by = || by.map_or(NoId, Id);
        let mut args = vec![Id(a), words(), Ids(vec![general]), by(), NoId, Count(9)];
        args.extend(rest());
        let here = w.ask(SEARCH_IN, args).await;
        assert!(
            here.iter()
                .all(|r| r["place"] == general && r["pos"].is_i64())
        );
        let mut args = vec![Id(a), words(), by(), NoId, NoId, Count(9)];
        args.extend(rest());
        let all = ids(&w.ask(SEARCH, args).await, "thing");
        let here = ids(&here, "thing");
        assert!(
            here.iter().all(|t| all.contains(t)),
            "{here:?} {all:?}: {has:?} {whom:?} {since:?} {until:?}"
        );
        (here, all.contains(&elsewhere))
    };
    let y21 = Some("2021-01-01T00:00:00Z");
    assert_eq!(
        find(Some("frog"), None, vec![], None, None, None).await,
        (vec![heard, old], true)
    );
    assert_eq!(
        find(Some("frog"), None, vec!["link"], None, None, None).await,
        (vec![old], false)
    );
    assert_eq!(
        find(None, None, vec!["link"], None, None, None).await,
        (vec![old], false)
    );
    assert_eq!(
        find(None, None, vec!["image"], None, None, None).await,
        (vec![seen], false)
    );
    assert_eq!(
        find(None, None, vec!["file"], None, None, None).await,
        (vec![heard, seen], false)
    );
    assert_eq!(
        find(None, None, vec!["file", "sound"], None, None, None).await,
        (vec![heard], false)
    );
    assert_eq!(
        find(None, None, vec![], Some(a), None, None).await,
        (vec![heard], false)
    );
    assert_eq!(
        find(None, Some(b), vec![], None, None, None).await,
        (vec![heard], true)
    );
    assert_eq!(
        find(Some("frog"), None, vec![], None, y21, None).await,
        (vec![heard], true)
    );
    assert_eq!(
        find(Some("frog"), None, vec![], None, None, y21).await,
        (vec![old], false)
    );
    // What a message has follows what's done to it.
    w.act(a, "change", json!({"thing": old, "text": "frog"}))
        .await;
    w.act(a, "take_out", json!({"thing": picture, "place": seen}))
        .await;
    assert_eq!(
        find(None, None, vec!["link"], None, None, None).await,
        (vec![], false)
    );
    assert_eq!(
        find(None, None, vec!["image"], None, None, None).await,
        (vec![], false)
    );
    assert_eq!(
        find(None, Some(a), vec![], None, y21, None).await,
        (vec![seen], false)
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn how_someone_is_known_carries_into_the_channels(db: PgPool) {
    let w = World::new(db);
    let a = w.person("a").await;
    let (place, general) = w.community(a, true).await;
    w.run("insert into file values ('\\xab', 3, 'image/png', 3)")
        .await;
    let picture = w.make(a, "add_media", json!({"file": "ab"})).await;
    let m = w.say(a, general, "hi").await;
    let thread = w
        .make(a, "start_thread", json!({"on": m, "name": "t"}))
        .await;
    w.say(a, thread, "deep").await;
    w.act(
        a,
        "be_known_as",
        json!({"place": place, "name": "Captain", "picture": picture}),
    )
    .await;
    let name = async |at: i64| {
        w.ask(PLACE, vec![Id(a), Id(at), NoId, Count(1)]).await[0]["author_name"].clone()
    };
    assert_eq!(
        (name(general).await, name(thread).await),
        (json!("Captain"), json!("Captain"))
    );
    let who = &w
        .ask(MEMBERS, vec![Id(a), Id(place), NoText, NoId, Count(5)])
        .await[0];
    assert_eq!(
        (&who["name"], &who["picture"]),
        (&json!("Captain"), &json!(picture))
    );
    w.act(a, "be_known_as", json!({"place": general, "name": "Mate"}))
        .await;
    assert_eq!(
        (name(general).await, name(thread).await),
        (json!("Mate"), json!("Mate"))
    );
    assert_eq!(
        w.say(a, a, "x").await,
        w.ask(PLACE, vec![Id(a), Id(a), NoId, Count(1)]).await[0]["thing"]
    );
    assert_eq!(name(a).await, json!("a"));
}

#[sqlx::test(migrations = "./migrations")]
async fn an_invitation_says_where_it_leads(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, _) = w.community(a, false).await;
    let r = role(&w, a, place, "r", 5, json!([])).await;
    w.act(
        a,
        "make_invite",
        json!({"place": place, "code": "x", "roles": [r]}),
    )
    .await;
    for who in [NoId, Id(b)] {
        let i = &w.ask(INVITE, vec![who, Text("x")]).await[0];
        assert_eq!(
            (
                &i["place"],
                &i["people"],
                &i["state"],
                &i["mine"],
                &i["kind"],
                &i["actor_name"]
            ),
            (
                &json!(place),
                &json!(1),
                &json!("open"),
                &json!(false),
                &json!("community"),
                &json!("a")
            )
        );
    }
    assert!(w.ask(INVITE, vec![Id(b), Text("y")]).await.is_empty());
    w.act(b, "use_invite", json!({"code": "x"})).await;
    assert_eq!(w.ask(INVITE, vec![Id(b), Text("x")]).await[0]["mine"], true);
    let roles = w.ask(ROLES_OF, vec![Id(a), Id(place), Id(b)]).await;
    assert_eq!(
        (ids(&roles, "role"), &roles[0]["actor"]),
        (vec![r], &json!(a))
    );
    w.act(
        a,
        "send_away",
        json!({"place": place, "person": b, "ban": true}),
    )
    .await;
    assert!(w.ask(INVITE, vec![Id(b), Text("x")]).await.is_empty());
}

/// Lists are kept up to date by what the log says, which tells of a removed row by its identity only.
#[sqlx::test(migrations = "./migrations")]
async fn the_log_says_whose_list_a_removed_row_was_in(db: PgPool) {
    let w = World::new(db);
    let without = w
        .one(
            "select jsonb_agg(t || '.' || c) from (values ('emoji', 'place'), ('filter', 'place'), ('holds', 'holder'), ('invite', 'to'), ('notice', 'person'),
               ('part', 'place'), ('whenever', 'person'), ('whenever', 'place'), ('channel', 'under'), ('handle', 'thing'), ('placed', 'actor')) v(t, c)
             where (select relreplident from pg_class where oid = t::regclass) <> 'f'",
        )
        .await;
    assert_eq!(without, Value::Null);
}
