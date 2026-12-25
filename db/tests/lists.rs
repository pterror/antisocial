//! What lists of many things need: reading by what a thing has, counts, whose names are on it, and by what's best.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

/// Pseudorandom, the same each time.
struct Dice(u64);
impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 33) as usize % sides
    }
    fn of<T: Copy>(&mut self, some: &[T]) -> T {
        some[self.roll(some.len())]
    }
}

/// It may be refused, and nothing else.
fn may_fail(did: Result<Value, String>) {
    if let Err(e) = did {
        assert!(e.starts_with("AN"), "{e}");
    }
}

async fn file(w: &World, who: i64, name: &str) -> i64 {
    let (kind, of) = name.split_once('/').unwrap();
    let hash = format!(
        "{:0>64}",
        name.bytes().map(|b| format!("{b:02x}")).collect::<String>()
    );
    w.run(format!("insert into file (hash, type, size, arrived) values (decode('{hash}', 'hex'), '{kind}/{of}', 3, 3) on conflict do nothing"))
        .await;
    w.make(who, "add_media", json!({"file": hash})).await
}

/// However things came to be where they are, the counts are what one would count, for each who asks, and what's read by what
/// it has is what one would pick out.
#[sqlx::test(migrations = "./migrations")]
async fn counts_and_choices_are_what_reading_all_of_it_gives(db: PgPool) {
    let w = World::new(db);
    let mut people = vec![];
    for name in ["ada", "bo", "cy", "dee"] {
        people.push(w.person(name).await);
    }
    let ada = people[0];
    let (server, general) = w.community(ada, true).await;
    for p in &people[1..] {
        w.act(*p, "join_in", json!({"place": server})).await;
    }
    let other = w
        .make(
            ada,
            "create_channel",
            json!({"place": server, "name": "other"}),
        )
        .await;
    let list = w.make(ada, "create_list", json!({"name": "a list"})).await;
    let mut dice = Dice(7);
    let mut said: Vec<(i64, i64)> = vec![];
    let places = [general, other, list];
    for step in 0..260 {
        let who = dice.of(&people);
        let (thing, whose) = if said.is_empty() {
            (0, who)
        } else {
            dice.of(&said)
        };
        // Some of these are refused, which is as good.
        match dice.roll(if said.len() < 5 { 4 } else { 16 }) {
            0..4 => {
                let mut with = vec![];
                for kind in ["image/a", "video/b", "audio/c", "image/d"] {
                    if dice.roll(4) == 0 {
                        with.push(file(&w, who, kind).await);
                    }
                }
                let text = dice.of(&["hello", "look: https://example.org"]);
                let mut args = json!({"place": dice.of(&places[..2]), "text": text, "with": with});
                match dice.roll(8) {
                    0 => args["quiet"] = json!(true),
                    1 => args["until"] = json!("2999-01-01"),
                    _ => {}
                }
                if let Ok(t) = w.try_act(who, "say", args).await {
                    said.push((t.as_i64().unwrap(), who));
                }
                if with.first().is_some_and(|_| dice.roll(3) == 0) {
                    may_fail(
                    w.try_act(who, "allow", json!({"thing": with[0], "act": "see", "stand": "anyone", "yes": false})).await);
                }
            }
            4 => {
                may_fail(
                    w.try_act(whose, "allow", json!({"thing": thing, "act": "see", "stand": "anyone", "yes": dice.roll(2) == 0})).await);
            }
            5 => {
                may_fail(
                    w.try_act(whose, "allow", json!({"thing": thing, "act": "see", "stand": "self", "who": who})).await);
            }
            6 => {
                may_fail(
                    w.try_act(whose, "no_rule", json!({"thing": thing, "act": "see", "stand": "anyone"})).await);
                w.run(format!("delete from may where thing = {thing} and stand = 'anyone'")).await;
            }
            7 => {
                may_fail(
                    w.try_act(who, "block", json!({"who": dice.of(&people)})).await);
            }
            8 => {
                may_fail(
                    w.try_act(whose, "edit", json!({"thing": thing, "text": dice.of(&["changed", "at https://example.net"])})).await);
            }
            9 => {
                may_fail(
                    w.try_act(ada, "put", json!({"thing": thing, "place": list, "shares": false})).await);
            }
            10 => {
                may_fail(
                    w.try_act(whose, "remove", json!({"thing": thing})).await);
                said.retain(|s| s.0 != thing);
            }
            11 => w.run(format!("update placed set held = not held where thing = {thing}")).await,
            12 => w.run(format!("update placed set quiet = not quiet where thing = {thing}")).await,
            13 => w.run(format!("update placed set until = case when until is null then timestamptz '2000-01-01' end where thing = {thing}")).await,
            14 => {
                may_fail(
                    w.try_act(who, "copy", json!({"thing": thing, "place": dice.of(&places[..2])})).await);
            }
            _ => {
                let picture = file(&w, whose, "image/e").await;
                w.run(format!("insert into placed (thing, place, actor, quiet) values ({picture}, {thing}, {whose}, true)")).await;
            }
        }
        if step % 10 != 9 {
            continue;
        }
        // What's kept is what one would find by looking.
        for (kept, right) in [
            (
                "select place, thing, what, pos from has_in",
                "select p.place, p.thing, x, p.pos from placed p, unnest(has_there(p.thing, p.quiet)) x",
            ),
            (
                "select place, thing from apart_in",
                "select place, thing from placed where is_apart(thing)",
            ),
            (
                "select place, has::text[], sum(n) from amount_of group by 1, 2 having sum(n) <> 0",
                "select place, has, count(*) from (select p.place, has_there(p.thing, false) as has from placed p where p.shares and p.plain and not p.quiet) x where has <> '{}' group by 1, 2",
            ),
        ] {
            let wrong = w
                .one(format!("select jsonb_agg(x) from ((({kept}) except all ({right})) union all (({right}) except all ({kept}))) x"))
                .await;
            assert_eq!(wrong, Value::Null, "{step}: {kept}");
        }
        for me in people.iter().map(|p| p.to_string()).chain(["null".into()]) {
            for place in places {
                let all = w.one(format!("select coalesce(jsonb_agg(x), '[]') from (select s.thing, s.pos, s.quiet, case when can({me}, 'see', s.thing, true) then array(select h.what from has_in h where h.thing = s.thing and h.place = {place} and sees_it_has({me}, s.thing, array[h.what]) order by h.what) else '{{}}' end as has from shown({me}, {place}) s) x")).await;
                let all: Vec<Value> = all.as_array().unwrap().clone();
                let loud: Vec<&Value> = all.iter().filter(|x| x["quiet"] == false).collect();
                let got = w
                    .one(format!(
                        "select to_jsonb(c) from counted_in({me}, {place}) c"
                    ))
                    .await;
                assert_eq!(
                    (got["n"].as_u64().unwrap() as usize, &got["about"]),
                    (loud.len(), &json!(false)),
                    "{step}: {me} in {place}: {got}"
                );
                let mut of = std::collections::BTreeMap::new();
                for x in loud.iter().filter(|x| x["has"] != json!([])) {
                    *of.entry(x["has"].to_string()).or_insert(0) += 1;
                }
                let theirs = got["of"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|x| (x[0].to_string(), x[1].as_u64().unwrap()))
                    .collect();
                assert_eq!(of, theirs, "{step}: {me} in {place}");

                for want in [
                    vec!["image"],
                    vec!["image|video"],
                    vec!["image|sound", "link"],
                    vec!["file", "video", "link"],
                ] {
                    let fits = |x: &&Value| {
                        want.iter().all(|g| {
                            g.split('|')
                                .any(|a| x["has"].as_array().unwrap().contains(&json!(a)))
                        })
                    };
                    let mut right: Vec<(i64, i64)> = all
                        .iter()
                        .filter(fits)
                        .map(|x| (x["pos"].as_i64().unwrap(), x["thing"].as_i64().unwrap()))
                        .collect();
                    right.sort_unstable_by(|a, b| b.cmp(a));
                    // Two at a time.
                    let (mut found, mut before) = (vec![], "null, null".to_owned());
                    loop {
                        let page = w
                            .one(format!("select coalesce(jsonb_agg(jsonb_build_array(h.pos, h.thing)), '[]') from those_with({me}, {place}, '{{{}}}', {before}, 2) h", want.join(",")))
                            .await;
                        let page: Vec<(i64, i64)> = serde_json::from_value(page).unwrap();
                        let Some(last) = page.last() else { break };
                        before = format!("{}, {}", last.0, last.1);
                        found.extend(page);
                    }
                    assert_eq!(found, right, "{step}: {me} in {place}, {want:?}");
                }
            }
        }
    }
    assert!(said.len() > 30, "{}", said.len());
}

#[sqlx::test(migrations = "./migrations")]
async fn lists_and_searches_can_be_by_what_there_is(db: PgPool) {
    let w = World::new(db);
    let [ada, bo] = [w.person("ada").await, w.person("bo").await];
    w.act(bo, "follow", json!({"place": ada})).await;
    let mut posts = vec![];
    for (text, kinds) in [
        ("a photo", vec!["image/a"]),
        ("a film", vec!["video/b"]),
        ("both", vec!["image/c", "video/d"]),
        ("words", vec![]),
    ] {
        let mut with = vec![];
        for k in kinds {
            with.push(file(&w, ada, k).await);
        }
        posts.push(
            w.make(
                ada,
                "say",
                json!({"place": ada, "text": text, "with": with}),
            )
            .await,
        );
    }
    let story = file(&w, ada, "image/story").await;
    let story = w.make(ada, "say", json!({"place": ada, "text": "today", "with": [story], "quiet": true, "until": "2999-01-01"})).await;
    let [photo, film, both, _] = posts[..] else {
        unreachable!()
    };
    for (want, right) in [
        (vec!["image"], vec![story, both, photo]),
        (vec!["image|video"], vec![story, both, film, photo]),
        (vec!["image", "video"], vec![both]),
    ] {
        let page = w
            .ask(
                PLACE,
                vec![Id(bo), Id(ada), NoId, Count(9), Texts(want.clone())],
            )
            .await;
        assert_eq!(ids(&page, "thing"), right, "{want:?}");
        let feed = w
            .ask(
                FEED,
                vec![Id(bo), NoId, NoId, Count(9), Texts(want.clone())],
            )
            .await;
        assert_eq!(ids(&feed, "thing"), right, "{want:?}");
        let feed = w
            .ask(
                FEED,
                vec![Id(bo), NoId, NoId, Count(1), Texts(want.clone())],
            )
            .await;
        assert_eq!(ids(&feed, "thing"), right[..1], "{want:?}");
        let found = w
            .ask(
                SEARCH,
                vec![
                    Id(bo),
                    NoText,
                    NoId,
                    NoId,
                    NoId,
                    Count(9),
                    Texts(want.clone()),
                    NoId,
                    NoTime,
                    NoTime,
                ],
            )
            .await;
        assert_eq!(ids(&found, "thing"), right, "{want:?}");
        let story_ = found.iter().find(|r| r["thing"] == story);
        assert!(
            story_.is_none_or(
                |r| r["quiet"] == true && r["until"].as_str().unwrap().starts_with("2999")
            ),
            "{found:?}"
        );
        assert!(
            found
                .iter()
                .filter(|r| r["thing"] != story)
                .all(|r| r["quiet"] == false && r["until"].is_null())
        );
        let found = w
            .ask(
                SEARCH_IN,
                vec![
                    Id(bo),
                    NoText,
                    Ids(vec![ada]),
                    NoId,
                    NoId,
                    Count(9),
                    Texts(want.clone()),
                    NoId,
                    NoTime,
                    NoTime,
                ],
            )
            .await;
        assert_eq!(ids(&found, "thing"), right, "{want:?}");
        assert!(
            found
                .iter()
                .all(|r| (r["quiet"] == true) == (r["thing"] == story)
                    && r["until"].is_null() == (r["thing"] != story)),
            "{found:?}"
        );
    }
    let counts = w
        .ask(COUNTS, vec![Id(bo), Ids(vec![ada]), Count(1000)])
        .await;
    assert_eq!(counts[0]["n"], 4, "{counts:?}");
    // Without its picture it's only words.
    let picture = w
        .one(format!(
            "select p.thing from placed p where p.place = {photo}"
        ))
        .await;
    w.act(ada, "remove", json!({"thing": picture})).await;
    let page = w
        .ask(
            PLACE,
            vec![Id(bo), Id(ada), NoId, Count(9), Texts(vec!["image"])],
        )
        .await;
    assert_eq!(ids(&page, "thing"), [story, both]);
    let counts = w
        .ask(COUNTS, vec![Id(bo), Ids(vec![ada]), Count(1000)])
        .await;
    assert_eq!(counts[0]["of"].as_array().unwrap().len(), 2);
}

/// What was done with what somebody said deep in a place is found by those who keep order there, also after what it was in has gone.
#[sqlx::test(migrations = "./migrations")]
async fn whoever_keeps_order_sees_what_was_done_at_any_depth(db: PgPool) {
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
    let keeper = w
        .make(
            ada,
            "create_role",
            json!({"place": server, "name": "keeper", "rank": 5}),
        )
        .await;
    w.act(
        ada,
        "allow",
        json!({"thing": server, "act": "moderate", "stand": "member", "who": keeper}),
    )
    .await;
    w.act(
        ada,
        "allow",
        json!({"thing": server, "act": "delete", "stand": "member", "who": keeper}),
    )
    .await;
    w.act(ada, "give_role", json!({"role": keeper, "person": cy}))
        .await;
    let hidden = w
        .make(
            ada,
            "create_channel",
            json!({"place": server, "name": "hidden"}),
        )
        .await;
    w.act(
        ada,
        "allow",
        json!({"thing": hidden, "act": "see", "stand": "anyone", "yes": false}),
    )
    .await;
    w.act(
        ada,
        "allow",
        json!({"thing": hidden, "act": "see", "stand": "self", "who": bo}),
    )
    .await;

    let post = w.say(bo, general, "a post").await;
    let comment = w.say(bo, post, "a comment").await;
    w.act(ada, "remove", json!({"thing": comment, "why": "rude"}))
        .await;
    let there = w.say(ada, hidden, "a post there").await;
    let deep = w.say(ada, there, "a comment there").await;
    w.act(ada, "remove", json!({"thing": deep, "why": "hush"}))
        .await;
    let whys = async |who: i64, place: i64| {
        let rows = w
            .ask(DEEDS, vec![Id(who), Id(place), NoId, Count(50)])
            .await;
        rows.into_iter()
            .filter(|r| r["did"] == "removed")
            .map(|r| r["why"].as_str().unwrap_or("").to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(whys(ada, server).await, ["hush", "rude"]);
    assert_eq!(whys(cy, server).await, ["rude"]);
    assert_eq!(whys(cy, general).await, ["rude"]);
    assert!(whys(bo, server).await.is_empty());
    // The post goes, and then the channel that not everybody saw.
    w.act(ada, "remove", json!({"thing": post, "why": "old"}))
        .await;
    w.act(ada, "remove", json!({"thing": hidden, "why": "done with"}))
        .await;
    assert_eq!(whys(ada, server).await, ["done with", "old", "rude"]);
    assert_eq!(whys(cy, server).await, ["done with", "old", "rude"]);
}

/// Any place can be read by any ranking, whether or not whoever arranges it chose that.
#[sqlx::test(migrations = "./migrations")]
async fn a_ranking_nobody_chose_is_worked_out_and_then_kept(db: PgPool) {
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
    let mut posts = vec![];
    for n in 0..6 {
        posts.push(w.say(ada, general, &format!("post {n}")).await);
    }
    for (who, n) in [(bo, 1), (cy, 1), (ada, 1), (bo, 4), (cy, 4), (bo, 0)] {
        w.act(who, "like", json!({"thing": posts[n]})).await;
    }
    let best = async |after: Option<(f64, i64)>, among: i32| {
        let mut args = vec![
            Id(ada),
            Id(general),
            Text("liked"),
            NoReal,
            NoId,
            Count(2),
            NoTime,
            Count(among),
        ];
        if let Some((score, thing)) = after {
            (args[3], args[4]) = (Real(score), Id(thing));
        }
        w.ask(RANKED, args).await
    };
    let rest = async |among| {
        let first = best(None, among).await;
        assert_eq!(ids(&first, "thing"), [posts[1], posts[4]]);
        let last = &first[1];
        ids(
            &best(Some((last["score"].as_f64().unwrap(), posts[4])), among).await,
            "thing",
        )
    };
    assert_eq!(rest(100).await, [posts[0], posts[5]]);
    // Of only the newest, if that's all that's asked for.
    assert_eq!(ids(&best(None, 3).await, "thing"), [posts[4], posts[5]]);

    let ask = "select rank_asked(ID, 'liked')".replace("ID", &general.to_string());
    w.run(&ask).await;
    w.run(&ask).await;
    assert_eq!(rest(100).await, [posts[0], posts[5]]);
    while w.one("select rank_again()").await != json!(0) {}
    assert_eq!(
        w.one("select jsonb_agg(below) from ranks_by").await,
        json!([null])
    );
    // Now from what's kept, so it no longer matters how many are looked at.
    assert_eq!(rest(1).await, [posts[0], posts[5]]);
    w.act(cy, "like", json!({"thing": posts[0]})).await;
    w.act(ada, "like", json!({"thing": posts[0]})).await;
    w.act(cy, "like", json!({"thing": posts[4], "yes": false}))
        .await;
    while w.one("select rank_again()").await != json!(0) {}
    assert_eq!(ids(&best(None, 1).await, "thing"), [posts[1], posts[0]]);

    // Not for ever, unless whoever arranges the place wants it.
    w.run("update ranks_by set asked = now() - interval '2 days'")
        .await;
    assert_eq!(w.one("select ranks_unasked('3 days')").await, 0);
    assert_eq!(w.one("select ranks_unasked('1 day')").await, 1);
    assert_eq!(w.one("select count(*) from ranked").await, 0);
    w.act(
        ada,
        "rank_by",
        json!({"place": general, "ranking": "liked"}),
    )
    .await;
    w.run(&ask).await;
    assert_eq!(
        w.one("select jsonb_agg(asked) from ranks_by").await,
        json!([null])
    );
}

/// A list says of everybody in it what a line about them shows.
#[sqlx::test(migrations = "./migrations")]
async fn members_come_with_their_handles_and_flairs(db: PgPool) {
    let w = World::new(db);
    let [ada, bo] = [w.person("ada").await, w.person("bo").await];
    let (server, general) = w.community(ada, true).await;
    w.act(bo, "join_in", json!({"place": server})).await;
    w.act(bo, "take_handle", json!({"name": "bobo", "thing": bo}))
        .await;
    w.act(
        bo,
        "set_detail",
        json!({"thing": bo, "label": "pronouns", "value": "they"}),
    )
    .await;
    w.act(
        bo,
        "set_detail",
        json!({"thing": bo, "label": "flair", "value": "everywhere"}),
    )
    .await;
    w.act(
        bo,
        "set_detail_here",
        json!({"place": server, "label": "flair", "value": "tree frogs"}),
    )
    .await;
    let rows = w
        .ask(MEMBERS, vec![Id(ada), Id(server), NoText, NoId, Count(9)])
        .await;
    let of = |who: i64| rows.iter().find(|r| r["person"] == who).unwrap();
    assert_eq!(
        (&of(ada)["moderates"], &of(bo)["moderates"]),
        (&json!(true), &json!(false))
    );
    assert_eq!(of(bo)["handle"], "bobo");
    assert_eq!(
        of(bo)["details"],
        json!([{"label": "flair", "value": "tree frogs"}, {"label": "pronouns", "value": "they"}])
    );
    // The same in what's in there, and otherwise elsewhere.
    for (place, flair) in [
        (general.to_string(), "tree frogs"),
        ("null".into(), "everywhere"),
    ] {
        let d = w.one(format!("select details_of({bo}, {place})")).await;
        assert_eq!(d[0]["value"], flair);
    }
    // A list hasn't room for a life's story.
    w.act(
        bo,
        "set_detail",
        json!({"thing": bo, "label": "a story", "value": "x".repeat(990)}),
    )
    .await;
    assert_eq!(
        w.one(format!("select jsonb_array_length(details_of({bo}, null))"))
            .await,
        1
    );
    assert_eq!(
        w.one(format!(
            "select jsonb_array_length(details_of({bo}, null, null))"
        ))
        .await,
        3
    );
}

/// However slow the machine is, whoever opens a copy that isn't large finds all of it.
#[sqlx::test(migrations = "./migrations")]
async fn a_copy_that_isnt_large_is_whole_at_once(db: PgPool) {
    let w = World::new(db);
    let ada = w.person("ada").await;
    let (server, general) = w.community(ada, true).await;
    w.run("update bound set n = 0 where what = 'seconds a portion'")
        .await;
    let post = w
        .make(ada, "say", json!({"place": general, "text": "one"}))
        .await;
    w.act(
        ada,
        "say",
        json!({"place": general, "text": "an answer", "reply_to": post}),
    )
    .await;
    let copy = w
        .make(ada, "copy", json!({"thing": general, "place": server}))
        .await;
    assert_eq!(
        w.one(format!(
            "select jsonb_build_array(c.at, (select count(*) from refers where thing = {copy} and how = 'copy'),
               (select count(*) from within(array[{copy}::bigint]) w join placed p on p.place = w join said s on s.thing = p.thing))
             from copying c"
        ))
        .await,
        json!(["done", 1, 2])
    );
}

/// A place from elsewhere that something in here points at, and whose it is to be seen, is among its pages if asked for.
#[sqlx::test(migrations = "./migrations")]
async fn pages_that_are_only_pointed_at(db: PgPool) {
    let w = World::new(db);
    let [ada, bo] = [w.person("ada").await, w.person("bo").await];
    let page = async |who: i64, name: &str, place: i64| {
        w.make(
            who,
            "create_channel",
            json!({"place": place, "name": name, "style": "page"}),
        )
        .await
    };
    let (book, _) = w.community(ada, true).await;
    let (other, _) = w.community(bo, true).await;
    let a = page(ada, "a", book).await;
    let b = page(ada, "b", a).await;
    let theirs = page(bo, "theirs", other).await;
    let hidden = page(bo, "hidden", other).await;
    w.act(
        bo,
        "allow",
        json!({"thing": hidden, "act": "see", "stand": "anyone", "who": 1, "yes": false}),
    )
    .await;
    for (p, at) in [(theirs, b), (theirs, a), (b, book)] {
        w.act(
            ada,
            "put",
            json!({"thing": p, "place": at, "shares": false}),
        )
        .await;
    }
    // Whoever hides it put it there themselves, so that ada doesn't.
    let ask = async |pointed: bool| {
        w.ask(
            PAGES,
            vec![
                Id(ada),
                Id(book),
                Texts(vec!["page"]),
                NoId,
                Count(50),
                Yes(pointed),
            ],
        )
        .await
    };
    assert_eq!(ids(&ask(false).await, "thing"), [a, b]);
    let rows = ask(true).await;
    assert_eq!(ids(&rows, "thing"), [a, b, theirs]);
    let from = |n: usize| ids(rows[n]["pointed"].as_array().unwrap(), "place");
    assert_eq!(
        (from(0), from(1), from(2)),
        (vec![], vec![book], vec![b, a])
    );
    assert_eq!(
        (&rows[1]["place"], &rows[2]["place"]),
        (&json!(a), &Value::Null)
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn as_many_pieces_around_the_words_as_are_asked_for(db: PgPool) {
    let w = World::new(db);
    let ada = w.person("ada").await;
    let (_, general) = w.community(ada, true).await;
    let text = [" heron"; 5].join(&" and so on".repeat(30));
    w.act(ada, "say", json!({"place": general, "text": text}))
        .await;
    let pieces = async |n: i32| {
        let args = vec![
            Id(ada),
            Text("heron"),
            Ids(vec![general]),
            NoId,
            NoId,
            Count(9),
            NoTexts,
            NoId,
            NoTime,
            NoTime,
            NoText,
            NoId,
            Count(n),
        ];
        let found = w.ask(SEARCH_IN, args).await;
        found[0]["excerpt"]
            .as_str()
            .unwrap()
            .matches('\u{2}')
            .count()
    };
    assert_eq!((pieces(0).await, pieces(4).await), (2, 4));
}
