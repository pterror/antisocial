//! Things that exist: held by one, passed on whole, or not at all.

mod common;
use common::*;
use sqlx::PgPool;
use world_db::queries::*;

async fn have(w: &World, who: i64, unit: i64) -> f64 {
    w.ask(HAVE, vec![Id(who)])
        .await
        .iter()
        .find(|h| h["thing"] == unit)
        .map_or(0.0, |h| h["n"].as_f64().unwrap())
}

#[sqlx::test(migrations = "./migrations")]
async fn buying_is_both_or_neither(db: PgPool) {
    let w = World::new(db);
    let [bank, shop, tomek, dae] = [
        w.person("bank").await,
        w.person("shop").await,
        w.person("tomek").await,
        w.person("dae").await,
    ];
    let coin = w.make(bank, "mint", json!({"name": "coin"})).await;
    for p in [tomek, dae] {
        w.act(bank, "issue_it", json!({"unit": coin, "to": p, "n": 10}))
            .await;
    }
    assert_eq!(
        w.try_act(
            tomek,
            "issue_it",
            json!({"unit": coin, "to": tomek, "n": 10})
        )
        .await,
        Err("AN404".into())
    );
    let lamp = w
        .make(shop, "say", json!({"place": shop, "name": "a lamp"}))
        .await;
    w.act(shop, "make_exist", json!({"thing": lamp})).await;
    let offer = w
        .make(
            shop,
            "sell",
            json!({"place": shop, "gives": lamp, "wants": coin, "wants_n": 8, "text": "one lamp"}),
        )
        .await;
    // Two buyers at once: one has the lamp, and the other still has their money.
    let (a, b) = tokio::join!(
        w.try_act(tomek, "buy", json!({"offer": offer})),
        w.try_act(dae, "buy", json!({"offer": offer}))
    );
    let (winner, loser) = if a.is_ok() {
        (tomek, dae)
    } else {
        (dae, tomek)
    };
    assert!(a.is_ok() != b.is_ok(), "{a:?} {b:?}");
    assert_eq!(
        (have(&w, winner, lamp).await, have(&w, winner, coin).await),
        (1.0, 2.0)
    );
    assert_eq!(
        (have(&w, loser, lamp).await, have(&w, loser, coin).await),
        (0.0, 10.0)
    );
    assert_eq!(have(&w, shop, coin).await, 8.0);
    assert_eq!(
        w.try_act(shop, "give_it", json!({"unit": lamp, "to": dae}))
            .await,
        Err("AN409".into()),
        "not theirs any more"
    );

    // An amount of something, and not enough money for it: neither moves.
    let jumper = w.make(shop, "mint", json!({"name": "jumper, M"})).await;
    w.act(
        shop,
        "issue_it",
        json!({"unit": jumper, "to": shop, "n": 3}),
    )
    .await;
    let rail = w
        .make(
            shop,
            "sell",
            json!({"place": shop, "gives": jumper, "wants": coin, "wants_n": 5}),
        )
        .await;
    assert_eq!(
        w.try_act(winner, "buy", json!({"offer": rail})).await,
        Err("AN409".into())
    );
    assert_eq!(
        w.try_act(loser, "buy", json!({"offer": rail, "times": 4}))
            .await,
        Err("AN409".into())
    );
    assert_eq!(
        (have(&w, shop, jumper).await, have(&w, loser, coin).await),
        (3.0, 10.0)
    );
    w.act(loser, "buy", json!({"offer": rail, "times": 2}))
        .await;
    assert_eq!(
        (
            have(&w, shop, jumper).await,
            have(&w, loser, jumper).await,
            have(&w, loser, coin).await
        ),
        (1.0, 2.0, 0.0)
    );
    // Nothing came from nowhere, and what everyone has is what was passed.
    assert_eq!(
        w.one("select count(*) from (select unit from amount group by 1 having sum(n) <> 0) x")
            .await,
        0
    );
    let off = "select count(*) from amount a where n <> (select coalesce(sum(case when p.\"to\" = a.holder then p.n else -p.n end), 0)
        from passed p where p.unit = a.unit and a.holder in (p.\"to\", p.\"from\"))";
    assert_eq!(w.one(off).await, 0);
}

#[sqlx::test(migrations = "./migrations")]
async fn having_something_can_open_a_door(db: PgPool) {
    let w = World::new(db);
    let [priya, tomek] = [w.person("priya").await, w.person("tomek").await];
    let (house, _) = w.community(priya, false).await;
    let key = w
        .make(priya, "say", json!({"place": priya, "name": "a brass key"}))
        .await;
    w.act(priya, "make_exist", json!({"thing": key})).await;
    w.act(
        priya,
        "allow",
        json!({"thing": house, "act": "enter", "stand": "holder", "who": key}),
    )
    .await;
    assert!(!w.may(tomek, "add", house).await);
    w.act(priya, "give_it", json!({"unit": key, "to": tomek}))
        .await;
    assert!(w.may(tomek, "add", house).await);
    w.act(tomek, "give_it", json!({"unit": key, "to": priya}))
        .await;
    assert!(!w.may(tomek, "add", house).await);
}

#[sqlx::test(migrations = "./migrations")]
async fn many_buyers_never_oversell(db: PgPool) {
    let w = World::new(db);
    let shop = w.person("shop").await;
    let coin = w.make(shop, "mint", json!({"name": "coin"})).await;
    let seat = w.make(shop, "mint", json!({"name": "a seat"})).await;
    w.act(shop, "issue_it", json!({"unit": seat, "to": shop, "n": 5}))
        .await;
    let offer = w
        .make(
            shop,
            "sell",
            json!({"place": shop, "gives": seat, "wants": coin, "wants_n": 1}),
        )
        .await;
    let mut buyers = vec![];
    for n in 0..12 {
        let p = w.person(&format!("p{n}")).await;
        w.act(shop, "issue_it", json!({"unit": coin, "to": p, "n": 1}))
            .await;
        buyers.push(p);
    }
    let w = std::sync::Arc::new(w);
    let tries: Vec<_> = buyers
        .into_iter()
        .map(|p| {
            let w = w.clone();
            tokio::spawn(async move { w.try_act(p, "buy", json!({"offer": offer})).await.is_ok() })
        })
        .collect();
    let mut sold = 0;
    for t in tries {
        sold += i32::from(t.await.unwrap());
    }
    assert_eq!(sold, 5);
    assert_eq!(
        (have(&w, shop, seat).await, have(&w, shop, coin).await),
        (0.0, 5.0)
    );
}
