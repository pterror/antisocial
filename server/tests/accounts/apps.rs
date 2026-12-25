use crate::kit::*;
use sha2::{Digest, Sha256};
use std::collections::HashMap;

const REDIRECT: &str = "http://app.test/callback?from=here";

fn b64(b: impl AsRef<[u8]>) -> String {
    base64::Engine::encode(&B64, b)
}
fn form<'a>(all: impl IntoIterator<Item = (&'a str, &'a str)>) -> String {
    url::form_urlencoded::Serializer::new(String::new()).extend_pairs(all).finish()
}
fn verifier() -> String {
    "v".repeat(43)
}
fn query(change: &[(&str, &str)]) -> String {
    let challenge = b64(Sha256::digest(verifier()));
    let mut q: HashMap<&str, &str> = HashMap::from([
        ("response_type", "code"),
        ("client_id", "app"),
        ("redirect_uri", REDIRECT),
        ("scope", "openid"),
        ("state", "s1"),
        ("nonce", "n1"),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    q.extend(change.iter().copied());
    form(q.into_iter().filter(|p| !p.1.is_empty()))
}
fn param(url: &str, k: &str) -> Option<String> {
    Url::parse(url).unwrap().query_pairs().find(|p| p.0 == k).map(|p| p.1.into_owned())
}
const FORM: (&str, &str) = ("content-type", "application/x-www-form-urlencoded");

struct Node {
    t: Test,
    s: Running,
}
impl Node {
    async fn new(name: &str) -> Node {
        Node::with(name, None).await
    }
    async fn with(name: &str, nats: Option<String>) -> Node {
        let t = Test::new(name).await;
        let mut c = Config { nats, ..config(&t) };
        c.signin.apps.oidc_clients =
            Some(json!([{"id": "app", "name": "An <app>", "redirectUris": [REDIRECT]}, {"id": "other app", "redirectUris": ["https://other.test/cb"], "secret": "a secret/+"}]).to_string());
        Node { s: serve(c).await, t }
    }
    async fn decide(&self, b: &Browser, query: &str, decision: &str) -> Answer {
        b.send("POST", &format!("/oauth/authorize?{query}"), &[FORM], format!("decision={decision}")).await
    }
    async fn code(&self, b: &Browser, change: &[(&str, &str)]) -> String {
        param(&self.decide(b, &query(change), "allow").await.to(), "code").unwrap()
    }
    /// What an app asks from its own server.
    async fn ask(&self, path: &str, headers: &[(&str, &str)], body: &[(&str, &str)]) -> (u16, Value) {
        let mut b = Browser::new(&self.s);
        b.origin = None;
        let a = b.send("POST", path, &[&[FORM], headers].concat(), form(body.iter().copied())).await;
        (a.status, serde_json::from_str(&a.text).unwrap_or_default())
    }
    async fn exchange(&self, code: &str, verifier: &str) -> (u16, Value) {
        self.ask(
            "/oauth/token",
            &[],
            &[("grant_type", "authorization_code"), ("code", code), ("redirect_uri", REDIRECT), ("client_id", "app"), ("code_verifier", verifier)],
        )
        .await
    }
    async fn knows(&self, access: &Value) -> bool {
        let r = self.ask("/oauth/userinfo", &[("authorization", &format!("Bearer {}", access.as_str().unwrap()))], &[]).await;
        assert!(r.0 == 200 && r.1["sub"].is_string() || r == (401, json!({"error": "invalid_token"})), "{r:?}");
        r.0 == 200
    }
}

/// What an ID token says, once its signature is checked against the published keys.
async fn claims(b: &Browser, token: &Value, app: &str) -> Value {
    let token = token.as_str().unwrap();
    let kid = jsonwebtoken::decode_header(token).unwrap().kid.unwrap();
    let keys = b.get("/oauth/jwks").await.json();
    let key = keys["keys"].as_array().unwrap().iter().find(|k| k["kid"] == kid).unwrap();
    assert!(key.get("d").is_none() && key["use"] == "sig" && key["alg"] == "ES256", "{key}");
    let key = jsonwebtoken::DecodingKey::from_jwk(&serde_json::from_value(key.clone()).unwrap()).unwrap();
    let mut check = jsonwebtoken::Validation::new(jsonwebtoken::Algorithm::ES256);
    check.set_audience(&[app]);
    check.set_issuer(&[ORIGIN]);
    jsonwebtoken::decode::<Value>(token, &key, &check).unwrap().claims
}

#[tokio::test(flavor = "multi_thread")]
async fn an_app_is_asked_about_and_told_only_an_id_of_its_own() {
    let n = Node::new("acc_apps").await;
    let (b, _) = sign_up(&n.s, "wren", json!({})).await;
    let about = b.get("/.well-known/openid-configuration").await.json();
    assert_eq!((&about["issuer"], &about["token_endpoint"]), (&json!(ORIGIN), &json!(format!("{ORIGIN}/oauth/token"))));
    let page = b.get(&format!("/oauth/authorize?{}", query(&[]))).await;
    assert!(page.status == 200 && page.text.contains("An &#60;app&#62;") && !page.text.contains("<app>"), "{}", page.text);
    assert_eq!((page.headers["x-frame-options"].to_str().unwrap(), page.headers["cache-control"].to_str().unwrap()), ("DENY", "no-store"));

    let to = n.decide(&b, &query(&[]), "allow").await.to();
    assert!(to.starts_with(REDIRECT), "{to}");
    assert_eq!((param(&to, "state").as_deref(), param(&to, "iss").as_deref()), (Some("s1"), Some(ORIGIN)));
    let (status, got) = n.exchange(&param(&to, "code").unwrap(), &verifier()).await;
    assert_eq!((status, &got["token_type"], &got["expires_in"], &got["scope"]), (200, &json!("Bearer"), &json!(600), &json!("openid")), "{got}");
    let said = claims(&b, &got["id_token"], "app").await;
    assert_eq!((&said["nonce"], said["exp"].as_i64().unwrap() - said["iat"].as_i64().unwrap()), (&json!("n1"), 600));
    assert!(said["iat"].as_i64().unwrap() - said["auth_time"].as_i64().unwrap() < 60);
    assert_eq!(said.as_object().unwrap().len(), 7, "nothing else: {said}");

    let basic = format!("Basic {}", base64::Engine::encode(&base64::prelude::BASE64_STANDARD, "other%20app:a+secret%2F%2B"));
    let code = n.code(&b, &[("client_id", "other app"), ("redirect_uri", "https://other.test/cb")]).await;
    let body = [("grant_type", "authorization_code"), ("code", &*code), ("redirect_uri", "https://other.test/cb"), ("code_verifier", &verifier())];
    let (status, other) = n.ask("/oauth/token", &[("authorization", &basic)], &body).await;
    assert_eq!(status, 200, "{other}");
    assert_ne!(claims(&b, &other["id_token"], "other app").await["sub"], said["sub"]);
    // The same one each time.
    let again = n.exchange(&n.code(&b, &[]).await, &verifier()).await.1;
    assert_eq!(claims(&b, &again["id_token"], "app").await["sub"], said["sub"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_request_that_is_not_in_order_goes_no_further() {
    let n = Node::new("acc_apps_ask").await;
    let (mut b, _) = sign_up(&n.s, "wren", json!({})).await;
    let ask = async |b: &Browser, change: &[(&str, &str)]| b.get(&format!("/oauth/authorize?{}", query(change))).await;
    for (change, error) in [
        (("code_challenge", ""), "invalid_request"),
        (("code_challenge_method", "plain"), "invalid_request"),
        (("code_challenge", "short"), "invalid_request"),
        (("response_type", "token"), "unsupported_response_type"),
        (("scope", "email"), "invalid_scope"),
    ] {
        let to = ask(&b, &[change]).await.to();
        assert!(to.starts_with(REDIRECT));
        assert_eq!(
            (param(&to, "error").as_deref(), param(&to, "state").as_deref(), param(&to, "iss").as_deref()),
            (Some(error), Some("s1"), Some(ORIGIN)),
            "{change:?}"
        );
    }
    for change in [("redirect_uri", "http://elsewhere.test/callback"), ("redirect_uri", "http://app.test/callback"), ("client_id", "nobody")] {
        let r = ask(&b, &[change]).await;
        assert!(r.status == 400 && !r.headers.contains_key("location"), "{change:?}");
    }
    let to = ask(&Browser::new(&n.s), &[]).await.to();
    assert!(to.starts_with(&format!("{ORIGIN}/account?next=%2Foauth%2Fauthorize%3F")), "{to}");
    assert_eq!(param(&to, "next").unwrap().split_once('?').unwrap().0, "/oauth/authorize");
    // A program that may be only one of their people can't sign the account in anywhere.
    let limited = b.ok("tokens/make", json!({"beings": [b.being().await]})).await["token"].clone();
    assert!(n.decide(&Browser::program(&n.s, &limited), &query(&[]), "allow").await.to().contains("/account?next="));

    assert_eq!(param(&n.decide(&b, &query(&[]), "deny").await.to(), "error").as_deref(), Some("access_denied"));
    b.origin = Some("http://elsewhere.test".into());
    assert_eq!(n.decide(&b, &query(&[]), "allow").await.status, 403);
    b.origin = None;
    assert_eq!(n.decide(&b, &query(&[]), "allow").await.status, 403);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_code_is_good_once_soon_and_for_the_app_it_was_given_to() {
    let n = Node::new("acc_apps_code").await;
    let (b, _) = sign_up(&n.s, "wren", json!({})).await;
    let bad = |r: (u16, Value)| assert_eq!((r.0, &r.1["error"]), (400, &json!("invalid_grant")), "{r:?}");
    let c = n.code(&b, &[]).await;
    bad(n.exchange(&c, &"w".repeat(43)).await);
    bad(n.exchange(&c, &verifier()).await);

    let c = n.code(&b, &[]).await;
    let access = n.exchange(&c, &verifier()).await.1["access_token"].clone();
    assert!(n.knows(&access).await);
    bad(n.exchange(&c, &verifier()).await);
    assert!(!n.knows(&access).await, "what was given for a code that's used twice is over");

    let c = n.code(&b, &[]).await;
    let v = verifier();
    let body = [("grant_type", "authorization_code"), ("code", &*c), ("redirect_uri", REDIRECT), ("code_verifier", &v), ("client_id", "other app")];
    let wrong = n.ask("/oauth/token", &[], &[&body[..], &[("client_secret", "wrong")]].concat()).await;
    assert_eq!((wrong.0, &wrong.1["error"]), (401, &json!("invalid_client")));
    assert_eq!(n.ask("/oauth/token", &[], &body).await.0, 401, "its secret is asked for");
    bad(n.ask("/oauth/token", &[], &[&body[..], &[("client_secret", "a secret/+")]].concat()).await);
    assert_eq!(n.ask("/oauth/token", &[], &[("grant_type", "password"), ("client_id", "app")]).await.1["error"], "unsupported_grant_type");

    let c = n.code(&b, &[]).await;
    pass(&n.t, MINUTE).await;
    bad(n.exchange(&c, &verifier()).await);
    let c = n.code(&b, &[]).await;
    b.ok("sign-out-everywhere", json!({})).await;
    bad(n.exchange(&c, &verifier()).await);
}

#[tokio::test(flavor = "multi_thread")]
async fn what_an_app_was_given_ends_in_time_when_revoked_and_with_the_account_s_sessions() {
    let n = Node::new("acc_apps_ends").await;
    let (b, _) = sign_up(&n.s, "wren", json!({})).await;
    let give = async |b: &Browser| n.exchange(&n.code(b, &[]).await, &verifier()).await.1["access_token"].clone();
    let one = give(&b).await;
    let revoke =
        async |app: &str, more: &[(&str, &str)]| n.ask("/oauth/revoke", &[], &[&[("token", one.as_str().unwrap()), ("client_id", app)], more].concat()).await.0;
    assert_eq!(revoke("other app", &[("client_secret", "a secret/+")]).await, 200);
    assert!(n.knows(&one).await, "it isn't that app's");
    assert_eq!(revoke("app", &[]).await, 200);
    assert!(!n.knows(&one).await);
    assert_eq!(revoke("app", &[]).await, 200, "it doesn't say whether there was one");

    let two = give(&b).await;
    pass(&n.t, 10 * MINUTE).await;
    assert!(!n.knows(&two).await);
    let three = give(&b).await;
    b.ok("sign-out", json!({})).await;
    assert!(n.knows(&three).await);
    let (c, _) = sign_up(&n.s, "heron", json!({})).await;
    let four = give(&c).await;
    c.ok("sign-out-everywhere", json!({})).await;
    assert!(!n.knows(&four).await && n.knows(&three).await);
    assert!(!n.knows(&json!("made-up")).await);
}

#[tokio::test(flavor = "multi_thread")]
async fn keys_take_turns_and_the_next_is_published_long_before() {
    let (_runs, nats) = nats().await;
    let n = Node::with("acc_apps_keys", Some(nats.clone())).await;
    let two = serve(Config { nats: Some(nats), ..config(&n.t) }).await;
    let b = Browser::new(&n.s);
    let ids = async |b: &Browser| -> Vec<String> {
        b.get("/oauth/jwks").await.json()["keys"].as_array().unwrap().iter().map(|k| k["kid"].as_str().unwrap().into()).collect()
    };
    // Two servers that are asked first at once agree.
    let elsewhere = Browser::new(&two);
    let (first, same) = tokio::join!(ids(&b), ids(&elsewhere));
    assert!(first.len() == 2 && first == same, "{first:?} {same:?}");
    pass(&n.t, 30 * DAY - 10).await;
    assert_eq!(ids(&b).await, first);

    let (w, k) = sign_up(&n.s, "wren", json!({})).await;
    let token = async |b: &Browser| n.exchange(&n.code(b, &[]).await, &verifier()).await.1["id_token"].clone();
    let old = token(&w).await;
    assert_eq!(jsonwebtoken::decode_header(old.as_str().unwrap()).unwrap().kid.as_ref(), Some(&first[0]));
    pass(&n.t, 10).await;
    let second = ids(&b).await;
    assert_eq!((second.len(), &second[..2]), (3, &first[..]), "what the first signed can still be checked");
    claims(&b, &old, "app").await;
    let new = token(&w).await;
    assert_eq!(jsonwebtoken::decode_header(new.as_str().unwrap()).unwrap().kid.as_ref(), Some(&first[1]));
    pass(&n.t, 10 * MINUTE).await;
    assert_eq!(ids(&b).await, second[1..]);
    // After a long time without anyone asking, the one that was next is still the one in use.
    pass(&n.t, 90 * DAY).await;
    k.enter(&w, json!({})).await;
    let kid = jsonwebtoken::decode_header(token(&w).await.as_str().unwrap()).unwrap().kid.unwrap();
    assert_eq!(kid, second[2]);
}

#[tokio::test(flavor = "multi_thread")]
async fn another_server_signs_people_in_with_this_one() {
    let n = Node::new("acc_apps_node").await;
    // This one has to be where it says it is, for the other to find it.
    let here = Test::new("acc_apps_node_b").await;
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let mut c = Config { origin: None, listen: format!("127.0.0.1:{port}").parse().unwrap(), ..config(&here) };
    c.signin.apps.oidc_clients =
        Some(json!([{"id": "node-a", "name": "Node A", "secret": "s", "redirectUris": [format!("{ORIGIN}/account/oidc/callback/b")]}]).to_string());
    let provider = serve(c).await;
    let issuer = provider.world.origin.clone();
    assert_eq!(issuer, format!("http://localhost:{port}"));
    let mut at = Browser::new(&provider);
    at.origin = Some(issuer.clone());
    let k = DeviceKey::new();
    let challenge = challenge(&at).await;
    at.ok("device-key", json!({"publicKey": k.public(), "challenge": challenge, "signature": k.sign(&issuer, &challenge), "signup": {"name": "wren"}})).await;

    let (o, _) = owner(&n.s).await;
    let p = json!({"id": "b", "name": "Node B", "issuer": issuer, "clientId": "node-a", "clientSecret": "s", "scopes": ["openid"]});
    o.ok("node/change", json!({"change": {"set": "provider", "value": p}})).await;
    o.ok("node/provider/test", json!({"id": "b"})).await;
    let trip = async |b: &Browser, name: &str| {
        let start = b.get(&format!("/account/oidc/start/b{name}")).await.to();
        let query = start.strip_prefix(&format!("{issuer}/oauth/authorize?")).unwrap().to_owned();
        let back = n.decide(&at, &query, "allow").await.to();
        b.get(&back).await.to()
    };
    let (a, again) = (Browser::new(&n.s), Browser::new(&n.s));
    assert_eq!(trip(&a, "?name=wren").await, "/account#signed-in");
    assert_eq!(trip(&again, "").await, "/account#signed-in");
    assert_eq!(a.being().await, again.being().await);
    assert_eq!(a.me().await["methods"][0]["issuer"], issuer);
}
