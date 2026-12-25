use crate::kit::*;
use world_server::signin::email::smtp::{Mail, Server, Smtp, Tls};

async fn begin(name: &str) -> (Test, Running, Mailpit) {
    let t = Test::new(name).await;
    let mail = Mailpit::new(&dir(name), &[]).await;
    let mut c = config(&t);
    c.signin.email.smtp = Some(format!("127.0.0.1:{}", mail.port));
    let s = serve(c).await;
    (t, s, mail)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_that_is_sent_makes_an_account_then_signs_in_and_works_once() {
    let (t, s, mail) = begin("acc_mail").await;
    let (b, address) = (Browser::new(&s), "wren@example.test");
    assert_eq!(b.me().await["mail"], true);
    let asked = b.ok("magic/request", json!({"address": " Wren@Example.TEST "})).await;
    assert_eq!(asked["said"], "If that address can get mail from us, a link is on its way.");
    let sent = &mail.sent(address).await[0];
    assert_eq!((&sent["Subject"], &sent["From"]["Address"]), (&json!("Your sign-in link"), &json!("accounts@localhost")));
    assert!(sent["Text"].as_str().unwrap().contains("Open this link to sign in. It works once, for 10 minutes."), "{sent}");
    let token = mail.token(address).await;
    let gone = (400, said("this link was used, has expired, or never existed"));

    let mut bent = token.clone();
    bent.replace_range(..1, if token.starts_with('A') { "B" } else { "A" });
    assert_eq!(b.post("magic/use", json!({"token": bent, "signup": {"name": "wren"}})).await, gone);
    let up = b.ok("magic/use", json!({"token": token, "signup": {"name": "wren"}})).await;
    assert_eq!(b.me().await["methods"][0]["address"], address);
    assert_eq!(b.post("magic/use", json!({"token": token, "signup": {"name": "wren"}})).await, gone);

    let elsewhere = Browser::new(&s);
    elsewhere.ok("magic/request", json!({"address": address})).await;
    assert_eq!(elsewhere.ok("magic/use", json!({"token": mail.token(address).await})).await["being"], up["being"]);
    b.ok("magic/request", json!({"address": address})).await;
    let late = mail.token(address).await;
    pass(&t, 10 * MINUTE).await;
    assert_eq!(b.post("magic/use", json!({"token": late})).await, gone);

    // One nobody has an account for is asked for the same way, and isn't used to make one without a name.
    b.ok("magic/request", json!({"address": "nobody@example.test"})).await;
    let token = mail.token("nobody@example.test").await;
    assert_eq!(b.post("magic/use", json!({"token": token})).await, (400, said("not recognized")));
    assert_eq!(b.post("magic/use", json!({"token": token, "signup": {"name": "x"}})).await, gone);
    assert_eq!(b.post("magic/request", json!({"address": "nobody"})).await, (400, said("That isn't an email address.")));
    let wide = b.post("magic/request", json!({"address": "a@example.test\r\nBcc: b@example.test"})).await;
    assert_eq!(wide, (400, said("That isn't an email address.")));
}

#[tokio::test(flavor = "multi_thread")]
async fn many_asks_for_one_address_send_few() {
    let (t, s, mail) = begin("acc_mail_flood").await;
    let mut answers = vec![];
    for _ in 0..8 {
        answers.push(Browser::new(&s).post("magic/request", json!({"address": "heron@example.test"})).await);
    }
    assert!(answers.iter().all(|a| *a == answers[0] && a.0 == 200), "{answers:?}");
    assert_eq!(mail.sent("heron@example.test").await.len(), 3);
    pass(&t, 5 * MINUTE).await;
    Browser::new(&s).ok("magic/request", json!({"address": "heron@example.test"})).await;
    assert_eq!(mail.sent("heron@example.test").await.len(), 4);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_to_add_an_address_is_only_for_whoever_asked() {
    let (_t, s, mail) = begin("acc_mail_link").await;
    let (a, _) = sign_up(&s, "a", json!({})).await;
    let (b, _) = sign_up(&s, "b", json!({})).await;
    let ask = async || {
        a.ok("magic/request", json!({"address": "a@example.test", "link": true})).await;
        mail.token("a@example.test").await
    };
    let token = ask().await;
    assert!(mail.sent("a@example.test").await[0]["Text"].as_str().unwrap().contains("add this address to your account"));
    assert_eq!(b.post("magic/use", json!({"token": token})).await, (403, said("this link was asked for by another account")));
    assert_eq!(a.post("magic/use", json!({"token": token})).await.0, 400, "it's gone");
    let token = ask().await;
    assert_eq!(Browser::new(&s).post("magic/use", json!({"token": token})).await.0, 401);
    a.ok("magic/use", json!({"token": ask().await})).await;
    assert_eq!(a.me().await["methods"][1]["address"], "a@example.test");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_link_that_cannot_be_sent_says_why() {
    let t = Test::new("acc_mail_none").await;
    let s = serve(config(&t)).await;
    let (o, _) = owner(&s).await;
    let b = Browser::new(&s);
    let unset = b.post("magic/request", json!({"address": "someone@example.test"})).await;
    let why = "The link couldn't be sent. This node has no mail server set up, so it can't send email.";
    assert_eq!(unset, (503, json!({"ok": false, "reason": why, "fix": "email"})));
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    o.ok("node/change", json!({"change": {"set": "smtp", "value": {"host": "127.0.0.1", "port": port, "tls": "none"}}})).await;
    let why = format!("Nothing is taking mail at 127.0.0.1:{port}. Check the host and port, and that the mail server is running.");
    assert_eq!(b.post("magic/request", json!({"address": "else@example.test"})).await.1["reason"], format!("The link couldn't be sent. {why}"));
    assert_eq!(o.post("node/smtp/test", json!({"to": "owner@example.test"})).await, (502, said(&why)));

    let mail = Mailpit::new(&dir("acc_mail_none"), &[]).await;
    o.ok("node/change", json!({"change": {"set": "smtp", "value": {"port": mail.port, "from": "hi@example.test"}}})).await;
    o.ok("node/smtp/test", json!({"to": "owner@example.test"})).await;
    assert_eq!(mail.sent("owner@example.test").await[0]["From"]["Address"], "hi@example.test");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_mail_server_is_only_trusted_with_a_certificate_for_its_name() {
    let dir = dir("smtp_tls");
    certificates(&dir);
    std::fs::write(dir.join("auth"), "sender:right-password\n").unwrap();
    let pit = async |cert: &str, needs: &str| {
        let (pem, key) = (format!("{cert}.pem"), format!("{cert}.key"));
        Mailpit::new(&dir, &["--smtp-tls-cert", &pem, "--smtp-tls-key", &key, needs, "--smtp-auth-file", "auth"]).await
    };
    let starttls = pit("here", "--smtp-require-starttls").await;
    let tls = pit("here", "--smtp-require-tls").await;
    let selfsigned = pit("self", "--smtp-require-tls").await;
    let other = pit("other", "--smtp-require-starttls").await;
    let none = Mailpit::new(&dir, &[]).await;

    let mut c = Config::new("postgres://");
    let strict = Smtp::new(&c).unwrap();
    c.ca_certs = Some(dir.join("ca.pem"));
    let trusting = Smtp::new(&c).unwrap();
    let send = async |by: &Smtp, to: &Mailpit, tls: Tls, password: &str| {
        let server =
            Server { host: "127.0.0.1".into(), port: to.port, tls, user: "sender".into(), password: password.into(), from: "node@example.test".into() };
        by.send(&server, Mail { to: "a@example.test", subject: "Over TLS", text: "Hello.\n.A line that starts with a dot." }).await
    };
    let right = "right-password";
    assert_eq!(send(&trusting, &starttls, Tls::Starttls, right).await, Ok(()));
    assert_eq!(starttls.sent("a@example.test").await[0]["Text"].as_str().unwrap().trim(), "Hello.\r\n.A line that starts with a dot.");
    assert_eq!(send(&trusting, &tls, Tls::Tls, right).await, Ok(()));
    assert_eq!(tls.sent("a@example.test").await.len(), 1);

    let untrusted = |port| {
        format!(
            "The mail server at 127.0.0.1:{port} has a certificate that no authority this node trusts vouches for (it may be self-signed), so the connection was refused. The mail server needs a certificate from a public authority, or whoever runs this node can trust its authority with CA_CERTS."
        )
    };
    assert_eq!(send(&trusting, &selfsigned, Tls::Tls, right).await, Err(untrusted(selfsigned.port)));
    assert_eq!(send(&strict, &starttls, Tls::Starttls, right).await, Err(untrusted(starttls.port)));
    assert_eq!(
        send(&trusting, &other, Tls::Starttls, right).await,
        Err("The mail server's certificate isn't for 127.0.0.1, so the connection was refused. Use the host name the certificate is for.".into())
    );
    for (to, how) in [(&starttls, Tls::Starttls), (&tls, Tls::Tls)] {
        assert_eq!(send(&trusting, to, how, "wrong-password").await, Err("The mail server refused the username or password.".into()));
    }
    let without =
        format!("The mail server at 127.0.0.1:{} doesn't offer STARTTLS. Choose \"TLS\" for port 465, or \"None\" for a server on this machine.", none.port);
    assert_eq!(send(&trusting, &none, Tls::Starttls, right).await, Err(without));
    let unsafe_ = format!("The mail server at 127.0.0.1:{} doesn't offer signing in with a password here without TLS; choose STARTTLS or TLS.", none.port);
    assert_eq!(send(&trusting, &none, Tls::None, right).await, Err(unsafe_));
    let wrong = send(&trusting, &none, Tls::Tls, right).await.unwrap_err();
    assert!(wrong.starts_with(&format!("The secure connection to 127.0.0.1:{} failed", none.port)), "{wrong}");
    for m in [&selfsigned, &other, &none] {
        assert!(m.sent("a@example.test").await.is_empty());
    }
}
