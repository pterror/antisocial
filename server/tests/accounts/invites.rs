use crate::kit::*;

fn by_invite(t: &Test) -> Config {
    Config { signups: None, ..config(t) }
}
async fn refused(s: &Running, how: Value) -> Value {
    let mut signup = json!({"name": "somebody"});
    signup.as_object_mut().unwrap().extend(how.as_object().unwrap().clone());
    let (status, said) = DeviceKey::new().enter(&Browser::new(s), json!({"signup": signup})).await;
    assert_eq!((status, &said["ok"]), (400, &json!(false)));
    said["reason"].clone()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_begins_by_invite_only_and_whoever_opens_the_setup_link_owns_it() {
    let t = Test::new("acc_setup").await;
    let s = serve(by_invite(&t)).await;
    assert_eq!(refused(&s, json!({})).await, "this node signs up by invite only");
    assert_eq!(SoftPasskey::new().make(&Browser::new(&s), json!({"signup": {"name": "x"}})).await.0, 400);
    assert_eq!(Browser::new(&s).me().await, json!({"signedIn": false, "signups": "invite", "mail": false, "providers": []}));
    assert_eq!(t.one::<i64>("select count(*) from account").await, 0);

    let first = keepers::setup_link(&s.world.reads, ORIGIN).await.unwrap().unwrap();
    let second = keepers::setup_link(&s.world.reads, ORIGIN).await.unwrap().unwrap();
    assert!(second.starts_with(&format!("{ORIGIN}/account#setup=")));
    let gone = "this setup link is no longer good";
    assert_eq!(refused(&s, json!({"setup": after(&first, "#setup=")})).await, gone);
    pass(&t, 365 * DAY).await;
    let setup = after(&second, "#setup=");
    let (o, k) = (Browser::new(&s), DeviceKey::new());
    let made = k.enter(&o, json!({"signup": {"name": "priya", "setup": setup}})).await.1;
    assert_eq!((&made["ok"], &made["owner"]), (&json!(true), &json!(true)));
    let me = o.me().await;
    assert_eq!((&me["owner"], &me["admin"]), (&json!(true), &json!(true)));
    assert_eq!(refused(&s, json!({"setup": setup})).await, gone);
    assert_eq!(keepers::setup_link(&s.world.reads, ORIGIN).await.unwrap(), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_invite_lets_in_as_many_as_it_says_for_as_long_as_it_says() {
    let t = Test::new("acc_invites").await;
    let s = serve(by_invite(&t)).await;
    let (priya, _) = owner(&s).await;
    let me = priya.being().await;
    let make = async |more: Value| {
        let mut body = json!({"as": me});
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        let made = priya.ok("invite", body).await;
        assert_eq!(made["link"], format!("{ORIGIN}/account#invite={}", made["token"].as_str().unwrap()));
        made["token"].clone()
    };
    let two = make(json!({"maxUses": 2, "lasts": DAY * 1000})).await;
    let (a, k) = sign_up(&s, "a", json!({"invite": two})).await;
    // Somebody who's here already uses none.
    k.enter(&Browser::new(&s), json!({"signup": {"name": "a", "invite": two}})).await;
    // Of several who come at once, only as many get in as there is room for.
    let all = futures_util::future::join_all(
        (0..5).map(async |_| DeviceKey::new().enter(&Browser::new(&s), json!({"signup": {"name": "b", "invite": two}})).await.1["ok"] == true),
    )
    .await;
    assert_eq!(all.iter().filter(|ok| **ok).count(), 1);
    assert_eq!(refused(&s, json!({"invite": two})).await, "invite used up");
    assert_eq!(t.one::<i64>("select count(*) from account").await, 3, "nothing is left of those who were refused");

    let short = make(json!({"maxUses": 5, "lasts": 60_000})).await;
    let long = make(json!({})).await;
    pass(&t, MINUTE).await;
    assert_eq!(refused(&s, json!({"invite": short})).await, "invite expired");
    assert_eq!(priya.post("invite/about", json!({"token": long})).await.1, json!({"live": true, "to": null}));
    pass(&t, 7 * DAY - MINUTE).await;
    assert_eq!(refused(&s, json!({"invite": long})).await, "invite expired");

    let gone = make(json!({})).await;
    assert_eq!(a.post("invite/revoke", json!({"token": gone})).await, (403, said("not your invite")));
    priya.ok("invite/revoke", json!({"token": gone})).await;
    assert_eq!(refused(&s, json!({"invite": gone})).await, "invite revoked");
    assert_eq!(refused(&s, json!({"invite": "made-up"})).await, "invite unknown");
    assert_eq!(a.post("invite", json!({"as": me})).await, (403, said("you can't invite as that being")));
    assert_eq!(priya.post("invite", json!({"as": me, "maxUses": 0})).await.0, 403);
    assert_eq!(priya.post("invite", json!({"as": me, "lasts": -1})).await.0, 403);

    // By whoever runs the server, in its own database.
    let mut db = t.db.acquire().await.unwrap();
    let (_, token) = world_server::accounts::invites::mint(&mut db, None, 60.0, 1).await.unwrap();
    sign_up(&s, "friend", json!({"invite": token})).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_owner_says_who_may_invite() {
    let t = Test::new("acc_who_invites").await;
    let s = serve(by_invite(&t)).await;
    let (o, _) = owner(&s).await;
    let who = o.being().await;
    let join = async |name| sign_up(&s, name, json!({"invite": o.ok("invite", json!({"as": who})).await["token"]})).await.0;
    let (member, admin) = (join("member").await, join("admin").await);
    let of = |b: Uuid| json!({"as": b});
    let (m, a) = (member.being().await, admin.being().await);
    let members = o.ok("node/members", json!({})).await["members"].clone();
    o.ok("node/admin", json!({"account": members[2]["id"], "admin": true})).await;
    member.ok("invite", of(m)).await;
    assert_eq!(member.me().await["mayInvite"], true);
    let set = async |v: &str| o.ok("node/change", json!({"change": {"set": "invites", "value": v}})).await;
    set("admins").await;
    admin.ok("invite", of(a)).await;
    assert_eq!(member.post("invite", of(m)).await, (403, said("only the node's owner and admins make invites here")));
    set("owner").await;
    assert_eq!(admin.post("invite", of(a)).await, (403, said("only the node's owner makes invites here")));
    assert_eq!(admin.me().await["mayInvite"], false);
    o.ok("invite", of(who)).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn an_invite_to_a_place_brings_them_in_as_whoever_made_it_could() {
    let t = Test::new("acc_place_invites").await;
    let s = serve(Config { invites: Some(keepers::WhoInvites::Owner), ..by_invite(&t) }).await;
    owner(&s).await;
    let mut db = t.db.acquire().await.unwrap();
    let mut join = async |name: &str| {
        let token = world_server::accounts::invites::mint(&mut db, None, 60.0, 1).await.unwrap().1;
        sign_up(&s, name, json!({"invite": token})).await.0
    };
    let (priya, tomek) = (join("priya").await, join("tomek").await);
    let (p, m) = (priya.being().await, tomek.being().await);
    let mut live = priya.live(&s).await;
    let (pond, room) = live.community(&t, false).await;
    let frogs = live.make("create_role", json!({"place": pond, "name": "frog spotters", "rank": 10, "acts": []})).await;
    let above = live.make("create_role", json!({"place": pond, "name": "keepers", "rank": 1, "acts": ["invite", "roles"]})).await;
    let grant = |role: Option<Uuid>| json!([{"scope": pond, "role": role}]);

    // Whom the place doesn't let invite can't, whatever the server says of its own invites.
    let may_not = (403, said("you can't invite anyone there"));
    assert_eq!(tomek.post("invite", json!({"as": m, "grants": grant(None)})).await, may_not);
    assert_eq!(priya.post("invite", json!({"as": p, "grants": [{"scope": Uuid::now_v7()}]})).await, may_not);
    assert_eq!(priya.post("invite", json!({"as": p, "grants": grant(Some(room))})).await, (403, said("you can't give that role there")));

    let made = priya.ok("invite", json!({"as": p, "maxUses": 3, "grants": grant(Some(frogs))})).await;
    let token = &made["token"];
    assert_eq!(tomek.post("invite/about", json!({"token": token})).await.1, json!({"live": true, "to": "pond people"}));
    let (b, k) = (Browser::new(&s), DeviceKey::new());
    let up = k.enter(&b, json!({"signup": {"name": "newcomer", "invite": token}})).await.1;
    assert_eq!((&up["granted"], &up["refused"]), (&json!([format!("member@{pond}"), format!("{frogs}@{pond}")]), &json!([])), "{up}");
    b.live(&s).await.say(room, "hello, pond").await;

    // Somebody who's here already comes in with the account they have, as whom they say.
    let accepted = tomek.ok("invite/accept", json!({"token": token, "as": m})).await;
    assert_eq!(accepted["granted"].as_array().unwrap().len(), 2);
    tomek.live(&s).await.say(room, "me too").await;
    assert_eq!(priya.post("invite/accept", json!({"token": token, "as": m})).await.0, 400);

    // While the place's invites are paused, none works, nor does a code made in the world itself.
    let code = json!({"place": pond, "code": "frogs", "uses": 5});
    live.act("make_invite", code).await;
    let until: i64 = t.one("select server.ms(now() + interval '1 hour')").await;
    assert_eq!(tomek.post("place/invites/pause", json!({"place": pond, "until": until})).await.0, 403);
    priya.ok("place/invites/pause", json!({"place": pond, "until": until})).await;
    let paused = "invites to pond people are paused for now";
    assert_eq!(refused(&s, json!({"invite": token})).await, paused);
    let mut stranger = join("stranger").await.live(&s).await;
    assert_eq!(stranger.try_act("use_invite", json!({"code": "frogs"})).await["why"], paused);
    assert_eq!(priya.ok("place/invites", json!({"place": pond})).await["paused"], until);
    pass(&t, 3600).await;
    stranger.act("use_invite", json!({"code": "frogs"})).await;
    assert_eq!(priya.ok("place/invites", json!({"place": pond})).await["paused"], Value::Null);

    // Those who look after the place see its invites and can end them.
    let all = priya.ok("place/invites", json!({"place": pond})).await["invites"].clone();
    assert_eq!(
        (all.as_array().unwrap().len(), &all[0]["uses"], &all[0]["maxUses"], &all[0]["by"], &all[0]["to"], &all[0]["state"]),
        (1, &json!(2), &json!(3), &json!("priya"), &json!("pond people"), &json!("live"))
    );
    assert_eq!(tomek.post("place/invites", json!({"place": pond})).await.0, 403);
    assert_eq!(tomek.post("place/invite/revoke", json!({"place": pond, "id": all[0]["id"]})).await.0, 403);
    priya.ok("place/invite/revoke", json!({"place": pond, "id": all[0]["id"]})).await;
    assert_eq!(refused(&s, json!({"invite": token})).await, "invite revoked");

    // What whoever invited may no longer give by the time it's used isn't given; the account is still made.
    live.act("give_role", json!({"role": above, "person": m})).await;
    let theirs = tomek.ok("invite", json!({"as": m, "maxUses": 2, "grants": grant(Some(frogs))})).await["token"].clone();
    let up = DeviceKey::new().enter(&Browser::new(&s), json!({"signup": {"name": "one", "invite": theirs}})).await.1;
    assert_eq!(up["refused"], json!([]), "{up}");
    live.act("give_role", json!({"role": above, "person": m, "yes": false})).await;
    let up = DeviceKey::new().enter(&Browser::new(&s), json!({"signup": {"name": "two", "invite": theirs}})).await.1;
    assert_eq!((&up["ok"], &up["granted"], &up["refused"]), (&json!(true), &json!([]), &json!([format!("member@{pond}")])));
}
