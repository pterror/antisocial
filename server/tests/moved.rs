//! What moving an app to this server turned up.

mod common;
use common::*;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicUsize, Ordering};

/// A view's next answer that has such a row.
async fn row_of(c: &mut Client, n: i64, what: &str, like: impl Fn(&Value) -> bool) -> Value {
    let m = c.find(what, |m| m["view"] == n && m["rows"].as_array().is_some_and(|r| r.iter().any(|r| like(&r[2])))).await;
    m["rows"].as_array().unwrap().iter().find(|r| like(&r[2])).unwrap()[2].clone()
}
async fn gone_from(c: &mut Client, n: i64, id: impl serde::Serialize) {
    let id = json!(id);
    c.find("that it's gone", |m| m["view"] == n && m["gone"].as_array().is_some_and(|g| g.contains(&id))).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn lists_hear_of_what_goes_and_what_happens_inside() {
    let t = Test::new("moved_lists").await;
    let s = t.serve().await;
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;

    // Threads: archived, reopened, what was said last, and gone.
    let (threads, _) = bo.open("threads", json!({"place": room})).await;
    let post = ada.make("start_thread", json!({"on": room, "name": "a post", "text": "one"})).await;
    let is = |r: &Value| r["thing"] == json!(post);
    row_of(&mut bo, threads, "the post", |r| is(r) && r["said"] == 1).await;
    let two = bo.say(post, "two").await;
    let r = row_of(&mut bo, threads, "what was said", |r| is(r) && r["said"] == 2).await;
    assert_eq!((&r["newest"], &r["newest_by"], &r["under"], &r["newest_body"]), (&json!(two), &json!(bo.key()), &json!(room), &json!("two")));
    ada.act("close_channel", json!({"channel": post})).await;
    row_of(&mut bo, threads, "that it's archived", |r| is(r) && r["closed"] == true).await;
    ada.act("close_channel", json!({"channel": post, "yes": false})).await;
    row_of(&mut bo, threads, "that it's open", |r| is(r) && r["closed"] == false).await;
    ada.act("remove", json!({"thing": post})).await;
    gone_from(&mut bo, threads, post).await;

    // Rows whose place isn't in their key.
    t.run("insert into file values ('\\xab', 3, 'image/png', 3)").await;
    let picture = ada.make("add_media", json!({"file": "ab"})).await;
    ada.act("add_emoji", json!({"place": place, "name": "frog", "picture": picture})).await;
    let frog = picture;
    let (emojis, m) = bo.open("emojis", json!({"places": [place]})).await;
    assert_eq!(ids(&m), [frog]);
    ada.act("remove", json!({"thing": frog})).await;
    gone_from(&mut bo, emojis, frog).await;
    ada.act("make_invite", json!({"place": place, "code": "x"})).await;
    let (invites, _) = ada.open("invites", json!({"place": place})).await;
    ada.act("end_invite", json!({"code": "x"})).await;
    gone_from(&mut ada, invites, "x").await;
    ada.act("add_filter", json!({"place": place, "what": "eel pie"})).await;
    let (filters, m) = ada.open("filters", json!({"place": place})).await;
    let id = m["rows"][0][2]["id"].clone();
    ada.act("no_filter", json!({"id": id})).await;
    ada.find("that the filter is gone", |m| m["view"] == filters && m["gone"].as_array().is_some_and(|g| g.len() == 1)).await;

    // Roles, whose they are, and what was done.
    let role = ada.make("create_role", json!({"place": place, "name": "helpers", "rank": 5})).await;
    let (of, m) = ada.open("roles_of", json!({"place": place, "person": bo.key()})).await;
    assert!(ids(&m).is_empty());
    let (deeds, _) = ada.open("deeds", json!({"place": place})).await;
    ada.act("give_role", json!({"role": role, "person": bo.key()})).await;
    row_of(&mut ada, of, "the role", |r| r["role"] == json!(role)).await;
    let d = row_of(&mut ada, deeds, "the deed", |r| r["did"] == "gave a role").await;
    assert_eq!((&d["thing"], &d["other"], &d["other_name"]), (&json!(bo.key()), &json!(role), &json!("helpers")));
    ada.act("give_role", json!({"role": role, "person": bo.key(), "yes": false})).await;
    gone_from(&mut ada, of, role).await;
    let eel = bo.say(room, "eel").await;
    ada.act("remove", json!({"thing": eel})).await;
    let d = row_of(&mut ada, deeds, "what was removed", |r| r["did"] == "removed" && r["place"] == json!(room)).await;
    assert_eq!(d["whose"], json!(bo.key()));

    // Something taken out of a list on another screen.
    let (list, said) = (bo.make("create_list", json!({"name": "later"})).await, ada.say(room, "keep me").await);
    bo.act("put", json!({"thing": said, "place": list, "shares": false})).await;
    bo.open("place", json!({"place": room})).await;
    let mut phone = bo.who.connect(&s).await;
    phone.act("take_out", json!({"thing": said, "place": list})).await;
    bo.find("that it isn't kept", |m| m["mine"] == json!(said) && m["marks"] == json!([])).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn notices_and_names_follow_what_a_place_is_in() {
    let t = Test::new("moved_names").await;
    let s = t.serve().await;
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let (place, room) = ada.community(&t, true).await;
    bo.act("join_in", json!({"place": place})).await;

    let (notices, _) = bo.open("notices", json!({})).await;
    bo.act("hear", json!({"place": place, "why": "in"})).await;
    let m = ada.say(room, "news").await;
    let r = row_of(&mut bo, notices, "the notice", |r| r["item"] == json!(m)).await;
    assert_eq!((&r["place"], &r["within"], &r["within_name"], &r["why"]), (&json!(room), &json!(place), &json!("pond people"), &json!("in")));
    // Also from a channel that came later, and from conversations.
    let pool = ada.make("create_channel", json!({"place": place, "name": "pool"})).await;
    let m = ada.say(pool, "deeper").await;
    row_of(&mut bo, notices, "the other notice", |r| r["item"] == json!(m)).await;
    bo.act("hear", json!({"place": bo.key(), "why": "in"})).await;
    let two = ada.make("converse", json!({"with": [bo.key()]})).await;
    let m = ada.say(two, "psst").await;
    row_of(&mut bo, notices, "the whisper", |r| r["item"] == json!(m)).await;

    // A name in the community is the name in its channels.
    let (_, m) = bo.open("place", json!({"place": room})).await;
    assert!(!m["people"].as_array().unwrap().iter().any(|p| p["place"] == json!(room)));
    bo.open("here", json!({"place": room})).await;
    ada.act("be_known_as", json!({"place": place, "name": "Captain"})).await;
    let called = |name: &'static str| {
        move |m: &Value| m.get("view").is_none() && m["people"].as_array().is_some_and(|p| p.iter().any(|p| p["place"] == json!(room) && p["name"] == name))
    };
    bo.find("the name there", called("Captain")).await;
    let (_, m) = bo.open("place", json!({"place": room})).await;
    assert!(m["people"].as_array().unwrap().iter().any(|p| p["place"] == json!(room) && p["name"] == "Captain"), "{m}");
    ada.open("here", json!({"place": room})).await;
    bo.find("the name of who is there", |m| m["here"] == json!(room) && m["join"].as_array().is_some_and(|j| j.iter().any(|j| j["name"] == "Captain"))).await;
    ada.act("be_known_as", json!({"place": place})).await;
    bo.find("the name everywhere", called("ada")).await;

    // Search by what there is besides words, and where it was.
    let link = ada.say(room, "https://example.org").await;
    let (_, m) = bo.open("search_in", json!({"places": [room, pool], "has": ["link"]})).await;
    assert_eq!((ids(&m), &row(&m, link)["place"]), (vec![link], &json!(room)));
    let (_, m) = bo.open("search", json!({"by": ada.key(), "since": "2020-01-01T00:00:00Z", "until": "2020-01-02T00:00:00Z"})).await;
    assert!(ids(&m).is_empty());
    s.stop().await;
}

fn sha(b: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(b).iter().map(|b| format!("{b:02x}")).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn an_invitation_shows_where_it_leads() {
    let t = Test::new("moved_invite").await;
    let s = t.serve().await;
    let (mut ada, mut bo) = (t.person(&s, "ada").await, t.person(&s, "bo").await);
    let (place, _) = ada.community(&t, false).await;
    let http = reqwest::Client::new();
    let (bytes, token) = (b"not really a picture", ada.who.token.clone());
    let hash = sha(bytes);
    let declare = async || -> Value {
        let r = http.post(format!("http://{}/files", s.addr)).bearer_auth(&token).json(&json!({"hash": hash, "size": bytes.len(), "type": "image/png"}));
        r.send().await.unwrap().json().await.unwrap()
    };
    assert_eq!(declare().await["arrived"], 0);
    let r = http.patch(format!("http://{}/files/{hash}", s.addr)).bearer_auth(&token).header("upload-offset", "0").body(bytes.to_vec()).send().await.unwrap();
    assert_eq!(r.status(), 204);
    // The bytes are there, and the database has forgotten them.
    t.run("delete from file").await;
    assert_eq!(declare().await["arrived"], bytes.len());
    assert_eq!(t.one::<i64>("select arrived from file").await, bytes.len() as i64);

    let picture = ada.make("add_media", json!({"file": hash})).await;
    ada.act("set_picture", json!({"thing": place, "picture": picture, "use": "icon"})).await;
    ada.act("make_invite", json!({"place": place, "code": "x"})).await;
    let (n, m) = bo.open("invite", json!({"code": "x"})).await;
    let r = row(&m, place);
    assert_eq!(
        (&r["name"], &r["actor_name"], &r["pictures"][0]["picture"], &r["mine"]),
        (&json!("pond people"), &json!("ada"), &json!(picture), &json!(false))
    );
    let token = bo.who.token.clone();
    let look = async |by: &str| http.get(format!("http://{}/media/{picture}{by}", s.addr)).bearer_auth(&token).send().await.unwrap().status().as_u16();
    assert_eq!((look("").await, look("?invite=y").await, look("?invite=x").await), (404, 404, 200));
    ada.act("end_invite", json!({"code": "x"})).await;
    gone_from(&mut bo, n, place).await;
    s.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn the_pages_come_with_what_browsers_should_mind() {
    let t = Test::new("moved_pages").await;
    let dir = t.files.with_extension("pages");
    let outside = t.files.with_extension("outside");
    std::fs::create_dir_all(dir.join("fonts")).unwrap();
    for (name, what) in [("index.html", "<p>hi"), ("app.1x5h2k9.js", "1"), ("sw.js", "2"), (".secret", "3")] {
        std::fs::write(dir.join(name), what).unwrap();
    }
    std::fs::write(&outside, "4").unwrap();
    let mut config = t.config();
    config.pages = Some(dir.clone());
    let s = world_server::start(config).await.unwrap();
    let get = async |path: &str| {
        // As it's written, where a client library would tidy it.
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let mut c = tokio::net::TcpStream::connect(s.addr).await.unwrap();
        c.write_all(format!("GET {path} HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n").as_bytes()).await.unwrap();
        let mut all = String::new();
        c.read_to_string(&mut all).await.unwrap();
        all.to_lowercase()
    };
    for path in ["/", "/https/example.org/a", "/about:keys", "/account/node/people"] {
        let r = get(path).await;
        assert!(r.starts_with("http/1.1 200") && r.ends_with("<p>hi"), "{path}: {r}");
        assert!(r.contains("content-type: text/html") && r.contains("x-content-type-options: nosniff"), "{path}: {r}");
        for h in ["cache-control: no-store", "x-frame-options: deny", "content-security-policy: frame-ancestors 'none'", "referrer-policy: no-referrer"] {
            assert_eq!(r.contains(h), path.starts_with("/account"), "{path}: {r}");
        }
    }
    assert!(get("/app.1x5h2k9.js").await.contains("immutable"));
    assert!(get("/sw.js").await.contains("cache-control: no-cache"));
    let outside = outside.file_name().unwrap().to_str().unwrap().to_owned();
    for path in [
        "/nothing".to_owned(),
        "/.secret".into(),
        "/fonts".into(),
        format!("/../{outside}"),
        format!("/%2e%2e/{outside}"),
        format!("/fonts/../../{outside}"),
        format!("/{}", dir.join("sw.js").display()),
    ] {
        assert!(get(&path).await.starts_with("http/1.1 404"), "{path}");
    }
    assert!(get("/me").await.ends_with("null"));
    s.stop().await;
}

/// A site on this machine, which nothing but these tests may be shown.
async fn site(asked: &'static AtomicUsize) -> SocketAddr {
    use axum::body::Body;
    use axum::extract::Path;
    use axum::http::header::CONTENT_TYPE;
    use axum::response::{Html, Redirect};
    use axum::routing::get;
    use futures_util::StreamExt;
    let page =
        "<title>no</title><meta property=og:title content='Pond &amp; co'><meta name=description content='Frogs.'><meta property=og:image content='/x.png'>";
    let app = axum::Router::new()
        .route(
            "/page",
            get(move || async move {
                asked.fetch_add(1, Ordering::SeqCst);
                Html(page)
            }),
        )
        .route("/x.png", get(|| async { ([(CONTENT_TYPE, "image/png")], "png") }))
        .route("/svg", get(|| async { Html("<meta property=og:image content='/x.svg'>") }))
        .route("/x.svg", get(|| async { ([(CONTENT_TYPE, "image/svg+xml")], "<svg/>") }))
        .route("/large", get(|| async { Html("<meta property=og:image content='/large.png'>") }))
        .route("/large.png", get(|| async { ([(CONTENT_TYPE, "image/png")], vec![0u8; 5000]) }))
        .route(
            "/endless",
            get(|| async {
                let more = futures_util::stream::repeat_with(|| Ok::<_, std::io::Error>("<p>more and more of this page"));
                ([(CONTENT_TYPE, "text/html")], Body::from_stream(futures_util::stream::iter([Ok("<title>endless</title>")]).chain(more)))
            }),
        )
        .route(
            "/slow",
            get(|| async {
                tokio::time::sleep(std::time::Duration::from_secs(20)).await;
                ""
            }),
        )
        .route("/text", get(|| async { "words" }))
        .route("/to/{*to}", get(|Path(to): Path<String>| async move { Redirect::to(&to) }))
        .route("/around", get(|| async { Redirect::to("/around") }));
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, app).await });
    addr
}

#[tokio::test(flavor = "multi_thread")]
async fn links_are_shown_without_reaching_into_this_network() {
    static ASKED: AtomicUsize = AtomicUsize::new(0);
    static PRIVATE: AtomicUsize = AtomicUsize::new(0);
    let t = Test::new("moved_preview").await;
    let (open, private) = (site(&ASKED).await, site(&PRIVATE).await);
    // Only a server that lets anybody be anybody can be told to reach into this network, for tests.
    let mut config = t.config();
    config.preview_anyway = vec![open];
    config.dev_sign_in = false;
    assert!(world_server::start(config).await.err().unwrap().to_string().contains("--dev-sign-in"));
    let mut config = t.config();
    config.preview_anyway = vec![open];
    (config.preview_time, config.preview_picture, config.preview_page) = (std::time::Duration::from_millis(1500), 4000, 4000);
    let s = world_server::start(config).await.unwrap();
    let ada = t.person(&s, "ada").await;
    let http = reqwest::Client::new();
    let ask = async |path: &str, url: String| {
        let url = reqwest::Url::parse_with_params(&format!("http://{}{path}", s.addr), [("url", url)]).unwrap();
        http.get(url).bearer_auth(&ada.who.token).send().await.unwrap()
    };

    let r = http.get(format!("http://{}/preview?url=http://{open}/page", s.addr)).send().await.unwrap();
    assert_eq!((r.status().as_u16(), ASKED.load(Ordering::SeqCst)), (401, 0));

    let want = json!({"url": format!("http://{open}/page"), "title": "Pond & co", "description": "Frogs.", "site": "127.0.0.1", "picture": true});
    let (a, b) = tokio::join!(ask("/preview", format!("http://{open}/page")), ask("/preview", format!("http://{open}/page")));
    assert_eq!((a.json::<Value>().await.unwrap(), b.json::<Value>().await.unwrap()), (want.clone(), want.clone()));
    let r = ask("/preview/picture", format!("http://{open}/page")).await;
    assert_eq!(
        (r.status().as_u16(), r.headers()["content-type"].to_str().unwrap(), r.headers()["x-content-type-options"].to_str().unwrap()),
        (200, "image/png", "nosniff")
    );
    assert_eq!(ASKED.load(Ordering::SeqCst), 1, "once for all of them");
    let r: Value = ask("/preview", format!("http://{open}/to//page")).await.json().await.unwrap();
    assert_eq!(r, want, "after a redirect");
    let r: Value = ask("/preview", format!("http://{open}/endless")).await.json().await.unwrap();
    assert_eq!(r["title"], "endless", "of a page without an end, the start");

    let port = private.port();
    let kept_out = [
        format!("http://{private}/page"),
        "http://localhost/page".into(),
        format!("http://2130706433:{port}/page"),
        format!("http://0x7f.1:{port}/page"),
        format!("http://[::ffff:127.0.0.1]:{port}/page"),
        "http://169.254.169.254/latest/meta-data".into(),
        format!("http://{open}/to/http://{private}/page"),
        format!("http://{open}/to/http://localhost/page"),
    ];
    for url in kept_out {
        let r = ask("/preview", url.clone()).await;
        assert_eq!(r.status(), 422, "{url}");
        let r: Value = r.json().await.unwrap();
        assert_eq!(r["refused"]["why"], "that address isn't on the public internet", "{url}");
    }
    for (path, url) in [
        ("", format!("http://localhost:{port}/page")),
        ("", format!("http://{open}/to/file:///etc/passwd")),
        ("", format!("http://a:b@{open}/page")),
        ("", "file:///etc/passwd".into()),
        ("", "nonsense".into()),
        ("", format!("http://{open}/around")),
        ("", format!("http://{open}/text")),
        ("", format!("http://{open}/missing")),
        ("/picture", format!("http://{open}/svg")),
        ("/picture", format!("http://{open}/large")),
        ("/picture", format!("http://{open}/endless")),
    ] {
        assert_eq!(ask(&format!("/preview{path}"), url.clone()).await.status(), 422, "{url}");
    }
    assert_eq!(PRIVATE.load(Ordering::SeqCst), 0, "nothing else on this machine was reached");
    let started = std::time::Instant::now();
    assert_eq!(ask("/preview", format!("http://{open}/slow")).await.status(), 422);
    assert!(started.elapsed() < std::time::Duration::from_secs(10));
    s.stop().await;
}
