use crate::kit::*;

#[tokio::test(flavor = "multi_thread")]
async fn a_program_signs_in_for_a_token_and_gets_no_cookie() {
    let t = Test::new("acc_bearer").await;
    let s = serve(config(&t)).await;
    let mut b = Browser::new(&s);
    b.origin = None;
    let up = DeviceKey::new().enter(&b, json!({"signup": {"name": "bot"}, "bearer": true})).await.1;
    assert!(b.cookies.lock().unwrap().is_empty());
    assert_eq!(Browser::program(&s, &up["token"]).me().await["beings"], json!([up["being"]]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_acts_only_as_whom_it_was_made_for_and_is_never_wider_than_what_made_it() {
    let t = Test::new("acc_tokens").await;
    let s = serve(config(&t)).await;
    let (o, _) = owner(&s).await;
    let one = o.being().await;
    // The same account, as somebody else.
    let two = Uuid::now_v7();
    let http = reqwest::Client::new();
    let people = async |token: &str| {
        http.post(format!("http://{}/people", s.addr)).bearer_auth(token).json(&json!({"name": "two", "key": two})).send().await.unwrap().status().as_u16()
    };
    assert_eq!(people(&o.session()).await, 200);

    let plain = o.ok("tokens/make", json!({"label": "reader"})).await["token"].clone();
    let p = Browser::program(&s, &plain);
    assert_eq!(p.post("node/settings", json!({})).await.0, 403);
    assert_eq!(p.me().await["owner"], false);
    let admin = o.ok("tokens/make", json!({"admin": true})).await["token"].clone();
    Browser::program(&s, &admin).ok("node/settings", json!({})).await;

    let (_, stranger) = sign_up(&s, "stranger", json!({})).await;
    let b = Browser::new(&s);
    stranger.enter(&b, json!({})).await;
    let no = (400, said("A token can act only as beings you can act as here."));
    assert_eq!(o.post("tokens/make", json!({"beings": [b.being().await]})).await, no);

    let limited = o.ok("tokens/make", json!({"beings": [one]})).await["token"].clone();
    let l = Browser::program(&s, &limited);
    let live = async |token: &Value, person: Uuid| Who { key: person, token: token.as_str().unwrap().into(), name: "p".into() }.try_connect(&s).await.is_ok();
    assert!(live(&plain, one).await && live(&plain, two).await && live(&limited, one).await);
    assert!(!live(&limited, two).await && !live(&plain, b.being().await).await);
    assert_eq!(l.me().await["beings"], json!([one]));
    let me: Value = http.get(format!("http://{}/me", s.addr)).bearer_auth(limited.as_str().unwrap()).send().await.unwrap().json().await.unwrap();
    assert_eq!(me["people"].as_array().unwrap().len(), 1);

    // Nothing that is about the account itself.
    assert_eq!(people(limited.as_str().unwrap()).await, 403);
    for (path, body) in [
        ("tokens", json!({})),
        ("sign-out-everywhere", json!({})),
        ("recovery/codes", json!({})),
        ("unlink", json!({"method": Uuid::now_v7()})),
        ("tokens/revoke", json!({"id": Uuid::now_v7()})),
    ] {
        assert_eq!(l.post(path, body).await.0, 403, "{path}");
    }
    assert_eq!(l.post("tokens/make", json!({"admin": true})).await, (400, said("This token can't make one with rights over the node.")));
    assert_eq!(l.post("tokens/make", json!({"beings": [two]})).await, no);
    let again = l.ok("tokens/make", json!({"lasts": 365 * DAY * 1000})).await;
    assert!(live(&again["token"], one).await && !live(&again["token"], two).await);

    let all = o.ok("tokens", json!({})).await["tokens"].clone();
    let labels: Vec<_> = all.as_array().unwrap().iter().map(|t| (t["label"].as_str().unwrap(), t["admin"] == true, t["beings"].clone())).collect();
    assert_eq!(
        labels,
        [("reader", false, Value::Null), ("a program", true, Value::Null), ("a program", false, json!([one])), ("a program", false, json!([one]))]
    );
    assert_eq!(all[3]["id"], again["id"]);
    assert_eq!(all[3]["expires"], all[2]["expires"], "no longer than the one that made it");
    assert!([&plain, &limited, &again["token"]].iter().all(|t| !all.to_string().contains(t.as_str().unwrap())));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_lasts_as_long_as_it_says_unless_it_is_ended() {
    let t = Test::new("acc_token_ends").await;
    let s = serve(config(&t)).await;
    let (b, k) = sign_up(&s, "x", json!({})).await;
    let make = async |body: Value| {
        let b = Browser::new(&s);
        k.enter(&b, json!({})).await;
        let made = b.ok("tokens/make", body).await;
        (Browser::program(&s, &made["token"]), made["id"].clone())
    };
    let (short, _) = make(json!({"lasts": DAY * 1000})).await;
    let (long, _) = make(json!({"lasts": 60 * DAY * 1000})).await;
    pass(&t, DAY).await;
    assert!(!short.signed_in().await && long.signed_in().await);
    pass(&t, 31 * DAY).await;
    assert!(long.signed_in().await && !b.signed_in().await, "longer than the session that made it");
    for lasts in [0, 366 * DAY * 1000] {
        assert_eq!(long.post("tokens/make", json!({"lasts": lasts})).await, (400, said("A token lasts more than no time and at most a year.")));
    }

    let (one, id) = make(json!({})).await;
    let (_, other) = sign_up(&s, "other", json!({})).await;
    let o = Browser::new(&s);
    other.enter(&o, json!({})).await;
    assert_eq!(o.post("tokens/revoke", json!({"id": id})).await, (404, said("There's no such token.")));
    let mut live = Who { key: one.being().await, token: one.bearer.clone().unwrap(), name: "x".into() }.connect(&s).await;
    long.ok("tokens/revoke", json!({"id": id})).await;
    assert!(live.closed().await && !one.signed_in().await);
    long.ok("sign-out-everywhere", json!({})).await;
    assert!(!long.signed_in().await);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_needs_no_origin_but_may_have_no_other() {
    let t = Test::new("acc_token_origin").await;
    let s = serve(config(&t)).await;
    let (b, _) = sign_up(&s, "x", json!({})).await;
    let mut p = Browser::program(&s, &b.ok("tokens/make", json!({})).await["token"]);
    p.ok("tokens", json!({})).await;
    p.origin = Some("http://elsewhere.test".into());
    assert_eq!(p.post("tokens", json!({})).await.0, 403);
}
