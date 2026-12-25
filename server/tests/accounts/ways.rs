use crate::kit::*;

#[tokio::test(flavor = "multi_thread")]
async fn a_device_key_alone_makes_an_account_and_signs_in_again() {
    let t = Test::new("acc_device").await;
    let s = serve(config(&t)).await;
    let (b, k) = (Browser::new(&s), DeviceKey::new());
    let up = k.enter(&b, json!({"signup": {"name": "wren"}})).await.1;
    assert_eq!(up["ok"], true, "{up}");
    let me = b.me().await;
    assert_eq!((&me["names"], &me["beings"]), (&json!(["wren"]), &json!([up["being"]])));
    assert_eq!((me["methods"].as_array().unwrap().len(), &me["methods"][0]["kind"]), (1, &json!("device-key")));
    let elsewhere = Browser::new(&s);
    let again = k.enter(&elsewhere, json!({})).await.1;
    assert_eq!((&again["ok"], &again["being"], &again["existing"]), (&json!(true), &up["being"], &json!(true)));
    // They're somebody in the world, too.
    elsewhere.live(&s).await.settle().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_key_that_did_not_sign_just_this_is_refused() {
    let t = Test::new("acc_device_bad").await;
    let s = serve(config(&t)).await;
    let (b, k) = sign_up(&s, "x", json!({})).await;
    let body = |c: &str, signature: String| json!({"publicKey": k.public(), "challenge": c, "signature": signature});
    let no = (400, said("not recognized"));

    let c = challenge(&b).await;
    let mut tampered = base64::Engine::decode(&B64, k.sign(ORIGIN, &c)).unwrap();
    tampered[5] ^= 1;
    assert_eq!(b.post("device-key", body(&c, base64::Engine::encode(&B64, tampered))).await, no);
    // That spent it, so now the good one is of no use either.
    assert_eq!(b.post("device-key", body(&c, k.sign(ORIGIN, &c))).await, no);

    let c = challenge(&b).await;
    b.ok("device-key", body(&c, k.sign(ORIGIN, &c))).await;
    assert_eq!(b.post("device-key", body(&c, k.sign(ORIGIN, &c))).await, no, "replayed");

    let c = challenge(&b).await;
    assert_eq!(b.post("device-key", body(&c, k.sign("http://elsewhere.test", &c))).await, no, "signed for another server");
    let c = challenge(&b).await;
    pass(&t, 5 * MINUTE).await;
    assert_eq!(b.post("device-key", body(&c, k.sign(ORIGIN, &c))).await, no, "too late");
    assert_eq!(DeviceKey::new().enter(&b, json!({})).await, no, "nobody's");
    let c = challenge(&b).await;
    let mut other = body(&c, k.sign(ORIGIN, &c));
    other["publicKey"]["y"] = other["publicKey"]["x"].clone();
    assert_eq!(b.post("device-key", other).await, no, "no point of the curve");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_passkey_alone_makes_an_account_and_signs_in_again() {
    let t = Test::new("acc_passkey").await;
    let s = serve(config(&t)).await;
    let (b, p) = (Browser::new(&s), SoftPasskey::new());
    let o = b.post("passkey/register-options", json!({"name": "heron"})).await.1;
    assert_eq!((&o["authenticatorSelection"]["residentKey"], &o["authenticatorSelection"]["userVerification"]), (&json!("required"), &json!("required")));
    assert_eq!((&o["rp"]["id"], &o["user"]["name"], o["attestation"].as_str().unwrap_or("none")), (&json!("localhost"), &json!("heron"), "none"));
    assert_eq!(p.make(&b, json!({})).await, (400, said("sign up needs a name")));
    let up = p.make(&b, json!({"signup": {"name": "heron"}})).await.1;
    assert_eq!(up["ok"], true, "{up}");
    assert_eq!(b.me().await["methods"][0]["backedUp"], false);

    b.ok("sign-out", json!({})).await;
    assert!(!b.signed_in().await);
    let back = p.sign_in(&b).await.1;
    assert_eq!((&back["ok"], &back["being"]), (&json!(true), &up["being"]), "{back}");

    // The same one can't be made again, for this account or for another.
    let o = b.post("passkey/register-options", json!({})).await.1;
    assert_eq!(o["excludeCredentials"][0]["id"], base64::Engine::encode(&B64, &p.id));
    assert_eq!(p.make(&Browser::new(&s), json!({"signup": {"name": "other"}})).await, (400, said("that is already linked to an account")));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_passkey_answer_is_good_once_and_only_as_it_was_given() {
    let t = Test::new("acc_passkey_bad").await;
    let s = serve(config(&t)).await;
    let (b, mut p) = (Browser::new(&s), SoftPasskey::new());
    p.make(&b, json!({"signup": {"name": "x"}})).await;
    let e = Browser::new(&s);
    let ask = async || e.post("passkey/options", json!({})).await.1;
    let give = async |r: Value| e.post("passkey", json!({"response": r})).await;
    let no = (400, said("not recognized"));
    let used = (400, said("ceremony unknown, used or expired"));

    let answer = p.answer(&ask().await);
    assert_eq!(give(answer.clone()).await.0, 200);
    assert_eq!(give(answer).await, used, "replayed");

    for part in ["signature", "authenticatorData"] {
        let mut answer = p.answer(&ask().await);
        let mut bytes = base64::Engine::decode(&B64, answer["response"][part].as_str().unwrap()).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        answer["response"][part] = base64::Engine::encode(&B64, bytes).into();
        assert_eq!(give(answer).await, no, "{part} was changed");
    }
    let late = p.answer(&ask().await);
    pass(&t, 5 * MINUTE).await;
    assert_eq!(give(late).await, used, "too late");

    p.origin = "http://elsewhere.test".into();
    assert_eq!(give(p.answer(&ask().await)).await, no, "from another site");
    p.origin = ORIGIN.into();
    // A copy of it that has signed less often.
    *p.counter.lock().unwrap() = 0;
    assert_eq!(give(p.answer(&ask().await)).await, no, "a copy");
    *p.counter.lock().unwrap() = 100;
    assert_eq!(give(p.answer(&ask().await)).await.0, 200);
    assert_eq!(SoftPasskey::new().sign_in(&e).await, no, "nobody's");
    // An answer to being made isn't one to being asked for.
    let o = e.post("passkey/register-options", json!({})).await.1;
    let o = json!({"rpId": "localhost", "challenge": o["challenge"]});
    assert_eq!(give(p.answer(&o)).await, used);

    // Once it's taken away it signs nobody in, and whoever it signed in is out.
    DeviceKey::new().enter(&b, json!({"link": true})).await;
    let me = b.me().await;
    let id = me["methods"].as_array().unwrap().iter().find(|m| m["kind"] == "passkey").unwrap()["id"].clone();
    assert!(e.signed_in().await);
    b.ok("unlink", json!({"method": id})).await;
    assert!(!e.signed_in().await && !b.signed_in().await);
    assert_eq!(p.sign_in(&e).await, no);
}

#[tokio::test(flavor = "multi_thread")]
async fn recovery_codes_work_once_each_and_cannot_be_guessed_at() {
    let t = Test::new("acc_recovery").await;
    let s = serve(config(&t)).await;
    let (b, _) = sign_up(&s, "dae", json!({})).await;
    let codes = b.ok("recovery/codes", json!({})).await["codes"].clone();
    let codes: Vec<&str> = codes.as_array().unwrap().iter().map(|c| c.as_str().unwrap()).collect();
    assert_eq!(codes.iter().collect::<std::collections::HashSet<_>>().len(), 10);

    let lost = Browser::new(&s);
    lost.ok("recovery", json!({"code": codes[0].to_lowercase().replace('-', " ")})).await;
    assert_eq!(Browser::new(&s).post("recovery", json!({"code": codes[0]})).await, (400, said("not recognized")));
    assert_eq!(lost.me().await["methods"][1]["left"], 9);

    // Whoever came back with a code makes new ones and stays signed in; the old are of no use.
    let new = lost.ok("recovery/codes", json!({})).await["codes"].clone();
    let me = lost.me().await;
    assert_eq!((me["methods"].as_array().unwrap().len(), &me["methods"][1]["left"]), (2, &json!(10)));
    assert_eq!(Browser::new(&s).post("recovery", json!({"code": codes[1]})).await.0, 400);
    Browser::new(&s).ok("recovery", json!({"code": new[1]})).await;

    let guesser = Browser::new(&s);
    let mut tries = vec![];
    for n in 0..8 {
        tries.push(guesser.post("recovery", json!({"code": format!("AAAA-BBBB-CCCC-{}", 1000 + n)})).await);
    }
    assert!(tries[..5].iter().all(|t| t.0 == 400), "{tries:?}");
    assert!(tries[5..].iter().all(|t| *t == (429, said("too many attempts; wait a minute"))), "{tries:?}");
    pass(&t, MINUTE).await;
    assert_eq!(guesser.post("recovery", json!({"code": "AAAA"})).await.0, 400, "one more a minute");
    assert_eq!(guesser.post("recovery", json!({"code": "AAAA"})).await.0, 429);
    // What's kept of a code is of no use without the pepper.
    let kept: Vec<u8> = t.one("select code from server.recovery_code limit 1").await;
    assert!(new.as_array().unwrap().iter().all(|c| world_server::session::hash(c.as_str().unwrap()) != kept));
}

const WAYS: [&str; 5] = ["passkey", "device-key", "email", "oidc", "recovery"];

/// Something of each sort that proves who somebody is; no two are alike.
struct Proof<'a> {
    way: &'static str,
    passkey: SoftPasskey,
    key: DeviceKey,
    address: String,
    user: u32,
    code: Mutex<String>,
    at: &'a (Dex, Mailpit),
}
use std::sync::Mutex;

impl Proof<'_> {
    /// Signs up with it, or adds it to the account.
    async fn enroll(&self, b: &Browser, link: bool) -> bool {
        let (dex, mail) = self.at;
        let how = if link { json!({"link": true}) } else { json!({"signup": {"name": "somebody"}}) };
        let with = |k: &str, v: Value| {
            let mut all = how.clone();
            all[k] = v;
            all
        };
        match self.way {
            "passkey" => self.passkey.make(b, how).await.1["ok"] == true,
            "device-key" => self.key.enter(b, how).await.1["ok"] == true,
            "email" => {
                b.ok("magic/request", json!({"address": self.address, "link": link})).await;
                b.post("magic/use", with("token", mail.token(&self.address).await.into())).await.1["ok"] == true
            }
            "oidc" => {
                let to = dex.trip(b, self.user, if link { "?link=1" } else { "?name=somebody" }).await;
                to == if link { "/account#linked" } else { "/account#signed-in" }
            }
            _ => {
                let made = b.post("recovery/codes", json!({})).await.1;
                *self.code.lock().unwrap() = made["codes"][0].as_str().unwrap().into();
                made["ok"] == true
            }
        }
    }
    async fn sign_in(&self, b: &Browser) -> bool {
        let (dex, mail) = self.at;
        match self.way {
            "passkey" => self.passkey.sign_in(b).await.1["ok"] == true,
            "device-key" => self.key.enter(b, json!({})).await.1["ok"] == true,
            "email" => {
                b.ok("magic/request", json!({"address": self.address})).await;
                b.post("magic/use", json!({"token": mail.token(&self.address).await})).await.1["ok"] == true
            }
            "oidc" => dex.trip(b, self.user, "").await == "/account#signed-in",
            _ => {
                let code = self.code.lock().unwrap().clone();
                b.post("recovery", json!({"code": code})).await.1["ok"] == true
            }
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn whoever_is_in_by_any_way_can_add_any_other_and_come_back_by_it_alone() {
    let t = Test::new("acc_linking").await;
    let at = (Dex::new("linking").await, Mailpit::new(&dir("linking"), &[]).await);
    let mut c = config(&t);
    c.signin.oidc.oidc_providers = Some(json!([at.0.as_provider()]).to_string());
    c.signin.email.smtp = Some(format!("127.0.0.1:{}", at.1.port));
    let s = serve(c).await;
    let (n, user) = (std::cell::Cell::new(0), std::cell::Cell::new(0));
    let proof = |way| {
        n.set(n.get() + 1);
        if way == "oidc" {
            user.set(user.get() + 1);
        }
        Proof {
            way,
            passkey: SoftPasskey::new(),
            key: DeviceKey::new(),
            address: format!("p{}@example.test", n.get()),
            user: user.get(),
            code: Default::default(),
            at: &at,
        }
    };
    let ways = s.world.parts.iter().filter(|p| p.way()).map(|p| p.name()).collect::<Vec<_>>();
    assert!(ways.iter().all(|w| WAYS.contains(w)) && ways.len() == WAYS.len(), "all there are are tried: {ways:?}");
    for first in WAYS {
        for then in WAYS {
            if user.get() >= 8 {
                // Dex has only so many people. Those before are done with.
                t.run("delete from server.identity").await;
                user.set(0);
            }
            let b = Browser::new(&s);
            if first == "recovery" {
                // Codes are for an account that's there, so they come in a second time by them alone.
                let made = Browser::new(&s);
                let codes = proof("recovery");
                assert!(proof("device-key").enroll(&made, false).await && codes.enroll(&made, true).await && codes.sign_in(&b).await);
            } else {
                assert!(proof(first).enroll(&b, false).await, "sign up by {first}");
            }
            let mine = b.being().await;
            let added = proof(then);
            assert!(added.enroll(&b, true).await, "in by {first}, add {then}");
            let elsewhere = Browser::new(&s);
            assert!(added.sign_in(&elsewhere).await, "in by {then}, added when in by {first}");
            assert_eq!(elsewhere.being().await, mine, "{first}, {then}");
        }
    }

    // An address that a provider tells of, and says is verified, finds nobody. Only adding it by hand does.
    t.run("delete from server.identity").await;
    let by_mail = Proof { address: "u5@example.test".into(), ..proof("email") };
    let b = Browser::new(&s);
    assert!(by_mail.enroll(&b, false).await);
    let stranger = Browser::new(&s);
    assert!(at.0.trip(&stranger, 5, "").await.contains("#error="));
    assert!(!stranger.signed_in().await);
    assert_eq!(b.me().await["methods"].as_array().unwrap().len(), 1);
    assert_eq!(at.0.trip(&b, 5, "?link=1").await, "/account#linked");
    assert_eq!(at.0.trip(&stranger, 5, "").await, "/account#signed-in");
    assert_eq!(stranger.being().await, b.being().await);
}
