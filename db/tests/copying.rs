//! Copying: a page or a whole community, as a preset or with its history, and what is picked of it.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

async fn finish(w: &World) {
    w.finish_copying().await;
}
/// The one thing in a place that's called so.
async fn named(w: &World, place: i64, name: &str) -> i64 {
    w.one(format!(
        "select to_jsonb(max(p.thing)) from placed p join named n on n.thing = p.thing where p.place = {place} and n.name = '{name}'"
    ))
    .await
    .as_i64()
    .unwrap_or(0)
}
async fn thing(w: &World, key: &Value) -> i64 {
    w.one(format!(
        "select to_jsonb(id) from thing where key = '{}'",
        key.as_str().unwrap()
    ))
    .await
    .as_i64()
    .unwrap()
}
/// What was left behind, as (fact, needs, opens).
async fn lacks(w: &World) -> Value {
    w.one("select coalesce(jsonb_agg(jsonb_build_array(fact, needs, opens) order by fact, needs, opens), '[]') from copying_lacks where job = (select max(id) from copying)")
        .await
}

struct Town {
    w: World,
    owner: i64,
    member: i64,
    place: i64,
    general: i64,
    staff: i64,
    role: i64,
    icon: i64,
    emoji: i64,
    first: i64,
    reply: i64,
    label: i64,
}

/// A community with a private channel, a role, a ban, a picture, an emoji, a label, a pin, a layout and some history.
async fn town(db: PgPool) -> Town {
    let w = World::new(db);
    let [owner, member, banned] = [
        w.person("owner").await,
        w.person("member").await,
        w.person("banned").await,
    ];
    let place = w
        .make(
            owner,
            "create_community",
            json!({"name": "town", "open": true, "channels": ["general"]}),
        )
        .await;
    let general = named(&w, place, "general").await;
    w.act(member, "join_in", json!({"place": place})).await;
    let role = w
        .make(
            owner,
            "create_role",
            json!({"place": place, "name": "staff", "rank": 5, "acts": ["moderate"]}),
        )
        .await;
    let staff = w
        .make(
            owner,
            "create_channel",
            json!({"place": place, "name": "staff only", "only": role}),
        )
        .await;
    w.act(
        owner,
        "send_away",
        json!({"place": place, "person": banned, "ban": true}),
    )
    .await;
    w.run("insert into file (hash, size, type, arrived) select decode(h, 'hex'), 9, 'image/png', 9 from unnest(array['aa', 'ab', 'ac']) h").await;
    let icon = w.make(owner, "add_media", json!({"file": "aa"})).await;
    w.act(
        owner,
        "set_picture",
        json!({"thing": place, "picture": icon, "use": "icon"}),
    )
    .await;
    let emoji = w.make(owner, "add_media", json!({"file": "ab"})).await;
    w.act(
        owner,
        "add_emoji",
        json!({"place": place, "name": "frog", "picture": emoji}),
    )
    .await;
    let label = w
        .make(
            owner,
            "add_label",
            json!({"place": general, "name": "news"}),
        )
        .await;
    let picture = w.make(member, "add_media", json!({"file": "ac"})).await;
    let first = w
        .make(
            member,
            "say",
            json!({"place": general, "text": "first", "with": [picture]}),
        )
        .await;
    let reply = w
        .make(
            owner,
            "say",
            json!({"place": general, "text": "second", "reply_to": first}),
        )
        .await;
    w.act(
        member,
        "label_it",
        json!({"thing": first, "labels": [label]}),
    )
    .await;
    w.act(owner, "pin", json!({"place": general, "thing": first}))
        .await;
    w.say(owner, staff, "between us").await;
    w.act(
        owner,
        "add_part",
        json!({"place": place, "module": "list", "options": {"of": w.one(format!("select to_jsonb(key) from thing where id = {general}")).await}}),
    )
    .await;
    Town {
        w,
        owner,
        member,
        place,
        general,
        staff,
        role,
        icon,
        emoji,
        first,
        reply,
        label,
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn a_whole_community_with_its_history(db: PgPool) {
    let t = town(db).await;
    let w = &t.w;
    let copy = w
        .make(
            t.owner,
            "copy",
            json!({"thing": t.place, "name": "village", "pick": []}),
        )
        .await;
    finish(w).await;
    assert_eq!(w.one("select to_jsonb(at) from copying").await, "done");
    let [general, staff, role, frog] = [
        named(w, copy, "general").await,
        named(w, copy, "staff only").await,
        named(w, copy, "staff").await,
        w.one(format!(
            "select to_jsonb(thing) from emoji where place = {copy}"
        ))
        .await
        .as_i64()
        .unwrap(),
    ];
    assert!(role != t.role && frog != t.emoji && general != t.general && staff != t.staff);

    // The words say who wrote them, and are the copier's to run.
    let rows = said(w, t.owner, general).await;
    let words: Vec<_> = rows
        .iter()
        .map(|r| (r["body"].as_str().unwrap(), r["author"].as_i64().unwrap()))
        .collect();
    assert_eq!(words, [("second", t.owner), ("first", t.member)]);
    let first = rows[1]["thing"].as_i64().unwrap();
    assert_eq!(
        w.one(format!("select jsonb_build_array(t.author, c.actor, c.made_at = o.made_at) from thing t join copied c on c.thing = t.id, thing o where t.id = {first} and o.id = {}", t.first)).await,
        json!([t.owner, t.owner, true])
    );
    assert!(!w.may(t.member, "write", first).await);
    // What points inside points at the copies.
    assert_eq!(
        w.one(format!("select jsonb_build_array((select target from refers where thing = {} and how = 'reply'), (select thing from pinned where place = {general}), (select n.name from labeled l join named n on n.thing = l.label where l.thing = {first} and l.label <> {}))", rows[0]["thing"], t.label)).await,
        json!([first, first, "news"])
    );
    assert_eq!(w.one(format!("select to_jsonb(count(*)) from placed p join media m on m.thing = p.thing where p.place = {first}")).await, 1);
    assert_ne!(
        w.one(format!(
            "select to_jsonb(picture) from pictured where thing = {copy}"
        ))
        .await,
        t.icon
    );
    let of = w
        .one(format!(
            "select options -> 'of' from part where place = {copy}"
        ))
        .await;
    assert_eq!(thing(w, &of).await, general);

    // Rules about roles are about the copies of those. Those that name somebody stay behind, but for the copier's.
    assert_eq!(
        w.one(format!(
            "select jsonb_agg(who) from may where thing = {staff} and stand = 'member'"
        ))
        .await,
        json!([role])
    );
    assert_eq!(
        w.one(format!("select jsonb_agg(distinct who) from may where stand = 'self' and thing in ({copy}, {general}, {staff})")).await,
        json!([t.owner])
    );
    assert_eq!(
        w.one(format!(
            "select jsonb_agg(person) from member where of in ({copy}, {role})"
        ))
        .await,
        json!([t.owner])
    );
    assert!(w.may(t.owner, "manage", copy).await && w.may(t.owner, "add", staff).await);
    w.act(t.member, "join_in", json!({"place": copy})).await;
    assert!(w.may(t.member, "add", general).await && !w.may(t.member, "see", staff).await);
    assert!(!w.may(t.member, "manage", copy).await);

    // Words changed afterward aren't the author's.
    w.act(
        t.owner,
        "change",
        json!({"thing": first, "text": "never said"}),
    )
    .await;
    let rows = said(w, t.owner, general).await;
    assert_eq!(
        (&rows[1]["body"], &rows[1]["author"]),
        (&json!("never said"), &json!(t.owner))
    );
    assert_eq!(lacks(w).await, json!([]));
}

#[sqlx::test(migrations = "./migrations")]
async fn an_empty_preset_and_other_picks(db: PgPool) {
    let t = town(db).await;
    let w = &t.w;
    let preset =
        json!([{"yes": false}, {"kinds": ["community", "channel", "role", "label", "emoji"]}]);
    let copy = w
        .make(t.owner, "copy", json!({"thing": t.place, "pick": preset}))
        .await;
    finish(w).await;
    let general = named(w, copy, "general").await;
    assert_eq!(w.one(format!("select to_jsonb(count(*)) from placed p join said s on s.thing = p.thing where place = {general}")).await, 0);
    assert!(named(w, general, "news").await > 0 && named(w, copy, "staff").await > 0);

    // This channel and not that one; what was said since then; without who may what.
    let key = |id: i64| w.one(format!("select to_jsonb(key) from thing where id = {id}"));
    let since = w
        .one(format!(
            "select to_jsonb(made_at) from thing where id = {}",
            t.reply
        ))
        .await;
    let pick = json!([{"yes": false, "things": [key(t.staff).await]}, {"yes": false, "kinds": ["said"], "until": since}, {"yes": false, "facts": ["may"]},
        {"facts": ["may"], "fits": {"act": "see"}}]);
    let copy = w
        .make(t.owner, "copy", json!({"thing": t.place, "pick": pick}))
        .await;
    finish(w).await;
    let general = named(w, copy, "general").await;
    assert_eq!(named(w, copy, "staff only").await, 0);
    assert_eq!(
        w.one(format!("select jsonb_agg(s.body) from placed p join said s on s.thing = p.thing where place = {general}")).await,
        json!(["second"])
    );
    assert_eq!(
        w.one(format!(
            "select jsonb_agg(act order by act) from may where thing = {copy} and stand = 'anyone'"
        ))
        .await,
        json!(["see"])
    );
    // The pin and the reply had something that didn't come.
    assert_eq!(
        lacks(w).await,
        json!([["pinned", t.first, false], ["refers", null, false]])
    );

    for (bad, code) in [
        (json!({}), "AN400"),
        (json!([{"kind": "said"}]), "AN400"),
        (json!([{"kinds": ["nothing"]}]), "AN404"),
        (json!([{"facts": ["holds"]}]), "AN404"),
        (json!([{"since": "soon"}]), "AN400"),
    ] {
        assert_eq!(
            w.try_act(t.owner, "copy", json!({"thing": t.place, "pick": bad}))
                .await,
            Err(code.into())
        );
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn what_is_missing_is_told_before(db: PgPool) {
    let t = town(db).await;
    let w = &t.w;
    let key = "01a2ac03-6570-70ec-86f8-07a544141d34";
    let things = w.one("select to_jsonb(count(*)) from thing").await;
    let no_roles = json!([{"yes": false, "kinds": ["role"]}]);
    let asked = w
        .act(
            t.owner,
            "copy",
            json!({"thing": t.place, "key": key, "pick": no_roles, "ask": true}),
        )
        .await;
    finish(w).await;
    assert_eq!(asked, Value::Null);
    assert_eq!(w.one("select to_jsonb(at) from copying").await, "asked");
    assert_eq!(w.one("select to_jsonb(count(*)) from thing").await, things);
    assert_eq!(lacks(w).await, json!([["may", t.role, false]]));

    // Done all the same, the rule for the role is gone, and lets nobody in who wasn't.
    let copy = w
        .make(
            t.owner,
            "copy",
            json!({"thing": t.place, "key": key, "pick": no_roles}),
        )
        .await;
    finish(w).await;
    let staff = named(w, copy, "staff only").await;
    w.act(t.member, "join_in", json!({"place": copy})).await;
    assert!(!w.may(t.member, "see", staff).await && w.may(t.owner, "add", staff).await);
    assert_eq!(
        w.one(format!(
            "select to_jsonb(count(*)) from may where who = {} and thing in ({copy}, {staff})",
            t.role
        ))
        .await,
        0
    );
    // The same again makes no second one.
    assert_eq!(
        w.try_act(t.owner, "copy", json!({"thing": t.place, "key": key}))
            .await,
        Err("AN409".into())
    );

    // Leaving out who may what opens a channel that was closed, which is said. Something in what isn't coming doesn't either.
    let said = w.one(format!("select to_jsonb(t.key) from thing t join placed p on p.thing = t.id join said s on s.thing = t.id where p.place = {}", t.staff)).await;
    let staff_key = w
        .one(format!(
            "select to_jsonb(key) from thing where id = {}",
            t.staff
        ))
        .await;
    let pick = json!([{"yes": false, "facts": ["may"]}, {"yes": false, "kinds": ["role"]}]);
    w.act(
        t.owner,
        "copy",
        json!({"thing": t.place, "pick": pick, "ask": true}),
    )
    .await;
    finish(w).await;
    assert_eq!(lacks(w).await, json!([["may", null, true]]));
    let pick = json!([{"yes": false, "things": [staff_key]}, {"things": [said]}]);
    w.act(
        t.owner,
        "copy",
        json!({"thing": t.place, "pick": pick, "ask": true}),
    )
    .await;
    finish(w).await;
    assert_eq!(lacks(w).await, json!([["placed", t.staff, false]]));
}

#[sqlx::test(migrations = "./migrations")]
async fn only_what_the_copier_may_see(db: PgPool) {
    let t = town(db).await;
    let w = &t.w;
    let copy = w
        .make(t.member, "copy", json!({"thing": t.place, "pick": []}))
        .await;
    finish(w).await;
    assert_eq!(named(w, copy, "staff only").await, 0);
    let general = named(w, copy, "general").await;
    let rows = said(w, t.member, general).await;
    assert_eq!(
        rows.iter().map(|r| r["author"].clone()).collect::<Vec<_>>(),
        [json!(t.owner), json!(t.member)]
    );
    assert!(w.may(t.member, "manage", copy).await && !w.may(t.owner, "manage", copy).await);
    // They can't speak as the owner, nor can the owner's words be found as the copier's.
    w.act(t.member, "remove", json!({"thing": rows[0]["thing"]}))
        .await;

    // A channel copied beside itself still lets in those of the role, which belongs to the place.
    let staff = w
        .make(
            t.owner,
            "copy",
            json!({"thing": t.staff, "place": t.place, "name": "staff two", "pick": []}),
        )
        .await;
    finish(w).await;
    assert_eq!(
        w.one(format!(
            "select jsonb_agg(who) from may where thing = {staff} and stand = 'member'"
        ))
        .await,
        json!([t.role])
    );
    assert!(!w.may(t.member, "see", staff).await);
    // Somewhere else, the role is nothing.
    let (other, _) = w.community(t.owner, true).await;
    let staff = w
        .make(
            t.owner,
            "copy",
            json!({"thing": t.staff, "place": other, "pick": []}),
        )
        .await;
    finish(w).await;
    assert_eq!(
        w.one(format!(
            "select to_jsonb(count(*)) from may where thing = {staff} and stand = 'member'"
        ))
        .await,
        0
    );
    assert!(!w.may(t.member, "see", staff).await && w.may(t.owner, "add", staff).await);
    // A copy of a copy still says who wrote it.
    let again = w
        .make(
            t.member,
            "copy",
            json!({"thing": general, "place": t.member, "pick": []}),
        )
        .await;
    finish(w).await;
    let rows = said(w, t.member, again).await;
    assert_eq!(rows[0]["author"], t.member);
}

#[sqlx::test(migrations = "./migrations")]
async fn a_large_one_goes_in_portions(db: PgPool) {
    let t = town(db).await;
    let w = &t.w;
    w.run(format!(
        "with t as (insert into thing (author) select {} from generate_series(1, 3000) returning id),
           s as (insert into said (thing, body) select id, 'word ' || id from t)
         insert into placed (thing, place, actor) select id, {}, {} from t order by id",
        t.member, t.general, t.member
    ))
    .await;
    let key = "01a2ac03-6570-70ec-86f8-07a544141d35";
    let copy = w
        .make(
            t.owner,
            "copy",
            json!({"thing": t.place, "key": key, "pick": []}),
        )
        .await;
    assert_ne!(w.one("select to_jsonb(at) from copying").await, "done");
    // Until it's finished, nobody finds it, and the same asked for again is the same.
    assert_eq!(
        w.one(format!(
            "select to_jsonb(count(*)) from member where of = {copy}"
        ))
        .await,
        0
    );
    assert!(!w.may(t.member, "see", copy).await);
    assert_eq!(
        w.try_act(t.owner, "copy", json!({"thing": t.place, "key": key}))
            .await,
        Err("AN409".into())
    );
    // What is gone meanwhile isn't copied, and leaves nothing half made.
    w.run("select run_later(1)").await;
    w.run(format!(
        "delete from thing where id = (select max(p.thing) from placed p where p.place = {})",
        t.general
    ))
    .await;
    w.act(t.owner, "remove", json!({"thing": t.reply})).await;
    finish(w).await;
    assert_eq!(
        w.one("select jsonb_agg(at) from copying").await,
        json!(["done"])
    );
    let general = named(w, copy, "general").await;
    let bodies = |place: i64| {
        w.one(format!("select jsonb_agg(s.body order by p.pos) from placed p join said s on s.thing = p.thing where p.place = {place}"))
    };
    assert_eq!(bodies(general).await, bodies(t.general).await);
    assert_eq!(w.one("select to_jsonb(count(*)) from copying_of").await, 0);
    assert_eq!(w.one(format!("select to_jsonb(count(*)) from thing t where t.id > {copy} and not exists (select 1 from placed where thing = t.id) and not exists (select 1 from media where thing = t.id)")).await, 0);
    let newest = |place: i64| {
        w.one(format!("select to_jsonb(s.body) from placed p join said s on s.thing = p.thing where p.place = {place} order by p.thing desc limit 1"))
    };
    assert_eq!(newest(general).await, newest(t.general).await);

    // One that's given up leaves nothing.
    let things = w.one("select to_jsonb(count(*)) from thing").await;
    let key = "01a2ac03-6570-70ec-86f8-07a544141d36";
    w.make(
        t.owner,
        "copy",
        json!({"thing": t.place, "key": key, "pick": []}),
    )
    .await;
    for _ in 0..4 {
        w.run("select run_later(1)").await;
    }
    w.act(t.owner, "stop_copying", json!({"key": key})).await;
    finish(w).await;
    assert_eq!(w.one("select to_jsonb(count(*)) from thing").await, things);
    assert_eq!(w.one("select to_jsonb(count(*)) from copying").await, 1);
    // A day later nothing says it was made.
    w.run("update copying set since = since - interval '2 days'")
        .await;
    w.run("update later set at = now() where heard ? 'copying'")
        .await;
    finish(w).await;
    assert_eq!(w.one("select to_jsonb(count(*)) from copying").await, 0);
}
/// What was said in a place, newest first.
async fn said(w: &World, me: i64, place: i64) -> Vec<Value> {
    let mut rows = w.ask(PLACE, vec![Id(me), Id(place), NoId, Count(9)]).await;
    rows.retain(|r| r["body"].is_string());
    rows
}

#[sqlx::test(migrations = "./migrations")]
async fn whoever_wrote_it_decides_as_well(db: PgPool) {
    let w = World::new(db);
    let [ada, bo, cy] = [
        w.person("ada").await,
        w.person("bo").await,
        w.person("cy").await,
    ];
    let post = w.say(ada, ada, "ada's words").await;
    let copy = w
        .make(bo, "copy", json!({"thing": post, "place": bo}))
        .await;
    w.finish_copying().await;
    let all = async |me: i64| {
        let one = w.may(me, "see", copy).await;
        assert_eq!(
            w.one(format!(
                "select to_jsonb(exists (select 1 from allowed({me}, 'see', array[{copy}]) x))"
            ))
            .await,
            json!(one)
        );
        assert_eq!(said(&w, me, bo).await.len(), one as usize);
        one
    };
    assert!(all(cy).await && all(bo).await);
    w.act(ada, "block", json!({"who": cy})).await;
    assert!(!all(cy).await && all(bo).await);
    // Milder, she lets them see it where both are, which isn't bo's page.
    w.act(ada, "block", json!({"who": cy, "shared": false}))
        .await;
    assert!(!all(cy).await);
    let (place, room) = w.community(bo, true).await;
    for p in [ada, cy] {
        w.act(p, "join_in", json!({"place": place})).await;
    }
    w.act(bo, "put", json!({"thing": copy, "place": room}))
        .await;
    assert!(w.may(cy, "see", copy).await);
    assert_eq!(
        w.one(format!(
            "select to_jsonb(count(*)) from allowed({cy}, 'see', array[{copy}])"
        ))
        .await,
        1
    );
    // Whoever copied it doesn't see it either then, and can still take it away.
    w.act(ada, "block", json!({"who": bo})).await;
    assert!(!w.may(bo, "see", copy).await && w.may(bo, "manage", copy).await);
    w.act(ada, "block", json!({"who": cy})).await;
    assert!(!w.may(cy, "react", copy).await);
    // Other words are bo's.
    w.act(bo, "change", json!({"thing": copy, "text": "bo's words"}))
        .await;
    assert!(w.may(cy, "see", copy).await && w.may(bo, "see", copy).await);
}
