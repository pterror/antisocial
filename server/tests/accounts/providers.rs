use crate::kit::*;

async fn begin(name: &str, dex: &Dex) -> (Test, Running) {
    let t = Test::new(name).await;
    let mut c = config(&t);
    c.signin.oidc.oidc_providers = Some(json!([dex.as_provider()]).to_string());
    let s = serve(c).await;
    (t, s)
}
fn failed(why: &str) -> String {
    format!("/account#error={}", why.replace(' ', "%20").replace(':', "%3A").replace('\'', "%27").replace(',', "%2C"))
}

#[tokio::test(flavor = "multi_thread")]
async fn an_account_somewhere_else_makes_one_here_and_signs_in_to_it() {
    let dex = Dex::new("acc_oidc").await;
    let (_t, s) = begin("acc_oidc", &dex).await;
    let b = Browser::new(&s);
    assert_eq!(b.me().await["providers"], json!([{"id": "dex", "name": "Dex"}]));
    let start = Url::parse(&b.get("/account/oidc/start/dex?name=wren").await.to()).unwrap();
    let q: std::collections::HashMap<_, _> = start.query_pairs().into_owned().collect();
    assert_eq!((&*q["code_challenge_method"], q["code_challenge"].len(), &*q["scope"]), ("S256", 43, "openid email"));
    assert!(q["state"].len() > 20 && q["nonce"].len() > 20);
    let back = dex.sign_in(start.as_str(), 0).await;
    assert_eq!(b.get(&back).await.to(), "/account#signed-in");
    let me = b.me().await;
    assert_eq!((&me["names"], &me["methods"][0]["kind"], &me["methods"][0]["issuer"]), (&json!(["wren"]), &json!("oidc"), &json!(dex.issuer)));
    assert!(!me.to_string().contains("example.test"), "nothing of what the provider told is kept");
    assert!(!b.cookies.lock().unwrap().contains_key("as_flow"));
    let again = Browser::new(&s);
    assert_eq!(dex.trip(&again, 0, "").await, "/account#signed-in");
    assert_eq!(again.being().await, b.being().await);

    let stranger = Browser::new(&s);
    assert_eq!(dex.trip(&stranger, 1, "").await, failed("no account yet: give a name to sign up"));
    assert!(!stranger.signed_in().await);
}

#[tokio::test(flavor = "multi_thread")]
async fn coming_back_works_once_soon_and_in_the_browser_that_left() {
    let dex = Dex::new("acc_oidc_bad").await;
    let (t, s) = begin("acc_oidc_bad", &dex).await;
    let b = Browser::new(&s);
    let leave = async |b: &Browser| dex.sign_in(&b.get("/account/oidc/start/dex?name=x").await.to(), 0).await;
    let unknown = failed("sign-in flow unknown, used or expired");

    let back = leave(&b).await;
    let flow = b.cookies.lock().unwrap().clone();
    assert_eq!(b.get(&back).await.to(), "/account#signed-in");
    *b.cookies.lock().unwrap() = flow;
    assert_eq!(b.get(&back).await.to(), unknown, "again");

    let back = leave(&b).await;
    assert_eq!(Browser::new(&s).get(&back).await.to(), failed("this sign-in was started in another browser"));
    assert_eq!(b.get(&back).await.to(), unknown, "that spent it");

    let with = |url: &str, k: &str, v: &str| {
        let mut u = Url::parse(url).unwrap();
        let q: Vec<_> = u.query_pairs().into_owned().map(|p| if p.0 == k { (p.0, v.to_owned()) } else { p }).collect();
        u.query_pairs_mut().clear().extend_pairs(q);
        u.to_string()
    };
    let back = leave(&b).await;
    assert_eq!(b.get(&with(&back, "state", "made-up")).await.to(), unknown);
    let back = leave(&b).await;
    assert!(b.get(&with(&back, "code", "made-up")).await.to().starts_with("/account#error="));
    let back = leave(&b).await;
    assert_eq!(b.get(&format!("{back}&iss=http%3A%2F%2Felsewhere.test")).await.to(), failed("the answer isn't from the provider that was asked"));
    let back = leave(&b).await;
    let denied = with(&back, "code", "x").replace("code=x", "error=access_denied&error_description=not+today");
    assert_eq!(b.get(&denied).await.to(), failed("access_denied: not today"));
    let back = leave(&b).await;
    pass(&t, 10 * MINUTE).await;
    assert_eq!(b.get(&back).await.to(), unknown, "too late");
    assert_eq!(b.get("/account/oidc/start/nowhere").await.to(), failed("Signing in with that provider can't start: no such provider"));
    assert_eq!(t.one::<i64>("select count(*) from account").await, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_account_somewhere_else_belongs_to_one_here() {
    let dex = Dex::new("acc_oidc_link").await;
    let (t, s) = begin("acc_oidc_link", &dex).await;
    let (a, _) = sign_up(&s, "a", json!({})).await;
    let (b, _) = sign_up(&s, "b", json!({})).await;
    assert_eq!(dex.trip(&a, 0, "?link=1").await, "/account#linked");
    assert_eq!(a.me().await["methods"].as_array().unwrap().len(), 2);
    assert_eq!(dex.trip(&b, 0, "?link=1").await, failed("that is already linked to an account"));
    let there = Browser::new(&s);
    assert_eq!(dex.trip(&there, 0, "").await, "/account#signed-in");
    assert_eq!(there.being().await, a.being().await);

    let start = b.get("/account/oidc/start/dex?link=1").await.to();
    b.ok("sign-out", json!({})).await;
    assert_eq!(b.get(&dex.sign_in(&start, 1).await).await.to(), failed("signed out before linking"));
    let not = |why: &str| failed(&format!("Signing in with that provider can't start: {why}"));
    assert_eq!(b.get("/account/oidc/start/dex?link=1").await.to(), not("nobody is signed in"));
    // Another site's page can't have somebody add what it chose.
    let sent = async |from| a.send("GET", "/account/oidc/start/dex?link=1", &[("sec-fetch-site", from)], String::new()).await.to();
    assert_eq!(sent("cross-site").await, not("it wasn't asked for on this site"));
    assert!(sent("same-origin").await.starts_with(&dex.issuer));
    pass(&t, 10 * MINUTE).await;
    assert_eq!(sent("same-origin").await, not("sign in again to change how you sign in"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_provider_is_added_tried_and_removed_on_the_settings_page() {
    let dex = Dex::new("acc_oidc_set").await;
    let t = Test::new("acc_oidc_set").await;
    let s = serve(config(&t)).await;
    let (o, _) = owner(&s).await;
    let test = async || o.post("node/provider/test", json!({"id": "dex"})).await;
    assert_eq!(test().await, (404, said("There's no such provider; save it first.")));
    let set = async |p: Value| o.ok("node/change", json!({"change": {"set": "provider", "value": p}})).await;
    let mut wrong = dex.as_provider();
    wrong["issuer"] = format!("{}/nowhere", dex.issuer).into();
    set(wrong).await;
    let (status, r) = test().await;
    assert!(
        status == 502 && r["reason"].as_str().unwrap().starts_with(&format!("Couldn't read {}/nowhere/.well-known/openid-configuration: ", dex.issuer)),
        "{r}"
    );
    set(dex.as_provider()).await;
    assert_eq!(test().await, (200, json!({"ok": true})));
    let b = Browser::new(&s);
    assert_eq!(dex.trip(&b, 0, "?name=x").await, "/account#signed-in");
    o.ok("node/change", json!({"change": {"remove": "provider", "id": "dex"}})).await;
    assert_eq!(b.me().await["providers"], json!([]));
    assert_eq!(dex.trip(&Browser::new(&s), 0, "").await, failed("Signing in with that provider can't start: no such provider"));
    assert!(b.signed_in().await);
}
