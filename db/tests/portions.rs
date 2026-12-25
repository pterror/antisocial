//! Work that can be long is done in portions, and comes out the same however small they are.

mod common;
use common::*;
use sqlx::PgPool;

/// As small as they get.
async fn tiny(w: &World) {
    w.run("update bound set n = 0 where what in ('seconds a portion', 'rows a portion')")
        .await;
}
async fn settle(w: &World) -> i64 {
    let mut rounds = 0;
    while w.one("select run_later()").await != json!(0) {
        rounds += 1;
        assert!(rounds < 20_000);
    }
    rounds
}
async fn fade(w: &World) {
    let mut rounds = 0;
    while w.one("select forget_old()").await == json!(false) {
        rounds += 1;
        assert!(rounds < 20_000);
    }
}
async fn n(w: &World, sql: String) -> i64 {
    w.one(sql).await.as_i64().unwrap()
}

/// Someone with words in a channel, on their page and under others', likes, and sam's comments among them.
async fn busy(w: &World, as_: &str) -> [i64; 4] {
    let [priya, sam, owner] = [
        w.person(&format!("priya{as_}")).await,
        w.person(&format!("sam{as_}")).await,
        w.person(&format!("owner{as_}")).await,
    ];
    let (place, channel) = w.community(owner, true).await;
    for p in [priya, sam] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    w.act(
        priya,
        "allow",
        json!({"thing": priya, "act": "add", "stand": "anyone"}),
    )
    .await;
    for i in 0..70 {
        let post = w
            .say(
                priya,
                if i % 2 == 0 { channel } else { priya },
                &format!("words {i}"),
            )
            .await;
        if i % 7 == 0 {
            w.say(sam, post, "a comment").await;
        }
        if i % 5 == 0 {
            let own = w.say(priya, post, "words of my own under it").await;
            w.act(
                priya,
                "change",
                json!({"thing": own, "text": "words changed"}),
            )
            .await;
        }
        let other = w.say(sam, channel, "sam's").await;
        w.act(priya, "like", json!({"thing": other})).await;
    }
    w.say(sam, priya, "on your page").await;
    [priya, sam, channel, place]
}

#[sqlx::test(migrations = "./migrations")]
async fn a_lot_of_words_go_a_few_at_a_time(db: PgPool) {
    let w = World::new(db);
    let [priya, sam, channel, _] = busy(&w, "").await;
    tiny(&w).await;
    w.act(priya, "remove_mine", json!({"place": channel})).await;
    // Asking again while it's going on changes nothing, and what's said meanwhile stays.
    assert_eq!(
        w.act(priya, "remove_mine", json!({"place": channel})).await,
        json!(0)
    );
    let since = w.say(priya, channel, "said since").await;
    assert!(settle(&w).await > 5);
    let words = async |place: i64| {
        n(&w, format!("select count(*) from placed p join said s using (thing) join thing t on t.id = p.thing where p.place = {place} and t.author = {priya}")).await
    };
    assert_eq!([words(channel).await, words(priya).await], [1, 35]);
    assert!(w.may(sam, "see", since).await);
    w.act(priya, "remove_mine", json!({})).await;
    settle(&w).await;
    assert_eq!([words(channel).await, words(priya).await], [0, 0]);
    assert_eq!(n(&w, "select count(*) from said where body = 'a comment' or body like 'sam%' or body = 'on your page'".into()).await, 10 + 70 + 1);
    assert_eq!(
        n(
            &w,
            "select count(*) from history where was::text like '%words%'".into()
        )
        .await,
        0
    );
    assert_eq!(n(&w, "select count(*) from removal".into()).await, 0);
    assert_eq!(
        n(
            &w,
            format!("select count(*) from liked where person = {priya}")
        )
        .await,
        70
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn someone_with_a_lot_goes_a_little_at_a_time(db: PgPool) {
    for stay in [true, false] {
        let w = World::new(db.clone());
        w.run("update bound set n = 0.05 where what = 'seconds a portion'")
            .await;
        let [priya, sam, channel, _] = busy(&w, if stay { "" } else { "2" }).await;
        let mine = n(
            &w,
            format!("select count(*) from thing where author = {priya}"),
        )
        .await;
        let (before, others) = (n(&w, "select count(*) from said".into()).await, n(&w, format!("select count(*) from placed p join thing t on t.id = p.thing where t.author = {sam}")).await);
        let on_page = n(
            &w,
            format!("select max(thing) from placed where place = {priya}"),
        )
        .await;
        tiny(&w).await;
        w.act(priya, "delete_me", json!({"words_stay": stay})).await;
        // Gone at once, though there's much still to do.
        assert!(n(&w, "select count(*) from removal".into()).await == 1);
        assert_eq!(
            w.try_act(
                priya,
                "say",
                json!({"place": channel, "text": "still here"})
            )
            .await,
            Err("AN403".into())
        );
        assert!(!w.may(sam, "see", priya).await);
        assert_eq!(
            n(
                &w,
                format!("select count(*) from named where thing = {priya}")
            )
            .await,
            0
        );
        settle(&w).await;
        assert_eq!(n(&w, format!("select (select count(*) from thing where id = {priya} or author = {priya}) + (select count(*) from liked where person = {priya}) + (select count(*) from history where thing = {priya}) + (select count(*) from removal)")).await, 0);
        assert_eq!(
            n(
                &w,
                format!("select count(*) from words where {priya} = any (places)")
            )
            .await,
            0
        );
        assert_eq!(n(&w, format!("select count(*) from placed p join thing t on t.id = p.thing where t.author = {sam}")).await, others);
        assert!(w.may(sam, "see", on_page).await);
        let left = n(&w, "select count(*) from said".into()).await;
        assert_eq!(left, if stay { before } else { before - mine }, "{stay}");
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn many_rules_about_one_place_take_turns(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    let (_, channel) = w.community(a, true).await;
    for i in 0..30 {
        w.act(a, "when_then", json!({"place": channel, "what": "placed", "act": "say", "args": {"place": a, "text": format!("heard {i}")}})).await;
    }
    tiny(&w).await;
    w.say(a, channel, "hello").await;
    // Something set for a time gets its turn before all of those have had theirs.
    w.run("update later set at = at - interval '1 hour'").await;
    w.act(
        b,
        "do_later",
        json!({"at": "2030-01-01", "act": "say", "args": {"place": b, "text": "on time"}}),
    )
    .await;
    w.run("update later set at = now() where person is not null")
        .await;
    let mut turns = 0;
    while n(&w, format!("select count(*) from placed where place = {b}")).await == 0 {
        w.one("select run_later()").await;
        turns += 1;
    }
    assert!(turns < 20, "{turns}");
    settle(&w).await;
    assert_eq!(n(&w, format!("select count(distinct s.body) from placed p join said s using (thing) where p.place = {a}")).await, 30);
    assert_eq!(
        n(
            &w,
            format!("select count(*) from placed p join said s using (thing) where p.place = {a}")
        )
        .await,
        30
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn what_is_to_be_forgotten_is_found_wherever_it_is(db: PgPool) {
    let w = World::new(db);
    let a = w.person("a").await;
    let (place, channel) = w.community(a, true).await;
    let (other, other_channel) = w.community(a, true).await;
    tiny(&w).await;
    let post = w.say(a, channel, "one").await;
    let comment = w.say(a, post, "two").await;
    let gone = w.say(a, comment, "three").await;
    let away = w.say(a, other_channel, "four").await;
    for t in [post, comment, gone, away] {
        w.act(a, "change", json!({"thing": t, "text": "changed"}))
            .await;
    }
    w.act(a, "remove", json!({"thing": gone})).await;
    // Places inside each other.
    w.run(format!(
        "insert into placed (thing, place) values ({place}, {comment})"
    ))
    .await;
    let kept = async |t: i64| {
        n(
            &w,
            format!("select count(*) from history where thing = {t} and tbl = 'said'::regclass"),
        )
        .await
    };
    fade(&w).await;
    assert_eq!(
        [
            kept(post).await,
            kept(comment).await,
            kept(gone).await,
            kept(away).await
        ],
        [1, 1, 2, 1]
    );
    // What was there when it was said, at any depth.
    w.act(
        a,
        "keep_for",
        json!({"place": place, "what": "changed", "lasts": "0"}),
    )
    .await;
    w.act(
        a,
        "keep_for",
        json!({"place": place, "what": "removed", "lasts": "0"}),
    )
    .await;
    fade(&w).await;
    assert_eq!(
        [
            kept(post).await,
            kept(comment).await,
            kept(gone).await,
            kept(away).await
        ],
        [0, 0, 0, 1]
    );
    w.run(format!("delete from placed where thing = {place}"))
        .await;
    // What comes there later with a past, and what changes there from now on.
    w.act(
        a,
        "move",
        json!({"thing": other_channel, "from": other, "to": place}),
    )
    .await;
    w.act(a, "change", json!({"thing": post, "text": "again"}))
        .await;
    fade(&w).await;
    assert_eq!([kept(post).await, kept(away).await], [0, 0]);
    assert_eq!(
        n(
            &w,
            "select (select count(*) from fade) + (select count(*) from fade_walk)".into()
        )
        .await,
        0
    );
    // Nothing waits anywhere for a place that keeps everything.
    let page = w.say(a, a, "on my page").await;
    w.act(a, "change", json!({"thing": page, "text": "changed"}))
        .await;
    w.act(a, "remove", json!({"thing": page})).await;
    assert_eq!(n(&w, "select count(*) from fade".into()).await, 0);
}

/// However many facts and ways to stand there are, each is still found, counted or not.
#[sqlx::test(migrations = "./migrations")]
async fn among_many_each_is_found(db: PgPool) {
    let w = World::new(db);
    let [a, b] = [w.person("a").await, w.person("b").await];
    w.run("create schema many; do $$ begin for i in 1..23 loop
        execute format('create table many.f%s (thing bigint, person bigint, primary key (thing, person))', i);
        perform add_fact(format('many.f%s', i)::regclass, 'thing', 'person');
        if i % 3 = 0 then perform counts(format('many.f%s', i)::regclass, 'thing'); end if;
        perform add_standing('f' || i, format('many.f%s', i)::regclass, 'thing', 'person'); end loop; end $$").await;
    for i in 1..=23 {
        let t = w.thing(a).await;
        w.run(format!("insert into many.f{i} values ({t}, {b})"))
            .await;
        assert_eq!(
            w.one(format!(
                "select jsonb_path_query_array(mine, '$[*].what') from card({b}, {t}, null)"
            ))
            .await,
            json!([format!("many.f{i}")])
        );
        assert_eq!(
            w.one(format!(
                "select jsonb_agg(s.name) from standing s where stands(s.name, {t}, {b})"
            ))
            .await,
            json!([format!("f{i}")])
        );
    }
    w.run(format!("insert into member (of, person) values ({a}, {b})"))
        .await;
    assert_eq!(
        w.one(format!(
            "select jsonb_agg(s.name) from standing s where stands(s.name, {a}, {b})"
        ))
        .await,
        json!(["member"])
    );
}

/// A filter or rule about the whole world is about everything.
#[sqlx::test(migrations = "./migrations")]
async fn the_world_is_a_place_too(db: PgPool) {
    let w = World::new(db);
    let a = w.person("a").await;
    w.run("insert into filter (place, how, what, does) values (1, 'text', 'frog', 'refuse')")
        .await;
    assert_eq!(
        w.try_act(a, "say", json!({"place": a, "text": "a frog"}))
            .await,
        Err("AN403".into())
    );
    let t = w.say(a, a, "a newt").await;
    assert_eq!(
        w.try_act(a, "change", json!({"thing": t, "text": "a frog"}))
            .await,
        Err("AN403".into())
    );
}
