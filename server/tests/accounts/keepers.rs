use crate::kit::*;

struct Node {
    t: Test,
    s: Running,
    owner: Browser,
}
impl Node {
    async fn new(name: &str, change: impl FnOnce(&mut Config)) -> Node {
        let t = Test::new(name).await;
        let mut c = Config { signups: None, ..config(&t) };
        change(&mut c);
        let s = serve(c).await;
        let (owner, _) = owner(&s).await;
        Node { t, s, owner }
    }
    async fn join(&self, name: &str) -> (Browser, DeviceKey) {
        let token = self.owner.ok("invite", json!({"as": self.owner.being().await})).await["token"].clone();
        sign_up(&self.s, name, json!({"invite": token})).await
    }
    async fn account(&self, name: &str) -> Value {
        let all = self.owner.ok("node/members", json!({})).await["members"].clone();
        all.as_array().unwrap().iter().find(|m| m["names"][0] == name).unwrap_or_else(|| panic!("no {name} in {all}"))["id"].clone()
    }
    async fn change(&self, change: Value) -> (u16, Value) {
        self.owner.post("node/change", json!({"change": change})).await
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_and_admins_remove_members_and_nobody_the_owner() {
    let n = Node::new("acc_members", |_| ()).await;
    let (admin, _) = n.join("admin").await;
    let (admin2, _) = n.join("admin two").await;
    let (member, _) = n.join("member").await;
    n.join("other").await;
    for name in ["admin", "admin two"] {
        n.owner.ok("node/admin", json!({"account": n.account(name).await, "admin": true})).await;
    }
    let remove = async |by: &Browser, name: &str| by.post("node/remove", json!({"account": n.account(name).await})).await;
    let no = |why| (403, said(why));
    assert_eq!(remove(&member, "other").await, no("only the node's owner and admins remove members"));
    assert_eq!(remove(&admin, "owner").await, no("Nobody can remove the node's owner."));
    assert_eq!(remove(&admin, "admin two").await, no("Only the node's owner can remove an admin."));
    assert_eq!(remove(&admin, "admin").await, no("You can't remove your own account here."));
    assert_eq!(remove(&n.owner, "owner").await, no("You can't remove your own account here."));
    assert!(n.owner.signed_in().await && admin2.signed_in().await);
    let gone = n.account("admin two").await;
    assert_eq!(remove(&admin, "member").await, (200, json!({"ok": true, "revoked": [], "refused": []})));
    assert_eq!(remove(&n.owner, "admin two").await.0, 200);
    assert_eq!(n.owner.post("node/remove", json!({"account": gone})).await, no("There's no such member."));
    let left = n.owner.ok("node/members", json!({})).await["members"].clone();
    let left: Vec<_> = left.as_array().unwrap().iter().map(|m| (m["names"][0].as_str().unwrap(), m["role"].as_str().unwrap(), m["you"] == true)).collect();
    assert_eq!(left, [("owner", "owner", true), ("admin", "admin", false), ("other", "member", false)]);
    assert_eq!(member.post("node/members", json!({})).await.0, 401);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_account_that_is_removed_is_over_at_once() {
    let n = Node::new("acc_removed", |_| ()).await;
    let (member, k) = n.join("member").await;
    let second = Browser::new(&n.s);
    k.enter(&second, json!({})).await;
    let program = Browser::program(&n.s, &member.ok("tokens/make", json!({})).await["token"]);
    let mut live = second.live(&n.s).await;
    let was = member.being().await;
    n.owner.ok("node/remove", json!({"account": n.account("member").await})).await;
    assert!(live.closed().await);
    for b in [&member, &second, &program] {
        assert!(!b.signed_in().await);
    }
    assert_eq!(k.enter(&Browser::new(&n.s), json!({})).await, (400, said("not recognized")));
    // It isn't a ban: with a new invite the same key makes a new account, which is somebody else.
    let token = n.owner.ok("invite", json!({"as": n.owner.being().await})).await["token"].clone();
    let again = Browser::new(&n.s);
    k.enter(&again, json!({"signup": {"name": "back", "invite": token}})).await;
    assert_ne!(again.being().await, was);
}

#[tokio::test(flavor = "multi_thread")]
async fn removing_an_account_takes_back_what_its_invites_gave_where_that_is_still_allowed() {
    let n = Node::new("acc_takes_back", |_| ()).await;
    let (priya, _) = n.join("priya").await;
    let (tomek, _) = n.join("tomek").await;
    let (p, m) = (priya.being().await, tomek.being().await);
    let mut live = priya.live(&n.s).await;
    let (pond, _) = live.community(&n.t, false).await;
    let side = live.make("create_community", json!({"name": "side room", "open": false})).await;
    let hosts = live.make("create_role", json!({"place": side, "name": "hosts", "rank": 1, "acts": ["invite", "expel"]})).await;
    let code = |place| json!({"place": place, "code": "c", "uses": 1});
    live.act("make_invite", code(side)).await;
    tomek.live(&n.s).await.act("use_invite", json!({"code": "c"})).await;
    live.act("give_role", json!({"role": hosts, "person": m})).await;

    let token = priya.ok("invite", json!({"as": p, "grants": [{"scope": pond}]})).await["token"].clone();
    let (newcomer, _) = sign_up(&n.s, "newcomer", json!({"invite": token})).await;
    let token = tomek.ok("invite", json!({"as": m, "grants": [{"scope": side}]})).await["token"].clone();
    assert_eq!(newcomer.ok("invite/accept", json!({"token": token})).await["refused"], json!([]));
    let id = n.t.id(newcomer.being().await).await;
    assert_eq!(n.t.one::<i64>(format!("select count(*) from member where person = {id}")).await, 2);
    // Whoever invited them to the side room can't send anyone away anymore.
    live.act("give_role", json!({"role": hosts, "person": m, "yes": false})).await;

    let done = n.owner.ok("node/remove", json!({"account": n.account("newcomer").await})).await;
    assert_eq!(done["revoked"], json!([{"role": "member", "scope": pond, "name": "pond people"}]));
    let refused = &done["refused"][0];
    assert_eq!((&refused["scope"], &refused["name"], &refused["reason"]), (&json!(side), &json!("side room"), &json!("you may not expel this")), "{done}");
    assert_eq!(n.t.one::<i64>(format!("select \"of\" from member where person = {id}")).await, n.t.id(side).await);
}

#[tokio::test(flavor = "multi_thread")]
async fn only_the_owner_and_admins_have_a_say_and_only_the_owner_names_admins() {
    let n = Node::new("acc_settings", |_| ()).await;
    let (member, _) = n.join("member").await;
    let account = n.account("member").await;
    assert_eq!(Browser::new(&n.s).post("node/settings", json!({})).await.0, 401);
    for path in ["node/settings", "node/members", "node/smtp/test", "node/provider/test"] {
        let r = member.post(path, json!({"to": "a@example.test", "id": "x"})).await;
        assert_eq!(r, (403, said("only the node's owner and admins can change its settings")), "{path}");
    }
    assert_eq!(member.post("node/change", json!({"change": {"set": "signups", "value": "open"}})).await.0, 403);
    assert_eq!(member.post("node/invites", json!({})).await.0, 403);
    assert_eq!(member.post("node/admin", json!({"account": account, "admin": true})).await.0, 403);
    n.owner.ok("node/admin", json!({"account": account, "admin": true})).await;
    assert_eq!(member.me().await["admin"], true);
    let all = member.ok("node/settings", json!({})).await;
    assert_eq!((&all["origin"], &all["update"]), (&json!(ORIGIN), &Value::Null));
    assert_eq!(member.post("node/admin", json!({"account": account, "admin": false})).await.0, 403);
    assert_eq!(n.owner.post("node/admin", json!({"account": n.account("owner").await, "admin": false})).await, (400, said("the owner is always an admin")));
    assert_eq!(n.owner.post("node/admin", json!({"account": Uuid::now_v7(), "admin": true})).await.0, 404);

    // What's changed holds for the next request.
    assert_eq!(DeviceKey::new().enter(&Browser::new(&n.s), json!({"signup": {"name": "x"}})).await.0, 400);
    member.ok("node/change", json!({"change": {"set": "signups", "value": "open"}})).await;
    assert_eq!(Browser::new(&n.s).me().await["signups"], "open");
    sign_up(&n.s, "x", json!({})).await;
    assert_eq!(n.change(json!({"set": "signups", "value": "closed"})).await, (400, said("Sign-ups are open or by invite.")));
    assert_eq!(n.change(json!({"set": "weather", "value": "fine"})).await, (400, said("That change isn't well formed.")));
}

#[tokio::test(flavor = "multi_thread")]
async fn what_whoever_runs_the_server_set_is_shown_as_theirs_and_stays() {
    let n = Node::new("acc_operator", |c| {
        c.signups = Some(keepers::Signups::Invite);
        c.signin.email.smtp = Some("127.0.0.1:2525".into());
        c.signin.email.smtp_password = Some("hunter2".into());
        c.signin.oidc.oidc_providers = Some(json!([{"id": "p", "issuer": "https://id.example", "clientId": "c"}]).to_string());
        c.signin.apps.oidc_clients = Some(json!([{"id": "app", "redirectUris": ["https://app.example/cb"], "secret": "hunter3"}]).to_string());
    })
    .await;
    let s = n.owner.ok("node/settings", json!({})).await["settings"].clone();
    assert_eq!(s["signups"], json!({"value": "invite", "env": "SIGNUPS"}));
    assert_eq!(s["invites"], json!({"value": "members", "env": null}));
    assert_eq!(s["smtp"]["host"], json!({"value": "127.0.0.1", "env": "SMTP"}));
    assert_eq!(s["smtp"]["port"], json!({"value": 2525, "env": "SMTP"}));
    assert_eq!(s["smtp"]["password"], json!({"value": true, "env": "SMTP_PASSWORD"}));
    assert_eq!(
        s["providers"],
        json!([{"id": "p", "name": "p", "issuer": "https://id.example", "clientId": "c", "scopes": ["openid"], "insecure": false, "secret": false, "env": "OIDC_PROVIDERS"}])
    );
    assert_eq!(s["clients"], json!([{"id": "app", "name": "app", "redirectUris": ["https://app.example/cb"], "confidential": true, "env": "OIDC_CLIENTS"}]));
    assert!(!s.to_string().contains("hunter"));
    let no = |why| (400, said(why));
    assert_eq!(n.change(json!({"set": "signups", "value": "open"})).await, no("Who may sign up is set by the operator (SIGNUPS)."));
    assert_eq!(n.change(json!({"set": "smtp", "value": {"host": "elsewhere"}})).await, no("Set by the operator: host (SMTP)."));
    assert_eq!(n.change(json!({"remove": "provider", "id": "p"})).await, no("The provider \"p\" is set by the operator (OIDC_PROVIDERS)."));
    assert_eq!(n.change(json!({"set": "provider", "value": {"id": "p", "name": "Mine", "issuer": "https://id.example", "clientId": "c"}})).await.0, 400);
    assert_eq!(n.change(json!({"remove": "client", "id": "app"})).await, no("The app \"app\" is set by the operator (OIDC_CLIENTS)."));
    assert_eq!(n.change(json!({"set": "smtp", "value": {"from": "hi@example.test"}})).await.0, 200);

    let mut bad = n.t.config();
    bad.signin.oidc.oidc_providers = Some(json!([{"id": "p", "issuer": "http://id.example", "clientId": "c"}]).to_string());
    assert!(world_server::start(bad).await.is_err_and(|e| e.to_string().contains("https://")), "it doesn't start with what it can't use");
}

#[tokio::test(flavor = "multi_thread")]
async fn secrets_are_never_shown_again() {
    let n = Node::new("acc_secrets", |_| ()).await;
    assert_eq!(
        n.change(
            json!({"set": "smtp", "value": {"host": "127.0.0.1", "port": 2525, "tls": "starttls", "user": "u", "password": "s3cret-password", "from": ""}})
        )
        .await
        .0,
        200
    );
    let provider = |more: Value| {
        let mut p = json!({"id": "dex", "name": " Dex ", "issuer": "http://127.0.0.1:5556/dex", "clientId": "c", "scopes": ["openid"]});
        p.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        json!({"set": "provider", "value": p})
    };
    assert_eq!(n.change(provider(json!({"clientSecret": "s3cret-provider"}))).await.0, 200);
    let app = n.change(json!({"add": "client", "value": {"name": "An app", "redirectUris": ["https://app.example/cb", " "], "confidential": true}})).await.1;
    let shown = async || n.owner.ok("node/settings", json!({})).await["settings"].clone();
    let s = shown().await;
    for secret in ["s3cret-password", "s3cret-provider", app["secret"].as_str().unwrap()] {
        assert!(!s.to_string().contains(secret));
    }
    assert_eq!(s["clients"][0]["id"], app["id"]);
    assert_eq!((&s["providers"][0]["name"], &s["providers"][0]["secret"], &s["providers"][0]["insecure"]), (&json!("Dex"), &json!(true), &json!(true)));

    // One that's left out stays; an empty one is taken away.
    n.change(json!({"set": "smtp", "value": {"user": "v"}})).await;
    n.change(provider(json!({"name": "Dex two"}))).await;
    let s = shown().await;
    assert_eq!((&s["smtp"]["password"]["value"], &s["smtp"]["user"]["value"], &s["providers"][0]["secret"]), (&json!(true), &json!("v"), &json!(true)));
    n.change(json!({"set": "smtp", "value": {"password": ""}})).await;
    n.change(provider(json!({"clientSecret": ""}))).await;
    let s = shown().await;
    assert_eq!((&s["smtp"]["password"]["value"], &s["providers"][0]["secret"]), (&json!(false), &json!(false)));
    for (what, id) in [("provider", json!("dex")), ("client", app["id"].clone())] {
        assert_eq!(n.change(json!({"remove": what, "id": id})).await.0, 200);
    }
    let s = shown().await;
    assert_eq!((&s["providers"], &s["clients"]), (&json!([]), &json!([])));

    for (change, why) in [
        (json!({"set": "smtp", "value": {"host": "a b"}}), "The mail server's host can't be empty or have spaces."),
        (json!({"set": "smtp", "value": {"port": 70000}}), "The port is a whole number from 1 to 65535."),
        (json!({"set": "smtp", "value": {"tls": "ssl"}}), "TLS is none, STARTTLS or TLS."),
        (json!({"set": "smtp", "value": {"from": "nobody"}}), "\"nobody\" isn't an email address."),
        (json!({"set": "smtp", "value": {"host": 5}}), "That change isn't well formed."),
        (provider(json!({"id": "a/b"})), "A provider's id is letters, digits, - and _, as it appears in its callback URL."),
        (provider(json!({"name": " "})), "Give the provider a name people will recognize."),
        (provider(json!({"issuer": "nowhere"})), "\"nowhere\" isn't a URL."),
        (provider(json!({"issuer": "http://id.example"})), "The issuer must be an https:// URL (plain http only for a provider on this machine)."),
        (provider(json!({"clientId": ""})), "The provider gave this node a client id; it goes here."),
        (
            json!({"add": "client", "value": {"name": "", "redirectUris": ["https://a.example"]}}),
            "Give the app a name; people see it when they're asked to sign in to it.",
        ),
        (json!({"add": "client", "value": {"name": "a", "redirectUris": [""]}}), "An app needs at least one redirect URI."),
        (json!({"add": "client", "value": {"name": "a", "redirectUris": ["cb"]}}), "\"cb\" isn't a URL."),
    ] {
        assert_eq!(n.change(change.clone()).await, (400, said(why)), "{change}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn admins_see_and_end_any_invite() {
    let n = Node::new("acc_all_invites", |_| ()).await;
    let (member, _) = n.join("member").await;
    let made = member.ok("invite", json!({"as": member.being().await, "maxUses": 2})).await;
    let all = n.owner.ok("node/invites", json!({})).await["invites"].clone();
    let theirs = all.as_array().unwrap().iter().find(|i| i["by"] == "member").unwrap();
    assert_eq!((&theirs["state"], &theirs["uses"], &theirs["maxUses"], &theirs["id"]), (&json!("live"), &json!(0), &json!(2), &made["id"]));
    assert_eq!(all[0]["state"], "used up");
    assert!(!all.to_string().contains(made["token"].as_str().unwrap()));
    assert_eq!(member.post("node/invite/revoke", json!({"id": theirs["id"]})).await.0, 403);
    n.owner.ok("node/invite/revoke", json!({"id": theirs["id"]})).await;
    assert_eq!(member.post("invite/about", json!({"token": made["token"]})).await.1["live"], false);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_server_is_run_by_acts_too() {
    let n = Node::new("acc_acts", |_| ()).await;
    let (admin, _) = n.join("admin").await;
    let (member, k) = n.join("member").await;
    let mut owner = n.owner.live(&n.s).await;
    let mut admins = admin.live(&n.s).await;
    let mut members = member.live(&n.s).await;
    let (a, m, o) = (n.account("admin").await, n.account("member").await, n.account("owner").await);

    let code = |v: Value| v["code"].as_str().unwrap_or("done").to_owned();
    for (act, args) in [
        ("make_admin", json!({"account": m})),
        ("suspend", json!({"account": a})),
        ("change_server", json!({"change": {"set": "signups", "value": "open"}})),
        ("remove_account", json!({"account": a})),
        ("hand_over", json!({"account": m})),
    ] {
        assert_eq!(code(members.try_act(act, args).await), "AN403", "{act}");
    }
    owner.act("make_admin", json!({"account": a})).await;
    assert_eq!(n.account("admin").await, a);
    // They can do it by the connection they had already.
    admins.act("change_server", json!({"change": {"set": "signups", "value": "open"}})).await;
    assert_eq!(n.owner.me().await["signups"], "open");
    assert_eq!(code(admins.try_act("suspend", json!({"account": o})).await), "AN403");
    assert_eq!(code(admins.try_act("change_server", json!({"change": {"add": "client", "value": {}}})).await), "AN400");
    // What a program was given without a say over the server hasn't any here either.
    let program = Browser::program(&n.s, &admin.ok("tokens/make", json!({})).await["token"]);
    let mut by_program = Who { key: admin.being().await, token: program.bearer.clone().unwrap(), name: "program".into() }.connect(&n.s).await;
    assert_eq!(code(by_program.try_act("suspend", json!({"account": m})).await), "AN403");
    // Nor can anybody have it done for them later.
    let later = json!({"at": "2020-01-01", "act": "make_admin", "args": {"account": m}});
    assert_ne!(code(owner.try_act("do_later", later).await), "done");

    admins.act("suspend", json!({"account": m, "why": "spam"})).await;
    assert!(members.closed().await && !member.signed_in().await);
    assert_eq!(k.enter(&member, json!({})).await, (403, said("this account is suspended: spam")));
    let all = n.owner.ok("node/members", json!({})).await["members"].clone();
    assert_eq!(all[2]["suspended"], json!({"until": null, "why": "spam"}));
    admins.act("suspend", json!({"account": m, "yes": false})).await;
    assert_eq!(k.enter(&member, json!({})).await.0, 200);
    // For a time that's over.
    n.owner.ok("node/suspend", json!({"account": m, "until": 1000})).await;
    assert!(!member.signed_in().await);
    assert_eq!(k.enter(&member, json!({})).await.0, 200);
    admins.act("end_sessions", json!({"account": m})).await;
    assert!(!member.signed_in().await);

    // Sent again, it's answered as it was.
    let request = json!({"act": "remove_account", "args": {"account": m}, "request": Uuid::now_v7()});
    for _ in 0..2 {
        admins.send(request.clone()).await;
        let done = admins.find("that it's done", |v| v["done"] == request["request"]).await;
        assert_eq!(done["answer"], json!({"revoked": [], "refused": []}));
    }
    owner.act("hand_over", json!({"account": a})).await;
    let all = n.owner.ok("node/members", json!({})).await["members"].clone();
    assert_eq!((&all[0]["role"], &all[1]["role"], all.as_array().unwrap().len()), (&json!("admin"), &json!("owner"), 2));
    assert_eq!(code(owner.try_act("make_admin", json!({"account": a, "yes": false})).await), "AN403");

    let log = admin.ok("node/log", json!({})).await["log"].clone();
    let did: Vec<_> = log.as_array().unwrap().iter().rev().map(|d| (d["did"].as_str().unwrap(), d["byName"].as_str().unwrap(), d["account"].clone())).collect();
    let (admin_, member_) = (json!("admin"), json!("member"));
    let expected = [
        ("made an admin", "owner", admin_.clone()),
        ("changed the server", "admin", Value::Null),
        ("suspended an account", "admin", member_.clone()),
        ("let an account back", "admin", member_.clone()),
        ("suspended an account", "owner", member_.clone()),
        ("signed an account out", "admin", member_.clone()),
        ("removed an account", "admin", member_),
        ("handed the server over", "owner", admin_),
    ];
    assert_eq!(did, expected);
    assert_eq!(log[6]["why"], "set signups open");
    n.s.stop().await;
}
