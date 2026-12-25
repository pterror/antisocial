//! What the apps let people do, one act or a few at a time.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

async fn picture(w: &World, who: i64) -> i64 {
    w.run("insert into file values ('\\xab', 3, 'image/png', 3) on conflict do nothing")
        .await;
    w.make(
        who,
        "add_media",
        json!({"file": "ab", "width": 2, "height": 1, "name": "pond.png", "alt": "a pond"}),
    )
    .await
}
async fn looks(w: &World, who: i64, media: i64) -> bool {
    w.one(format!("select may_look({who}, {media})")).await == json!(true)
}
fn names(rows: &[Value]) -> Vec<&str> {
    rows.iter().map(|r| r["name"].as_str().unwrap()).collect()
}

#[sqlx::test(migrations = "./migrations")]
async fn files_go_with_what_is_said(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let still = picture(&w, a).await;
    let clip = w
        .make(
            a,
            "add_media",
            json!({"file": "ab", "seconds": 1.5, "poster": still, "waveform": [0, 0.5, 1]}),
        )
        .await;
    let first = picture(&w, a).await;
    let post = w
        .make(
            a,
            "say",
            json!({"place": a, "text": "look", "with": [first, clip]}),
        )
        .await;
    let parts = w
        .ask(ARRANGED, vec![Id(b), Id(post), NoText, Count(10)])
        .await;
    assert_eq!(ids(&parts, "thing"), [first, clip]);
    let rows = w
        .one(format!(
            "select jsonb_agg(row_) from rows_of(array[{clip}::bigint]) where kind = 'media'"
        ))
        .await;
    assert_eq!(rows[0]["waveform"], json!([0, 0.5, 1]));
    assert!(looks(&w, b, still).await);
    w.act(
        a,
        "describe_media",
        json!({"thing": first, "alt": "a duck"}),
    )
    .await;
    assert_eq!(
        w.try_act(b, "describe_media", json!({"thing": first, "alt": "x"}))
            .await,
        Err("AN403".into())
    );
    assert_eq!(
        w.one(format!("select alt from media where thing = {first}"))
            .await,
        "a duck"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn someone_looks_and_is_called_as_they_say(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let (place, _) = w.community(a, false).await;
    for p in [b, c] {
        w.act(a, "let_in", json!({"place": place, "person": p}))
            .await;
        w.act(p, "join_in", json!({"place": place})).await;
    }
    let face = picture(&w, b).await;
    assert!(!looks(&w, c, face).await);
    assert_eq!(
        w.try_act(
            c,
            "set_picture",
            json!({"thing": c, "use": "avatar", "picture": face})
        )
        .await,
        Err("AN404".into())
    );
    w.act(
        b,
        "set_picture",
        json!({"thing": b, "use": "avatar", "picture": face}),
    )
    .await;
    // Also of someone private, whose page is closed.
    w.act(b, "go_private", json!({})).await;
    assert!(looks(&w, c, face).await);
    w.act(
        b,
        "set_detail",
        json!({"thing": b, "label": "pronouns", "value": "she/her"}),
    )
    .await;
    w.act(
        b,
        "set_detail_here",
        json!({"place": place, "label": "pronouns", "value": "it/its"}),
    )
    .await;
    w.act(b, "be_known_as", json!({"place": place, "name": "bee"}))
        .await;
    let here = &w.ask(PERSON, vec![Id(c), Id(b), Id(place)]).await[0];
    assert_eq!(here["name"], "bee");
    assert_eq!(
        here["details"],
        json!([{"label": "pronouns", "value": "it/its"}])
    );
    let anywhere = &w.ask(PERSON, vec![Id(c), Id(b), NoId]).await[0];
    assert_eq!(anywhere["name"], "b");
    assert_eq!(anywhere["pictures"][0]["picture"], face);
    // Those who keep order may name those below them, and nobody else may.
    assert_eq!(
        w.try_act(
            c,
            "be_known_as",
            json!({"place": place, "name": "x", "person": b})
        )
        .await,
        Err("AN403".into())
    );
    w.act(
        a,
        "be_known_as",
        json!({"place": place, "name": "buzz", "person": b}),
    )
    .await;
    assert_eq!(
        w.try_act(
            b,
            "be_known_as",
            json!({"place": place, "name": "x", "person": a})
        )
        .await,
        Err("AN403".into())
    );
    w.act(b, "be_known_as", json!({"place": place})).await;
    w.act(
        b,
        "set_detail_here",
        json!({"place": place, "label": "pronouns"}),
    )
    .await;
    assert_eq!(
        w.one(format!("select count(*) from known_as where person = {b}"))
            .await,
        0
    );
    w.act(b, "set_picture", json!({"thing": b, "use": "avatar"}))
        .await;
    assert!(!looks(&w, c, face).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn what_reaches_someone_is_theirs_to_say(db: PgPool) {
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
    let post = w.say(a, channel, "hello").await;
    let told = async |who: i64| w.ask(NOTICES, vec![Id(who), NoTime, Count(50)]).await.len();
    let like = async |who: i64, yes: bool| {
        w.act(who, "like", json!({"thing": post, "yes": yes})).await;
    };
    let reply = json!({"place": channel, "text": "hi", "reply_to": post});
    w.act(b, "say", reply.clone()).await;
    assert_eq!(told(a).await, 1);
    // A reply that says not to tell.
    w.act(
        b,
        "say",
        json!({"place": channel, "text": "hi", "reply_to": post, "tell": false}),
    )
    .await;
    assert_eq!(told(a).await, 1);
    // A muted place, until the time is over.
    w.act(a, "mute", json!({"who": place})).await;
    like(b, true).await;
    assert_eq!(told(a).await, 1);
    w.act(
        a,
        "mute",
        json!({"who": place, "until": "2020-01-01T00:00:00Z"}),
    )
    .await;
    like(c, true).await;
    assert_eq!(told(a).await, 2);
    // Likes only from those a follows, replies from anyone.
    like(b, false).await;
    like(c, false).await;
    w.act(a, "follow", json!({"place": c})).await;
    w.act(
        a,
        "hear",
        json!({"place": 1, "why": "liked", "yes": true, "followed": true}),
    )
    .await;
    like(b, true).await;
    assert_eq!(told(a).await, 1);
    like(c, true).await;
    assert_eq!(told(a).await, 2);
    // Nothing b does, without muting what b says.
    w.act(a, "hear", json!({"place": b, "why": "*", "yes": false}))
        .await;
    w.act(b, "say", reply.clone()).await;
    assert_eq!(told(a).await, 2);
    // Mentions of a group.
    w.act(
        a,
        "say",
        json!({"place": channel, "text": "all", "mentions": [place]}),
    )
    .await;
    assert_eq!(told(b).await, 1);
    w.act(
        b,
        "hear",
        json!({"place": place, "why": "call", "yes": false}),
    )
    .await;
    assert_eq!(told(b).await, 0);
    // And of those who are here.
    w.run(format!(
        "insert into connection (server, person) values ('s', {c})"
    ))
    .await;
    w.act(
        a,
        "say",
        json!({"place": channel, "text": "now", "here": true}),
    )
    .await;
    assert_eq!(
        w.try_act(
            b,
            "say",
            json!({"place": channel, "text": "now", "here": true})
        )
        .await,
        Err("AN403".into())
    );
    w.one("select run_later()").await;
    assert_eq!(
        w.one("select jsonb_agg(person) from notice where why = 'call'")
            .await,
        json!([c])
    );
    // What a muted place has new isn't in the feed.
    w.act(a, "follow", json!({"place": channel})).await;
    let feed = async || w.ask(FEED, vec![Id(a), NoId, NoId, Count(50)]).await.len();
    assert!(feed().await > 0);
    w.act(a, "mute", json!({"who": channel})).await;
    assert_eq!(feed().await, 0);
}

#[sqlx::test(migrations = "./migrations")]
async fn threads_close_and_open(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, channel) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    let post = w.say(a, channel, "hello").await;
    let thread = w
        .make(
            b,
            "start_thread",
            json!({"on": post, "name": "about that", "text": "well", "idle": "3 days"}),
        )
        .await;
    let open = async |all: bool| {
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(format!(
            "select to_jsonb(q) from ({THREADS}) q"
        )))
        .bind(a)
        .bind(channel)
        .bind(all)
        .bind(10)
        .fetch_all(&w.db)
        .await
        .unwrap()
    };
    assert_eq!(ids(&open(false).await, "on"), [post]);
    // Writing in it is joining it.
    w.say(a, thread, "yes").await;
    assert_eq!(open(false).await[0]["people"], 2);
    w.act(a, "close_channel", json!({"channel": thread})).await;
    assert!(open(false).await.is_empty());
    assert_eq!(open(true).await[0]["closed"], true);
    w.say(b, thread, "one more").await;
    assert_eq!(open(false).await.len(), 1);
    // By itself, and opened again without a word.
    w.run(format!(
        "update channel set idle = '0' where thing = {thread}"
    ))
    .await;
    assert!(open(false).await.is_empty());
    w.run(format!(
        "update channel set idle = '1 hour' where thing = {thread}"
    ))
    .await;
    w.act(a, "close_channel", json!({"channel": thread})).await;
    w.act(a, "close_channel", json!({"channel": thread, "yes": false}))
        .await;
    assert_eq!(open(false).await.len(), 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn polls_say_more_and_end(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let shot = picture(&w, a).await;
    let poll = w
        .make(a, "open_poll", json!({"place": a, "question": "which?", "text": "help me choose", "options": ["tea", "milk"], "emojis": ["🍵"], "with": [shot]}))
        .await;
    let answers = w.ask(POLL, vec![Id(b), Id(poll)]).await;
    let tea = answers.iter().find(|r| r["name"] == "tea").unwrap();
    assert_eq!(tea["emoji"], "🍵");
    w.act(
        b,
        "choose",
        json!({"poll": poll, "answers": [tea["answer"]]}),
    )
    .await;
    assert_eq!(
        w.try_act(b, "end_poll", json!({"poll": poll})).await,
        Err("AN403".into())
    );
    w.act(a, "end_poll", json!({"poll": poll})).await;
    assert_eq!(
        w.try_act(b, "choose", json!({"poll": poll, "answers": []}))
            .await,
        Err("AN410".into())
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn a_place_is_changed_by_those_who_run_it(db: PgPool) {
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
    w.act(a, "describe", json!({"place": place, "about": "ponds"}))
        .await;
    w.act(
        a,
        "describe",
        json!({"place": channel, "about": "talk", "style": "forum"}),
    )
    .await;
    assert_eq!(
        w.one(format!(
            "select topic || style from channel where thing = {channel}"
        ))
        .await,
        "talkforum"
    );
    assert_eq!(
        w.try_act(b, "describe", json!({"place": place, "about": "x"}))
            .await,
        Err("AN403".into())
    );
    // News: read by all, written by some.
    let role = w
        .make(
            a,
            "create_role",
            json!({"place": place, "name": "helpers", "rank": 5, "acts": ["roles"]}),
        )
        .await;
    w.act(a, "give_role", json!({"role": role, "person": b}))
        .await;
    let news = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "news", "only": role, "seen": true}),
        )
        .await;
    assert!(
        w.may(c, "see", news).await && !w.may(c, "add", news).await && w.may(b, "add", news).await
    );
    // A role is changed by whoever is above it.
    let low = w
        .make(
            b,
            "create_role",
            json!({"place": place, "name": "low", "rank": 9}),
        )
        .await;
    w.act(
        a,
        "change_role",
        json!({"role": low, "color": "#0a0", "apart": true, "rank": 7}),
    )
    .await;
    w.act(b, "rename", json!({"thing": low, "name": "lower"}))
        .await;
    assert_eq!(
        w.try_act(b, "change_role", json!({"role": role, "color": "#f00"}))
            .await,
        Err("AN403".into())
    );
    assert_eq!(
        w.try_act(b, "change_role", json!({"role": low, "rank": 1}))
            .await,
        Err("AN403".into())
    );
    // Whoever has one role has the other.
    w.act(a, "include", json!({"group": low, "who": role}))
        .await;
    assert_eq!(
        w.try_act(b, "include", json!({"group": role, "who": low}))
            .await,
        Err("AN403".into())
    );
    let hidden = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "x", "only": low}),
        )
        .await;
    assert!(w.may(b, "see", hidden).await && !w.may(c, "see", hidden).await);
    w.act(
        a,
        "include",
        json!({"group": low, "who": role, "yes": false}),
    )
    .await;
    assert!(!w.may(b, "see", hidden).await);
    let roles = w.ask(ROLES, vec![Id(b), Id(place)]).await;
    assert_eq!(names(&roles), ["helpers", "lower"]);
    assert_eq!(
        (&roles[0]["people"], &roles[0]["mine"]),
        (&json!(1), &json!(true))
    );
    w.act(a, "rank_by", json!({"place": channel, "ranking": "top"}))
        .await;
    w.act(a, "set_sheet", json!({"place": place, "css": "a{}"}))
        .await;
    assert_eq!(
        w.try_act(b, "set_sheet", json!({"place": place, "css": "a{}"}))
            .await,
        Err("AN403".into())
    );
    let did = w.ask(DEEDS, vec![Id(a), Id(place), NoId, Count(50)]).await;
    for d in [
        "joined",
        "made a role",
        "made a channel",
        "changed a role",
        "changed how it looks",
    ] {
        assert!(did.iter().any(|r| r["did"] == d), "{d}");
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn a_layout_is_the_places_and_mine(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, _) = w.community(a, true).await;
    let layout = async |who: i64| w.ask(LAYOUT, vec![Id(who), Id(place)]).await;
    let modules = |rows: &[Value]| {
        rows.iter()
            .map(|r| r["module"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    w.act(a, "set_layout", json!({"place": place, "parts": [{"module": "row", "parts": [{"module": "chat"}, {"module": "people"}]}]}))
        .await;
    let before = layout(b).await;
    assert_eq!(modules(&before).len(), 3);
    let [row, chat, people] = [0, 1, 2].map(|i| before[i]["id"].as_i64().unwrap());
    assert_eq!(before[1]["within"], row);
    w.act(b, "my_part", json!({"part": people, "hidden": true}))
        .await;
    let mine = w
        .make(
            b,
            "add_part",
            json!({"place": place, "module": "clock", "within": row, "rank": "3", "mine": true}),
        )
        .await;
    assert_eq!(
        w.try_act(b, "add_part", json!({"place": place, "module": "clock"}))
            .await,
        Err("AN403".into())
    );
    assert!(!modules(&layout(b).await).contains(&"people".into()));
    assert_eq!(layout(a).await.len(), 3);
    // Published again with their ids, others' changes stay.
    w.act(a, "set_layout", json!({"place": place, "parts": [{"id": row, "module": "column", "parts": [{"id": people, "module": "people"}, {"id": chat, "module": "chat"}]}]}))
        .await;
    assert_eq!(layout(b).await.len(), 3);
    assert_eq!(layout(a).await[1]["module"], "people");
    assert_eq!(
        w.try_act(a, "change_part", json!({"part": row, "within": chat}))
            .await,
        Err("AN409".into())
    );
    assert_eq!(
        w.try_act(a, "remove_part", json!({"part": mine})).await,
        Err("AN404".into())
    );
    w.act(b, "reset_layout", json!({"place": place})).await;
    assert_eq!(layout(b).await.len(), 3);
    // Mine for a kind of page, wherever that is.
    w.act(
        b,
        "set_layout",
        json!({"place": 1, "layout": "profile", "mine": true, "parts": [{"module": "posts"}]}),
    )
    .await;
    assert_eq!(w.ask(LAYOUT, vec![Id(b), Id(1)]).await.len(), 1);
    assert_eq!(w.ask(LAYOUT, vec![Id(a), Id(1)]).await.len(), 0);
}

#[sqlx::test(migrations = "./migrations")]
async fn events_repeat_move_and_are_canceled(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (place, channel) = w.community(a, true).await;
    w.act(b, "join_in", json!({"place": place})).await;
    let cover = picture(&w, b).await;
    let swim = w
        .make(b, "create_event", json!({"place": place, "name": "swim", "text": "bring a towel", "starts": "2026-01-01T10:00:00Z", "ends": "2026-01-01T11:00:00Z",
            "place_in": channel, "picture": cover, "zone": "Europe/Oslo", "repeats": "FREQ=WEEKLY;BYDAY=TH"}))
        .await;
    let coming = async || {
        w.ask(
            EVENTS,
            vec![
                Id(a),
                Ids(vec![place]),
                Time("2027-01-01T00:00:00Z"),
                Count(9),
            ],
        )
        .await
    };
    assert_eq!(coming().await[0]["repeats"], "FREQ=WEEKLY;BYDAY=TH");
    assert!(looks(&w, a, cover).await);
    w.act(a, "rsvp", json!({"event": swim, "answer": "interested"}))
        .await;
    w.act(a, "rsvp", json!({"event": swim, "answer": null}))
        .await;
    assert_eq!(w.one("select count(*) from going").await, 0);
    assert_eq!(
        w.try_act(b, "create_event", json!({"place": place, "name": "x", "starts": "2026-01-02T00:00:00Z", "ends": "2026-01-01T00:00:00Z"}))
            .await,
        Err("AN400".into())
    );
    w.act(b, "cancel_event", json!({"event": swim})).await;
    assert_eq!(coming().await[0]["canceled"], true);
    w.act(
        b,
        "change_event",
        json!({"event": swim, "starts": "2026-01-01T10:00:00Z", "place_name": "the lake"}),
    )
    .await;
    assert!(coming().await.is_empty());
}

#[sqlx::test(migrations = "./migrations")]
async fn labels_and_emoji_are_a_places_own(db: PgPool) {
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
    let label = async |name: &str| {
        w.make(
            a,
            "add_label",
            json!({"place": channel, "name": name, "background": "#123456"}),
        )
        .await
    };
    let [ask, idea] = [label("question").await, label("idea").await];
    let post = w.say(b, channel, "how?").await;
    w.act(b, "label_it", json!({"thing": post, "labels": [ask, idea]}))
        .await;
    w.act(a, "limit_labels", json!({"place": channel, "most": 1}))
        .await;
    assert_eq!(
        w.try_act(b, "label_it", json!({"thing": post, "labels": [ask, idea]}))
            .await,
        Err("AN409".into())
    );
    w.act(b, "label_it", json!({"thing": post, "labels": [ask]}))
        .await;
    assert_eq!(
        w.try_act(c, "label_it", json!({"thing": post, "labels": []}))
            .await,
        Err("AN403".into())
    );
    let offered = w.ask(LABELS, vec![Id(b), Id(channel)]).await;
    assert_eq!(names(&offered), ["question", "idea"]);
    assert_eq!(offered[0]["things"], 1);
    let found = w
        .ask(LABELED, vec![Id(c), Id(channel), Id(ask), NoId, Count(9)])
        .await;
    assert_eq!(ids(&found, "thing"), [post]);
    let facts = w
        .one(format!(
            "select jsonb_agg(row_) from facts_of(array[{post}::bigint]) where fact = 'labeled'"
        ))
        .await;
    assert_eq!(facts, json!([{"label": ask}]));
    // One from elsewhere doesn't fit here.
    assert_eq!(
        w.try_act(
            b,
            "label_it",
            json!({"thing": w.say(b, b, "x").await, "labels": [ask]})
        )
        .await,
        Err("AN404".into())
    );
    let [duck, frog] = [picture(&w, a).await, picture(&w, a).await];
    w.act(
        a,
        "add_emoji",
        json!({"place": place, "name": "Duck", "picture": duck}),
    )
    .await;
    assert_eq!(
        w.try_act(
            a,
            "add_emoji",
            json!({"place": place, "name": "Duck", "picture": frog})
        )
        .await,
        Err("AN409".into())
    );
    w.act(
        a,
        "add_emoji",
        json!({"place": place, "name": "frog", "picture": frog}),
    )
    .await;
    assert_eq!(
        w.try_act(a, "rename_emoji", json!({"emoji": frog, "name": "Duck"}))
            .await,
        Err("AN409".into())
    );
    assert_eq!(
        names(&w.ask(EMOJIS, vec![Id(b), Ids(vec![place])]).await),
        ["Duck", "frog"]
    );
    assert!(looks(&w, b, duck).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn lists_hold_what_is_not_mine(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let post = w.say(b, b, "save me").await;
    let saved = w.make(a, "create_list", json!({"name": "saved"})).await;
    w.act(
        a,
        "put",
        json!({"thing": post, "place": saved, "shares": false}),
    )
    .await;
    assert!(!w.may(b, "see", saved).await);
    w.act(
        a,
        "put",
        json!({"thing": post, "place": a, "shares": false}),
    )
    .await;
    let row = &w.ask(PLACE, vec![Id(a), Id(b), NoId, Count(9)]).await[0];
    // Both are known to who did it. The count is of reposts only.
    assert_eq!(
        row["mine"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|m| m["what"] == "kept")
            .count(),
        2
    );
    assert_eq!(row["counts"], json!({"repost": 1}));
    assert_eq!(
        w.ask(PLACE, vec![Id(b), Id(b), NoId, Count(9)]).await[0]["mine"],
        Value::Null
    );
    w.act(a, "take_out", json!({"thing": post, "place": a}))
        .await;
    assert_eq!(
        w.ask(PLACE, vec![Id(b), Id(b), NoId, Count(9)]).await[0]["counts"],
        Value::Null
    );
    let friends = w
        .make(a, "create_list", json!({"name": "ducks", "open": true}))
        .await;
    w.act(
        a,
        "put",
        json!({"thing": b, "place": friends, "shares": false}),
    )
    .await;
    let feed = w
        .ask(FEED_OF, vec![Id(a), NoId, NoId, Count(9), Id(friends)])
        .await;
    assert_eq!(ids(&feed, "thing"), [post]);
    let seen = w.ask(LISTS, vec![Id(c), Id(a), Id(b)]).await;
    assert_eq!((seen.len(), &seen[0]["has"]), (1, &json!(true)));
    assert_eq!(w.ask(LISTS, vec![Id(a), Id(a), NoId]).await.len(), 2);
    // A story outlives its day in a list on one's own page.
    let story = w
        .make(
            b,
            "say",
            json!({"place": b, "text": "today", "until": "2020-01-01T00:00:00Z"}),
        )
        .await;
    assert!(!w.may(c, "see", story).await);
    let kept = w
        .make(b, "create_list", json!({"name": "best", "place": b}))
        .await;
    w.act(b, "put", json!({"thing": story, "place": kept}))
        .await;
    assert!(w.may(c, "see", story).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn pages_are_blocks_and_are_copied(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let page = w
        .make(a, "create_list", json!({"name": "notes", "style": "page"}))
        .await;
    let block = w
        .make(
            a,
            "add_block",
            json!({"place": page, "text": "milk", "type": "to-do", "rank": "a"}),
        )
        .await;
    w.act(a, "change_block", json!({"block": block, "checked": true}))
        .await;
    w.act(
        a,
        "set_field",
        json!({"place": page, "name": "price", "type": "number"}),
    )
    .await;
    w.act(
        a,
        "set_detail",
        json!({"thing": block, "label": "price", "value": "12"}),
    )
    .await;
    let other = w.make(a, "create_list", json!({"name": "shop"})).await;
    w.act(a, "refer_to", json!({"thing": block, "target": other}))
        .await;
    w.act(a, "change", json!({"thing": block, "text": "oat milk"}))
        .await;
    let copy = w
        .make(
            a,
            "copy",
            json!({"thing": page, "place": a, "name": "notes again"}),
        )
        .await;
    w.finish_copying().await;
    let rows = w.ask(PLACE, vec![Id(b), Id(copy), NoId, Count(9)]).await;
    assert_eq!((rows.len(), &rows[0]["body"]), (1, &json!("oat milk")));
    let new = rows[0]["thing"].as_i64().unwrap();
    assert_ne!(new, block);
    assert_eq!(
        w.one(format!("select jsonb_build_array(b.type, b.checked, d.value, r.target) from block b join detail d using (thing) join refers r using (thing) where b.thing = {new}"))
            .await,
        json!(["to-do", true, "12", other])
    );
    assert_eq!(
        w.one(format!("select type from field where place = {copy}"))
            .await,
        "number"
    );
    assert_eq!(
        w.try_act(b, "copy", json!({"thing": page, "place": b}))
            .await,
        Err("AN404".into())
    );
    w.act(
        a,
        "refer_to",
        json!({"thing": block, "target": other, "yes": false}),
    )
    .await;
}

#[sqlx::test(migrations = "./migrations")]
async fn what_was_said_is_passed_on(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let (_, channel) = w.community(a, false).await;
    let shot = picture(&w, a).await;
    let post = w
        .make(
            a,
            "say",
            json!({"place": channel, "text": "news", "with": [shot]}),
        )
        .await;
    w.make(a, "say", json!({"place": post, "text": "a comment"}))
        .await;
    let talk = w.make(a, "converse", json!({"with": [b]})).await;
    let sent = w
        .make(a, "forward", json!({"thing": post, "place": talk}))
        .await;
    let there = w
        .ask(ARRANGED, vec![Id(b), Id(sent), NoText, Count(9)])
        .await;
    assert_eq!(there.len(), 1);
    assert!(looks(&w, b, there[0]["thing"].as_i64().unwrap()).await && !looks(&w, b, shot).await);
    assert_eq!(
        w.one(format!("select source from forwarded where thing = {sent}"))
            .await,
        "general"
    );
    // The comment stayed behind.
    assert_eq!(
        w.one(format!("select count(*) from placed where place = {sent}"))
            .await,
        1
    );
    // News that others' places take over by themselves.
    let (_, theirs) = w.community(c, false).await;
    let paper = w
        .make(
            a,
            "create_community",
            json!({"name": "paper", "open": true, "channels": ["news"]}),
        )
        .await;
    let news = w
        .one(format!("select thing from placed where place = {paper}"))
        .await
        .as_i64()
        .unwrap();
    w.act(c, "when_then", json!({"place": news, "what": "published", "act": "forward", "args": {"thing": "$thing", "place": theirs}}))
        .await;
    let item = w.say(a, news, "extra!").await;
    assert_eq!(
        w.try_act(c, "publish", json!({"thing": item})).await,
        Err("AN403".into())
    );
    w.act(a, "publish", json!({"thing": item})).await;
    for _ in 0..2 {
        w.one("select run_later()").await;
    }
    assert_eq!(
        w.ask(PLACE, vec![Id(c), Id(theirs), NoId, Count(9)]).await[0]["body"],
        "extra!"
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn who_comes_in_is_the_places_to_say(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let (place, _) = w.community(a, false).await;
    for code in ["one", "two"] {
        w.act(
            a,
            "make_invite",
            json!({"place": place, "code": code, "uses": 5}),
        )
        .await;
    }
    w.act(a, "pause_invites", json!({"place": place})).await;
    assert_eq!(
        w.try_act(b, "use_invite", json!({"code": "one"})).await,
        Err("AN410".into())
    );
    assert_eq!(
        w.ask(INVITES, vec![Id(a), Id(place)]).await[0]["state"],
        "paused"
    );
    w.act(a, "pause_invites", json!({"place": place, "yes": false}))
        .await;
    w.act(b, "use_invite", json!({"code": "one"})).await;
    assert_eq!(
        w.try_act(b, "end_invite", json!({"code": "two"})).await,
        Err("AN403".into())
    );
    assert_eq!(
        w.try_act(c, "end_invite", json!({"code": "two"})).await,
        Err("AN404".into())
    );
    w.act(a, "end_invite", json!({"code": "two"})).await;
    let left = w.ask(INVITES, vec![Id(a), Id(place)]).await;
    assert_eq!(
        (left.len(), &left[0]["used"], &left[0]["uses_left"]),
        (1, &json!(1), &json!(4))
    );

    // What it asks, and what an answer gives.
    let (role, poll) = (
        w.make(a, "create_role", json!({"place": place, "name": "swimmers", "rank": 5})).await,
        w.make(a, "open_poll", json!({"place": place, "question": "what do you like?", "options": ["swimming", "sun"], "answers": null})).await,
    );
    let pool = w
        .make(
            a,
            "create_channel",
            json!({"place": place, "name": "pool", "only": role}),
        )
        .await;
    let first = w.ask(POLL, vec![Id(a), Id(poll)]).await[0]["answer"]
        .as_i64()
        .unwrap();
    w.act(
        a,
        "include",
        json!({"group": role, "who": first, "stand": "chose"}),
    )
    .await;
    w.act(
        a,
        "set_welcome",
        json!({"place": place, "words": "hello", "guidelines": ["be kind", "no eels"]}),
    )
    .await;
    w.act(
        a,
        "ask_newcomers",
        json!({"place": place, "poll": poll, "required": true}),
    )
    .await;
    w.act(b, "agree", json!({"place": place})).await;
    assert!(!w.may(b, "see", pool).await);
    w.act(b, "choose", json!({"poll": poll, "answers": [first]}))
        .await;
    assert!(w.may(b, "see", pool).await);
    let hi = &w.ask(WELCOME, vec![Id(b), Id(place)]).await[0];
    assert_eq!(
        (&hi["agreed"], &hi["guidelines"]),
        (&json!(true), &json!(["be kind", "no eels"]))
    );
    assert_eq!(hi["asks"][0]["options"][0]["roles"], json!([role]));
    assert_eq!(hi["asks"][0]["options"][0]["mine"], true);
    // Whoever leaves leaves that too.
    w.act(
        a,
        "send_away",
        json!({"place": place, "person": b, "ban": true, "why": "eels"}),
    )
    .await;
    assert!(!w.may(b, "see", pool).await);
    let out = w.ask(BANNED, vec![Id(a), Id(place)]).await;
    assert_eq!(
        (&out[0]["person"], &out[0]["deed"]["why"]),
        (&json!(b), &json!("eels"))
    );
    w.act(a, "let_back", json!({"place": place, "person": b}))
        .await;
    assert!(w.ask(BANNED, vec![Id(a), Id(place)]).await.is_empty());
    w.act(b, "use_invite", json!({"code": "one"})).await;
    assert!(!w.may(b, "see", pool).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn requests_and_people_are_handled_quietly(db: PgPool) {
    let w = World::new(db);
    let [a, b, c] = [
        w.person("a").await,
        w.person("b").await,
        w.person("c").await,
    ];
    let asked = async |who: i64| w.ask(REQUESTS, vec![Id(who)]).await.len();
    w.act(b, "approve", json!({"person": a})).await;
    assert_eq!(asked(a).await, 1);
    w.act(a, "ignore", json!({"who": b})).await;
    assert_eq!(asked(a).await, 0);
    // Friends after all, and then not, which isn't a new request.
    w.act(a, "approve", json!({"person": b})).await;
    w.act(a, "approve", json!({"person": b, "yes": false}))
        .await;
    assert_eq!((asked(a).await, asked(b).await), (0, 0));

    let post = w.say(a, a, "me").await;
    w.act(a, "restrict", json!({"who": b})).await;
    let before = w
        .one(format!("select count(*) from notice where person = {a}"))
        .await;
    let words = w
        .make(
            b,
            "say",
            json!({"place": post, "text": "hm", "reply_to": post}),
        )
        .await;
    assert_eq!(
        w.one(format!("select count(*) from notice where person = {a}"))
            .await,
        before
    );
    assert!(w.may(b, "see", words).await && !w.may(c, "see", words).await);
    assert_eq!(
        ids(&w.ask(HELD, vec![Id(a), Id(post)]).await, "thing"),
        [words]
    );
    w.act(a, "let_stay", json!({"thing": words, "place": post}))
        .await;
    assert!(w.may(c, "see", words).await);
    w.act(a, "restrict", json!({"who": b, "yes": false})).await;
    assert!(w.may(c, "see", w.say(b, post, "ok").await).await);

    w.act(b, "follow", json!({"place": a})).await;
    let who = async |following: bool, of: i64| {
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(format!(
            "select to_jsonb(q) from ({FOLLOWS}) q"
        )))
        .bind(c)
        .bind(of)
        .bind(following)
        .bind(None::<sqlx::types::chrono::DateTime<sqlx::types::chrono::Utc>>)
        .bind(9)
        .fetch_all(&w.db)
        .await
        .unwrap()
    };
    assert_eq!(ids(&who(false, a).await, "person"), [b]);
    assert_eq!(ids(&who(true, b).await, "person"), [a]);
}

#[sqlx::test(migrations = "./migrations")]
async fn what_is_sealed_only_its_readers_read(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let talk = w.make(a, "converse", json!({"with": [b]})).await;
    let key = w.one(format!("select key from thing where id = {b}")).await;
    w.act(
        a,
        "share_epoch",
        json!({"place": talk, "epoch": 1, "wrapped": {key.as_str().unwrap(): "a2V5"}}),
    )
    .await;
    // Nobody puts another in its place.
    w.act(
        b,
        "share_epoch",
        json!({"place": talk, "epoch": 1, "wrapped": {key.as_str().unwrap(): "bm8="}}),
    )
    .await;
    assert_eq!(
        w.ask(EPOCHS, vec![Id(b), Id(talk)]).await[0]["wrapped"],
        "a2V5"
    );
    assert!(w.ask(EPOCHS, vec![Id(a), Id(talk)]).await.is_empty());
    let words = w
        .make(
            a,
            "say_sealed",
            json!({"place": talk, "epoch": 1, "format": "x", "cipher": "aGk="}),
        )
        .await;
    assert_eq!(
        w.one(format!(
            "select encode(cipher, 'escape') from sealed where thing = {words}"
        ))
        .await,
        "hi"
    );
    let plain = w.say(a, talk, "oops").await;
    w.act(
        a,
        "seal",
        json!({"thing": plain, "epoch": 1, "format": "x", "cipher": "aGk="}),
    )
    .await;
    assert_eq!(
        w.one(format!(
            "select count(*) from history h full join said s using (thing) where thing = {plain}"
        ))
        .await,
        0
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn what_was_put_off_is_called_off(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let id = w
        .act(
            a,
            "do_later",
            json!({"at": "2020-01-01T00:00:00Z", "act": "say", "args": {"place": a, "text": "x"}}),
        )
        .await;
    assert_eq!(
        w.try_act(b, "cancel_later", json!({"id": id})).await,
        Err("AN404".into())
    );
    w.act(a, "cancel_later", json!({"id": id})).await;
    w.one("select run_later()").await;
    assert_eq!(w.one("select count(*) from said").await, 0);
    // A group can have a name people can type.
    let group = w
        .make(a, "start_group", json!({"name": "us", "people": [b]}))
        .await;
    w.act(b, "take_handle", json!({"name": "us", "thing": group}))
        .await;
    assert_eq!(
        w.one(format!("select name from handle where thing = {group}"))
            .await,
        "us"
    );
}

/// A page that a site draws has no rows here, and people change it all the same.
#[sqlx::test(migrations = "./migrations")]
async fn a_part_is_changed_by_its_key(db: PgPool) {
    let w = World::new(db);
    let [ada, bo] = [w.person("ada").await, w.person("bo").await];
    let (place, _) = w.community(ada, true).await;
    w.act(bo, "join_in", json!({"place": place})).await;
    let mine = |key: &str, more: Value| {
        let mut args = json!({"place": place, "layout": "forum", "key": key});
        args.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        args
    };
    let layout = async |who| w.ask(LAYOUT, vec![Id(who), Id(place)]).await;
    w.act(
        bo,
        "my_part",
        mine(
            "layout/main/feed",
            json!({"inside": "layout/aside", "after": "", "options": {"most": 5, "title": null}}),
        ),
    )
    .await;
    w.act(
        bo,
        "my_part",
        mine("layout/aside/people", json!({"hidden": true})),
    )
    .await;
    let rows = layout(bo).await;
    let of = |rows: &[Value], key: &str| rows.iter().find(|r| r["key"] == key).cloned().unwrap();
    let feed = of(&rows, "layout/main/feed");
    assert_eq!(
        json!([
            feed["id"],
            feed["inside"],
            feed["after"],
            feed["changed"],
            feed["options"]
        ]),
        json!([null, "layout/aside", "", true, {"most": 5, "title": null}])
    );
    assert_eq!(of(&rows, "layout/aside/people")["hidden"], true);
    assert!(layout(ada).await.is_empty());

    // Once the place has its own, the changes are over that, by the same keys.
    let parts = json!([
        {"module": "region", "key": "layout/main", "parts": [{"module": "feed", "key": "layout/main/feed", "options": {"title": "New", "sort": "hot"}}]},
        {"module": "region", "key": "layout/aside", "parts": [{"module": "people", "key": "layout/aside/people"}]}
    ]);
    let set = json!({"place": place, "layout": "forum", "parts": parts});
    w.act(ada, "set_layout", set.clone()).await;
    let ids = |rows: &[Value]| rows.iter().map(|r| r["id"].clone()).collect::<Vec<_>>();
    let before = ids(&layout(ada).await);
    let rows = layout(bo).await;
    assert_eq!(rows.len(), 3);
    let feed = of(&rows, "layout/main/feed");
    assert_eq!(feed["within"], of(&rows, "layout/aside")["id"]);
    assert_eq!(feed["options"], json!({"sort": "hot", "most": 5}));
    // Set again, they are the same parts.
    w.act(ada, "set_layout", set).await;
    assert_eq!(ids(&layout(ada).await), before);
    assert_eq!(layout(bo).await, rows);
    assert_eq!(
        w.try_act(
            ada,
            "add_part",
            json!({"place": place, "layout": "forum", "module": "x", "key": "layout/main"})
        )
        .await,
        Err("AN409".into())
    );
    w.act(
        bo,
        "reset_layout",
        json!({"place": place, "layout": "forum"}),
    )
    .await;
    assert_eq!(ids(&layout(bo).await), before);
}
