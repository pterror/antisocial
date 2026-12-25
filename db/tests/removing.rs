//! What becomes of what others said when something is removed, and of the place it had.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

struct Pond {
    w: World,
    /// Keeps order there.
    ada: i64,
    bo: i64,
    cy: i64,
    general: i64,
    server: i64,
}

async fn pond(db: PgPool) -> Pond {
    let w = World::new(db);
    let [ada, bo, cy] = [
        w.person("ada").await,
        w.person("bo").await,
        w.person("cy").await,
    ];
    let (server, general) = w.community(ada, true).await;
    for p in [bo, cy] {
        w.act(p, "join_in", json!({"place": server})).await;
    }
    Pond {
        w,
        ada,
        bo,
        cy,
        general,
        server,
    }
}

impl Pond {
    async fn answer(&self, who: i64, place: i64, to: i64, text: &str) -> i64 {
        let args = json!({"place": place, "text": text, "reply_to": to});
        self.w.make(who, "say", args).await
    }
    async fn picture(&self, who: i64) -> i64 {
        self.w
            .run("insert into file (hash, type, size, arrived) values ('\\x00', 'image/png', 3, 3) on conflict do nothing")
            .await;
        self.w
            .make(who, "add_media", json!({"file": "00", "alt": "a heron"}))
            .await
    }
    /// What somebody sees in a place, newest first, with what only keeps its place or without.
    async fn sees(&self, who: i64, place: i64, removed: bool) -> Vec<i64> {
        let args = vec![Id(who), Id(place), NoId, Count(50), NoTexts, Yes(removed)];
        let rows = self.w.ask(PLACE, args).await;
        rows.iter().map(|r| r["thing"].as_i64().unwrap()).collect()
    }
    async fn there(&self, thing: i64) -> bool {
        self.w
            .one(format!(
                "select exists (select 1 from thing where id = {thing})"
            ))
            .await
            == json!(true)
    }
    async fn empty(&self, thing: i64) -> bool {
        self.w.one(format!("select is_empty({thing})")).await == json!(true)
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn a_thread_outlives_what_it_was_about(db: PgPool) {
    let p = pond(db).await;
    let (w, ada, bo, cy) = (&p.w, p.ada, p.bo, p.cy);
    let heron = p.picture(bo).await;
    let m = w
        .make(
            bo,
            "say",
            json!({"place": p.general, "text": "a secret", "name": "secrets", "with": [heron], "mentions": [cy]}),
        )
        .await;
    let thread = w
        .make(bo, "start_thread", json!({"on": m, "name": "about it"}))
        .await;
    let words = w.say(cy, thread, "what cy said").await;
    let other = w.say(cy, p.general, "beside it").await;
    w.act(cy, "like", json!({"thing": m})).await;
    w.act(bo, "remove", json!({"thing": m})).await;

    // Everybody reads on in the thread.
    for who in [ada, bo, cy] {
        assert_eq!(p.sees(who, thread, false).await, [words]);
        assert_eq!(p.sees(who, p.general, false).await, [other]);
        assert_eq!(p.sees(who, p.general, true).await, [other, m]);
    }
    let threads = w
        .ask(THREADS, vec![Id(cy), Id(p.general), Yes(true), Count(9)])
        .await;
    assert_eq!(
        (&threads[0]["thing"], &threads[0]["on"]),
        (&json!(thread), &json!(m))
    );
    // Nothing says what it was, or whose.
    assert!(!p.there(heron).await);
    let args = vec![Id(cy), Id(p.general), NoId, Count(1), NoTexts, Yes(true)];
    let mut args_ = args;
    args_[3] = Count(9);
    let row = &w.ask(PLACE, args_).await[1];
    for c in ["author", "author_name", "name", "body", "actor"] {
        assert_eq!(row[c], Value::Null, "{c}");
    }
    assert_eq!(row["kinds"], json!([]));
    assert_eq!(
        w.one(format!("select count(*) from refers where thing = {m}"))
            .await,
        0
    );
    // Whoever it was still knows, and so do those who keep order.
    for (who, knows) in [(ada, true), (bo, true), (cy, false)] {
        let was = w.ask(VERSIONS, vec![Id(who), Id(m)]).await;
        assert_eq!(was.iter().any(|v| v["was"]["body"] == "a secret"), knows);
    }
    assert_eq!(
        w.try_act(ada, "remove", json!({"thing": m})).await,
        Err("AN409".into())
    );
    // It's nobody's to say anything with, or to put anywhere, also for those who may change what's there.
    let other = w
        .make(
            ada,
            "create_channel",
            json!({"place": p.server, "name": "other"}),
        )
        .await;
    for (act, args) in [
        ("put", json!({"thing": m, "place": other})),
        ("move", json!({"thing": m, "from": p.general, "to": other})),
        ("change", json!({"thing": m, "text": "not what they said"})),
        ("copy", json!({"thing": m, "place": other})),
    ] {
        let r = w.try_act(ada, act, args).await;
        assert!(r.is_err(), "{act}: {r:?}");
    }
    assert!(p.empty(m).await);
    // The last of the thread takes the place that was kept for it along.
    w.act(ada, "remove", json!({"thing": thread})).await;
    assert!(!p.there(m).await && !p.there(words).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn answers_keep_what_they_answer(db: PgPool) {
    let p = pond(db).await;
    let (w, ada, bo, cy) = (&p.w, p.ada, p.bo, p.cy);
    let post = w.say(bo, p.general, "a post").await;
    let first = p.answer(cy, post, post, "first").await;
    let second = p.answer(bo, post, first, "second").await;
    let third = p.answer(cy, post, second, "third").await;
    let aside = p.answer(cy, post, post, "aside").await;
    // One that nothing hangs from goes altogether.
    w.act(cy, "remove", json!({"thing": aside})).await;
    assert!(!p.there(aside).await);
    // Which says nothing about the tables, or every server would read them again.
    let shaped =
        "select count(*) from shaped s where s.xid in (select g.xmin::text::xid8 from gone g)";
    assert_eq!(w.one(shaped).await, 0);
    w.act(cy, "remove", json!({"thing": first})).await;
    w.act(ada, "remove", json!({"thing": second, "why": "rude"}))
        .await;
    assert!(p.empty(first).await && p.empty(second).await);
    let tree = w
        .ask(REPLIES, vec![Id(bo), Id(post), Count(9), Count(9)])
        .await;
    let tree: Vec<_> = tree
        .iter()
        .map(|r| {
            (
                r["thing"].as_i64().unwrap(),
                r["parent"].as_i64().unwrap(),
                r["body"].clone(),
            )
        })
        .collect();
    assert_eq!(
        tree,
        [
            (first, post, Value::Null),
            (second, first, Value::Null),
            (third, second, json!("third"))
        ]
    );
    assert_eq!(
        w.one(format!("select array[a.own, b.own] from gone a, gone b where a.thing = {first} and b.thing = {second}")).await,
        json!([true, false])
    );
    // Only whom it was taken from is told.
    for (who, told) in [(bo, 1), (cy, 0)] {
        let rows = w.ask(NOTICES, vec![Id(who), NoTime, Count(20)]).await;
        let rows: Vec<_> = rows.iter().filter(|r| r["why"] == "removed").collect();
        assert_eq!(rows.len(), told);
        if let Some(r) = rows.first() {
            assert_eq!((&r["about"], &r["actor"]), (&json!(post), &json!(ada)));
        }
    }
    // Once the last of them goes, what was kept for it does as well, all the way up.
    w.act(cy, "remove", json!({"thing": third})).await;
    assert!(!p.there(first).await && !p.there(second).await && p.there(post).await);

    // However long the way up is.
    let mut last = post;
    let mut all = vec![];
    for _ in 0..150 {
        last = p.answer(cy, post, last, "and").await;
        all.push(last);
    }
    for t in &all {
        w.act(cy, "remove", json!({"thing": t})).await;
    }
    while w.one("select run_later()").await != json!(0) {}
    for t in all {
        assert!(!p.there(t).await);
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn a_piece_goes_unless_something_hangs_from_it(db: PgPool) {
    let p = pond(db).await;
    let (w, ada, bo, cy) = (&p.w, p.ada, p.bo, p.cy);
    let [plain, liked] = [p.picture(bo).await, p.picture(bo).await];
    let album = w
        .make(
            bo,
            "say",
            json!({"place": p.general, "text": "an album", "with": [plain, liked]}),
        )
        .await;
    let on_it = p.answer(cy, liked, liked, "that one").await;
    let mine = p.answer(bo, album, album, "taken in june").await;
    w.act(ada, "remove", json!({"thing": album})).await;
    assert!(!p.there(plain).await && p.empty(liked).await && p.empty(album).await);
    assert!(p.there(on_it).await && !p.empty(mine).await);
    assert_eq!(p.sees(cy, album, true).await, [mine, liked]);
    assert_eq!(
        w.one(format!("select count(*) from media where thing = {liked}"))
            .await,
        0
    );
    // What's only somebody's own goes with it.
    let post = w.say(bo, p.general, "alone").await;
    let own = p.answer(bo, post, post, "still alone").await;
    w.act(bo, "remove", json!({"thing": post})).await;
    assert!(!p.there(post).await && !p.there(own).await);
    // With an account that goes, too: nothing is left of its words, and others' stay.
    let post = w.say(bo, p.general, "the last of bo").await;
    let hers = p.answer(cy, post, post, "farewell").await;
    w.act(bo, "delete_me", json!({"words_stay": false})).await;
    while w.one("select run_later()").await != json!(0) {}
    assert!(p.empty(post).await && !p.empty(hers).await);
    assert_eq!(
        w.one(format!(
            "select (select count(*) from history where thing = {post}) + (select count(author) from gone where thing = {post})"
        ))
        .await,
        0
    );
}

/// Whatever is removed by whom, in any order: nobody else's words go with it, nothing loses what it answers, and nothing
/// is told of what was removed.
#[sqlx::test(migrations = "./migrations")]
async fn nobody_loses_what_somebody_else_removed(db: PgPool) {
    let p = pond(db).await;
    let w = &p.w;
    let people = [p.ada, p.bo, p.cy];
    let mut seed = 11u64;
    let mut roll = |n: usize| {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (seed >> 33) as usize % n
    };
    // What there should be: who said it, and what it answers.
    let mut said: Vec<(i64, i64, Option<i64>)> = vec![];
    for step in 0..260 {
        let who = people[roll(3)];
        let any = (!said.is_empty()).then(|| said[roll(said.len())]);
        match (roll(10), any) {
            (0..2, _) | (_, None) => {
                let t = w.say(who, p.general, &format!("said {step}")).await;
                said.push((t, who, None));
            }
            (2..6, Some((to, ..))) => {
                // In what it answers, or beside it.
                let place = if roll(2) == 0 { to } else { p.general };
                let t = p.answer(who, place, to, &format!("said {step}")).await;
                said.push((t, who, Some(to)));
            }
            (n, Some((thing, author, _))) => {
                let by = if n < 8 { author } else { p.ada };
                w.act(by, "remove", json!({"thing": thing})).await;
                while w.one("select run_later()").await != json!(0) {}
                said.retain(|s| s.0 != thing);
                // What was only its author's own, and in it, can have gone with it.
                let left = w.one("select array(select id from thing)").await;
                let left: Vec<i64> = serde_json::from_value(left).unwrap();
                for s in said.iter().filter(|s| !left.contains(&s.0)) {
                    assert_eq!(s.1, author, "step {step}: {s:?} went with {thing}");
                }
                said.retain(|s| left.contains(&s.0));
            }
        }
        for (t, who, to) in &said {
            let there = w.one(format!("select (select author from thing where id = {t}) = {who} and exists (select 1 from said where thing = {t}) and can({who}, 'see', {t})")).await;
            assert_eq!(there, json!(true), "step {step}: {t}");
            if let Some(to) = to {
                let answers = format!(
                    "select exists (select 1 from refers where thing = {t} and how = 'reply' and target = {to})"
                );
                assert_eq!(w.one(answers).await, json!(true), "step {step}: {t}");
            }
        }
        // Everything else there is only keeps a place, for something.
        let bad = w
            .one(format!(
                "select array(select t.id from placed p join thing t on t.id = p.thing where t.id <> {} and not t.id = any ('{{{}}}'::bigint[])
                    and not (is_empty(t.id) and t.author is null and p.until = '-infinity' and not exists (select 1 from said s where s.thing = t.id)
                      and (exists (select 1 from placed x where x.place = t.id) or exists (select 1 from refers r where r.target = t.id))))",
                p.general,
                said.iter().map(|s| s.0.to_string()).collect::<Vec<_>>().join(",")
            ))
            .await;
        assert_eq!(bad, json!([]), "step {step}");
    }
    assert!(
        w.one("select count(*) from gone g join thing t on t.id = g.thing")
            .await
            .as_i64()
            .unwrap()
            > 5
    );
}
