use crate::kit::*;
use world_server::accounts::lifetimes;

#[tokio::test(flavor = "multi_thread")]
async fn a_session_ends_after_its_time_when_signed_out_and_everywhere_at_once() {
    let t = Test::new("acc_sessions").await;
    let s = serve(config(&t)).await;
    let (a, k) = sign_up(&s, "gloria", json!({})).await;
    let (b, c) = (Browser::new(&s), Browser::new(&s));
    k.enter(&b, json!({})).await;
    k.enter(&c, json!({})).await;
    b.ok("sign-out", json!({})).await;
    assert!(!b.signed_in().await && a.signed_in().await && b.cookies.lock().unwrap().is_empty());

    // Whoever is connected is let go, also elsewhere.
    let mut live = c.live(&s).await;
    a.ok("sign-out-everywhere", json!({})).await;
    assert!(live.closed().await);
    assert!(!c.signed_in().await, "though it has its cookie still");

    let kept = Browser::new(&s);
    k.enter(&kept, json!({})).await;
    for _ in 0..29 {
        pass(&t, DAY).await;
        assert!(kept.signed_in().await);
    }
    pass(&t, DAY - 10 * MINUTE).await;
    assert!(kept.signed_in().await);
    pass(&t, 10 * MINUTE).await;
    assert!(!kept.signed_in().await, "30 days, however often it's used");

    let forged = Browser::new(&s);
    forged.cookies.lock().unwrap().insert("session".into(), ("not-one".into(), "/".into()));
    assert!(!forged.signed_in().await);
}

#[test]
fn lifetimes_are_those_their_sources_give() {
    use lifetimes::*;
    assert_eq!(SESSION_DAYS, 30);
    assert_eq!(Config::new("postgres://").session_days, 30);
    assert_eq!(Config::new("postgres://").request_days, 90);
    let seconds = [FRESH, EMAIL_LINK, CHALLENGE, PROVIDER_FLOW, APP_CODE, APP_TOKEN, SIGNING_KEY, INVITE, TOKEN, TOKEN_MOST].map(|d| d.as_secs() as i64);
    assert_eq!(seconds, [10 * MINUTE, 10 * MINUTE, 5 * MINUTE, 10 * MINUTE, MINUTE, 10 * MINUTE, 30 * DAY, 7 * DAY, 90 * DAY, 365 * DAY]);
}

#[tokio::test(flavor = "multi_thread")]
async fn ways_in_are_added_and_removed_soon_after_signing_in_and_one_is_always_left() {
    let t = Test::new("acc_unlink").await;
    let s = serve(config(&t)).await;
    let (a, phone) = sign_up(&s, "tomek", json!({})).await;
    let laptop = DeviceKey::new();
    assert_eq!(laptop.enter(&a, json!({"link": true})).await.1, json!({"ok": true}));
    let methods = a.me().await["methods"].clone();
    let id = methods[1]["id"].clone();
    let on_laptop = Browser::new(&s);
    laptop.enter(&on_laptop, json!({})).await;

    let (other, _) = sign_up(&s, "other", json!({})).await;
    assert_eq!(laptop.enter(&other, json!({"link": true})).await, (400, said("that is already linked to an account")));
    assert_eq!(other.post("unlink", json!({"method": id})).await.0, 404, "not theirs");
    assert_eq!(DeviceKey::new().enter(&Browser::new(&s), json!({"link": true})).await, (401, said("not signed in")));

    pass(&t, 10 * MINUTE).await;
    let late = (403, said("sign in again to change how you sign in"));
    assert_eq!(a.post("unlink", json!({"method": id})).await, late);
    assert_eq!(DeviceKey::new().enter(&a, json!({"link": true})).await, late);
    assert_eq!(a.post("recovery/codes", json!({})).await, late);
    assert_eq!(a.post("magic/request", json!({"address": "a@example.test", "link": true})).await, late);
    phone.enter(&a, json!({})).await;
    a.ok("unlink", json!({"method": id})).await;
    assert!(!on_laptop.signed_in().await && a.signed_in().await);
    assert_eq!(laptop.enter(&Browser::new(&s), json!({})).await.0, 400);
    assert_eq!(a.post("unlink", json!({"method": methods[0]["id"]})).await, (400, said("an account keeps at least one way to sign in")));

    // Nor can both go by taking each away at the same time.
    for _ in 0..5 {
        DeviceKey::new().enter(&a, json!({"link": true})).await;
        let m = a.me().await["methods"].clone();
        let (one, two) = (json!({"method": m[0]["id"]}), json!({"method": m[1]["id"]}));
        // With another key, so that the session stays whichever goes.
        let r = tokio::join!(a.post("unlink", one), a.post("unlink", two));
        assert_eq!((r.0.0 == 200) as u8 + (r.1.0 == 200) as u8, 1, "{r:?}");
        if !a.signed_in().await {
            break;
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn another_site_can_do_nothing_as_whoever_is_signed_in() {
    let t = Test::new("acc_cross_site").await;
    let s = serve(config(&t)).await;
    let (mut a, _) = sign_up(&s, "x", json!({})).await;
    let refused = (403, json!({"error": "cross-site request refused"}));
    a.origin = None;
    assert_eq!(a.post("sign-out-everywhere", json!({})).await, refused, "the browser would say where it's from");
    a.origin = Some("http://elsewhere.test".into());
    assert_eq!(a.post("sign-out-everywhere", json!({})).await, refused);
    a.origin = Some(ORIGIN.into());
    let form = a.send("POST", "/account/api/sign-out-everywhere", &[("content-type", "text/plain")], "{}".into()).await;
    assert_eq!((form.status, form.json()), refused);
    assert_eq!(a.send("GET", "/account/api/sign-out-everywhere", &[], String::new()).await.status, 405);
    assert!(a.signed_in().await);
    assert_eq!(a.post("nothing", json!({})).await, (404, json!({"error": "not found"})));
    let bad = a.send("POST", "/account/api/unlink", &[("content-type", "application/json")], "{".into()).await;
    assert_eq!((bad.status, bad.json()), (400, said("bad JSON")));
    assert_eq!(a.post("unlink", json!({})).await.0, 400);
}

#[tokio::test(flavor = "multi_thread")]
async fn one_client_asks_only_so_often_and_holds_up_nobody_else() {
    let t = Test::new("acc_limits").await;
    let (_runs, nats) = nats().await;
    let c = Config { nats: Some(nats), ..config(&t) };
    let (s, two) = (serve(c.clone()).await, serve(c).await);
    let b = Browser::new(&s);
    // Another is allowed every 2 seconds, which can have passed meanwhile.
    let refused = async |b: &Browser, at_once: u64| {
        let began = std::time::Instant::now();
        for n in 0.. {
            let r = b.send("POST", "/account/api/device-key/challenge", &[("content-type", "application/json")], "{}".into()).await;
            if r.status == 429 {
                assert!(n >= at_once, "refused after {n}");
                return r;
            }
            assert_eq!(r.status, 200);
            assert!(n <= at_once + began.elapsed().as_secs() / 2, "still allowed after {n}");
        }
        unreachable!()
    };
    let r = refused(&b, 30).await;
    assert_eq!(r.json(), json!({"error": "too many requests"}));
    assert!(["1", "2"].contains(&r.headers["retry-after"].to_str().unwrap()));
    assert_eq!(b.get("/account/api/me").await.status, 200);
    assert_eq!(Browser::new(&s).post("device-key/challenge", json!({})).await.0, 200);
    // Going to another server of the same world doesn't help.
    let was = b;
    let elsewhere = Browser::at(&was, &two);
    // With what has come back since.
    refused(&elsewhere, 0).await;
    pass(&t, 2).await;
    refused(&was, 1).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn everything_is_there_after_starting_again_and_what_is_over_is_cleared_away() {
    let t = Test::new("acc_restart").await;
    let c = Config { signups: None, ..config(&t) };
    let s = serve(c.clone()).await;
    let (o, _) = owner(&s).await;
    let invite = o.ok("invite", json!({"as": o.being().await})).await["token"].clone();
    o.ok("node/change", json!({"change": {"set": "invites", "value": "owner"}})).await;
    let codes = o.ok("recovery/codes", json!({})).await["codes"].clone();
    let keys = o.get("/oauth/jwks").await.json();
    s.stop().await;

    // Also without the pepper being given again, if it never was.
    let s = serve(c).await;
    let again = Browser::at(&o, &s);
    let me = again.me().await;
    assert_eq!((&me["signedIn"], &me["owner"], &me["methods"][1]["left"]), (&json!(true), &json!(true), &json!(10)));
    assert_eq!(again.ok("node/settings", json!({})).await["settings"]["invites"], json!({"value": "owner", "env": null}));
    Browser::new(&s).ok("recovery", json!({"code": codes[3]})).await;
    assert_eq!(again.get("/oauth/jwks").await.json(), keys);
    sign_up(&s, "guest", json!({"invite": invite})).await;

    challenge(&again).await;
    again.post("passkey/options", json!({})).await;
    pass(&t, 31 * DAY).await;
    world_server::signin::sweep(&s.world).await.unwrap();
    for table in ["session", "tried", "device_key_asked", "passkey_asked"] {
        assert_eq!(t.one::<i64>(format!("select count(*) from server.{table}")).await, 0, "{table}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_pepper_is_made_once_if_none_is_given() {
    let t = Test::new("acc_pepper").await;
    let c = Config { accounts_pepper: None, ..config(&t) };
    let s = serve(c.clone()).await;
    let (b, _) = sign_up(&s, "x", json!({})).await;
    let codes = b.ok("recovery/codes", json!({})).await["codes"].clone();
    s.stop().await;
    let s = serve(c).await;
    Browser::new(&s).ok("recovery", json!({"code": codes[0]})).await;
}
