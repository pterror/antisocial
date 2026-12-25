//! Browsers, authenticators and the servers accounts lean on, as the tests need them.

pub use crate::common::*;
use base64::Engine;
pub use base64::prelude::BASE64_URL_SAFE_NO_PAD as B64;
use p256::ecdsa::signature::Signer;
use p256::ecdsa::{Signature, SigningKey};
use p256::elliptic_curve::Generate;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;
pub use url::Url;
pub use world_server::config::Config;
pub use world_server::{Running, accounts::keepers};

/// Where people would reach the server. Nothing listens there: a `Browser` goes to where the server does.
pub const ORIGIN: &str = "http://localhost:4999";
pub const MINUTE: i64 = 60;
pub const DAY: i64 = 86400;

pub fn config(t: &Test) -> Config {
    Config {
        origin: Some(ORIGIN.into()),
        trust_proxy: true,
        accounts_pepper: Some("pepper".into()),
        signups: Some(keepers::Signups::Open),
        dev_sign_in: false,
        ..t.config()
    }
}
pub async fn serve(c: Config) -> Running {
    world_server::start(c).await.unwrap()
}

/// As if this many seconds had gone by for everything the server keeps of accounts.
pub async fn pass(t: &Test, seconds: i64) {
    let sql: String = t
        .one(format!(
            "select string_agg(sql, ';') from (select format('update server.%I set %s', table_name, string_agg(format('%1$I = %1$I - interval ''{seconds} s''', column_name), ', ')) sql
             from information_schema.columns where table_schema = 'server' and data_type = 'timestamp with time zone' group by table_name) x"
        ))
        .await;
    t.run(sql).await;
}

pub struct Answer {
    pub status: u16,
    pub headers: reqwest::header::HeaderMap,
    pub text: String,
}
impl Answer {
    pub fn json(&self) -> Value {
        serde_json::from_str(&self.text).unwrap_or_else(|_| panic!("{} {}", self.status, self.text))
    }
    pub fn to(&self) -> String {
        self.headers.get("location").map(|l| l.to_str().unwrap().to_owned()).unwrap_or_else(|| panic!("{} {}", self.status, self.text))
    }
}

/// A browser of its own: its cookies, and an address nobody else has.
pub struct Browser {
    http: reqwest::Client,
    at: String,
    from: String,
    pub origin: Option<String>,
    pub bearer: Option<String>,
    /// By name, with the path each is for.
    pub cookies: Mutex<BTreeMap<String, (String, String)>>,
}

impl Browser {
    pub fn new(s: &Running) -> Browser {
        static N: AtomicU32 = AtomicU32::new(1);
        let n = N.fetch_add(1, Ordering::Relaxed);
        Browser {
            http: reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap(),
            at: format!("http://{}", s.addr),
            from: format!("10.{}.{}.{}", n >> 16 & 255, n >> 8 & 255, n & 255),
            origin: Some(ORIGIN.into()),
            bearer: None,
            cookies: Default::default(),
        }
    }
    /// The same browser, going to another server.
    pub fn at(b: &Browser, s: &Running) -> Browser {
        Browser { from: b.from.clone(), cookies: Mutex::new(b.cookies.lock().unwrap().clone()), ..Browser::new(s) }
    }
    /// A program with a token, which says of no page that it's from there.
    pub fn program(s: &Running, token: &Value) -> Browser {
        Browser { bearer: Some(token.as_str().unwrap().into()), origin: None, ..Browser::new(s) }
    }

    pub async fn send(&self, method: &str, path: &str, headers: &[(&str, &str)], body: String) -> Answer {
        let path = path.strip_prefix(ORIGIN).unwrap_or(path);
        let mut r = self.http.request(method.parse().unwrap(), format!("{}{path}", self.at)).header("x-forwarded-for", format!("192.0.2.1, {}", self.from));
        let cookies: Vec<String> = self.cookies.lock().unwrap().iter().filter(|c| path.starts_with(&c.1.1)).map(|(k, v)| format!("{k}={}", v.0)).collect();
        if !cookies.is_empty() {
            r = r.header("cookie", cookies.join("; "));
        }
        if let Some(b) = &self.bearer {
            r = r.bearer_auth(b);
        }
        if let (Some(o), "POST") = (&self.origin, method) {
            r = r.header("origin", o);
        }
        for (k, v) in headers {
            r = r.header(*k, *v);
        }
        let r = r.body(body).send().await.unwrap();
        for c in r.headers().get_all("set-cookie") {
            let parts: Vec<&str> = c.to_str().unwrap().split("; ").collect();
            let (k, v) = parts[0].split_once('=').unwrap();
            assert!(parts.contains(&"HttpOnly") && parts.contains(&"SameSite=Lax"), "{parts:?}");
            let path = parts.iter().find_map(|p| p.strip_prefix("Path=")).unwrap();
            let mut jar = self.cookies.lock().unwrap();
            if parts.contains(&"Max-Age=0") {
                jar.remove(k);
            } else {
                jar.insert(k.into(), (v.into(), path.into()));
            }
        }
        Answer { status: r.status().as_u16(), headers: r.headers().clone(), text: r.text().await.unwrap() }
    }
    pub async fn get(&self, path: &str) -> Answer {
        self.send("GET", path, &[], String::new()).await
    }
    pub async fn post(&self, path: &str, body: Value) -> (u16, Value) {
        let a = self.send("POST", &format!("/account/api/{path}"), &[("content-type", "application/json")], body.to_string()).await;
        (a.status, a.json())
    }
    /// Posts what has to go well.
    pub async fn ok(&self, path: &str, body: Value) -> Value {
        let (status, said) = self.post(path, body.clone()).await;
        assert_eq!((status, &said["ok"]), (200, &json!(true)), "{path} {body}: {said}");
        said
    }
    pub async fn me(&self) -> Value {
        self.get("/account/api/me").await.json()
    }
    pub async fn signed_in(&self) -> bool {
        self.me().await["signedIn"] == true
    }
    pub async fn being(&self) -> Uuid {
        key(&self.me().await["beings"][0])
    }
    pub fn session(&self) -> String {
        self.cookies.lock().unwrap()["session"].0.clone()
    }
    /// Connected, as the page would be.
    pub async fn live(&self, s: &Running) -> Client {
        let me = self.me().await;
        Who { key: key(&me["beings"][0]), token: self.session(), name: me["names"][0].as_str().unwrap().into() }.connect(s).await
    }
}

pub fn said(reason: &str) -> Value {
    json!({"ok": false, "reason": reason})
}

pub struct DeviceKey(SigningKey);
impl DeviceKey {
    pub fn new() -> DeviceKey {
        DeviceKey(SigningKey::generate())
    }
    pub fn public(&self) -> Value {
        let p = self.0.verifying_key().to_sec1_point(false);
        json!({"kty": "EC", "crv": "P-256", "x": B64.encode(p.x().unwrap()), "y": B64.encode(p.y().unwrap()), "ext": true, "key_ops": ["verify"]})
    }
    pub fn sign(&self, origin: &str, challenge: &str) -> String {
        let s: Signature = self.0.sign(format!("antisocial device key v1\n{origin}\n{challenge}").as_bytes());
        B64.encode(s.to_bytes())
    }
    /// Proves it to the server, for whatever `more` asks.
    pub async fn enter(&self, b: &Browser, more: Value) -> (u16, Value) {
        let challenge = challenge(b).await;
        let mut body = json!({"publicKey": self.public(), "challenge": challenge, "signature": self.sign(ORIGIN, &challenge)});
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        b.post("device-key", body).await
    }
}
pub async fn challenge(b: &Browser) -> String {
    b.post("device-key/challenge", json!({})).await.1["challenge"].as_str().unwrap().into()
}

/// Somebody new, signed up by a device key.
pub async fn sign_up(s: &Running, name: &str, more: Value) -> (Browser, DeviceKey) {
    let (b, k) = (Browser::new(s), DeviceKey::new());
    let mut signup = json!({"name": name});
    signup.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    let (_, a) = k.enter(&b, json!({"signup": signup})).await;
    assert_eq!(a["ok"], true, "{a}");
    (b, k)
}
pub async fn owner(s: &Running) -> (Browser, DeviceKey) {
    let link = keepers::setup_link(&s.world.reads, ORIGIN).await.unwrap().unwrap();
    sign_up(s, "owner", json!({"setup": after(&link, "#setup=")})).await
}
pub fn after(s: &str, mark: &str) -> String {
    s.split_once(mark).unwrap_or_else(|| panic!("{s} has no {mark}")).1.split_whitespace().next().unwrap().to_owned()
}

/// An authenticator in software: a P-256 key that answers as one would (WebAuthn Level 3 §6.1), with no attestation,
/// and somebody there who it knows.
pub struct SoftPasskey {
    key: SigningKey,
    pub id: Vec<u8>,
    pub origin: String,
    pub counter: Mutex<u32>,
    user: Mutex<Value>,
}

const PRESENT: u8 = 0x01;
const VERIFIED: u8 = 0x04;
const ATTESTED: u8 = 0x40;

impl SoftPasskey {
    pub fn new() -> SoftPasskey {
        SoftPasskey {
            key: SigningKey::generate(),
            id: Uuid::new_v4().as_bytes().to_vec(),
            origin: ORIGIN.into(),
            counter: Mutex::new(0),
            user: Default::default(),
        }
    }

    fn client_data(&self, kind: &str, challenge: &Value) -> String {
        json!({"type": kind, "challenge": challenge, "origin": self.origin, "crossOrigin": false}).to_string()
    }
    fn about(&self, rp: &Value, flags: u8) -> Vec<u8> {
        let mut a = Sha256::digest(rp.as_str().unwrap()).to_vec();
        a.push(flags);
        a.extend(self.counter.lock().unwrap().to_be_bytes());
        a
    }

    pub fn register(&self, o: &Value) -> Value {
        *self.user.lock().unwrap() = o["user"]["id"].clone();
        let p = self.key.verifying_key().to_sec1_point(false);
        let mut data = self.about(&o["rp"]["id"], PRESENT | VERIFIED | ATTESTED);
        data.extend([0; 16]);
        data.extend((self.id.len() as u16).to_be_bytes());
        data.extend(&self.id);
        // CBOR: {1: 2, 3: -7, -1: 1, -2: x, -3: y}, an ES256 key as COSE has it.
        data.extend([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]);
        data.extend(&p.x().unwrap()[..]);
        data.extend([0x22, 0x58, 0x20]);
        data.extend(&p.y().unwrap()[..]);
        // CBOR: {"fmt": "none", "attStmt": {}, "authData": data}.
        let mut object = b"\xa3\x63fmt\x64none\x67attStmt\xa0\x68authData\x58".to_vec();
        object.push(u8::try_from(data.len()).unwrap());
        object.extend(data);
        json!({
            "id": B64.encode(&self.id), "rawId": B64.encode(&self.id), "type": "public-key", "clientExtensionResults": {}, "authenticatorAttachment": "platform",
            "response": {"clientDataJSON": B64.encode(self.client_data("webauthn.create", &o["challenge"])), "attestationObject": B64.encode(object), "transports": ["internal"]},
        })
    }

    pub fn answer(&self, o: &Value) -> Value {
        *self.counter.lock().unwrap() += 1;
        let data = self.about(&o["rpId"], PRESENT | VERIFIED);
        let client = self.client_data("webauthn.get", &o["challenge"]);
        let s: Signature = self.key.sign(&[&data[..], &Sha256::digest(&client)[..]].concat());
        json!({
            "id": B64.encode(&self.id), "rawId": B64.encode(&self.id), "type": "public-key", "clientExtensionResults": {}, "authenticatorAttachment": "platform",
            "response": {"clientDataJSON": B64.encode(client), "authenticatorData": B64.encode(data), "signature": B64.encode(s.to_der()), "userHandle": *self.user.lock().unwrap()},
        })
    }

    pub async fn make(&self, b: &Browser, more: Value) -> (u16, Value) {
        let o = b.post("passkey/register-options", json!({"name": "somebody"})).await.1;
        let mut body = json!({"response": self.register(&o)});
        body.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        b.post("passkey/register", body).await
    }
    pub async fn sign_in(&self, b: &Browser) -> (u16, Value) {
        let o = b.post("passkey/options", json!({})).await.1;
        b.post("passkey", json!({"response": self.answer(&o)})).await
    }
}

/// A program that runs until the test is over.
pub struct Program(Child);
impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

pub fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("world-accounts-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port()
}
async fn up(url: &str) {
    for _ in 0..200 {
        if reqwest::get(url).await.is_ok_and(|r| r.status().is_success()) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("nothing came up at {url}");
}
fn begin(dir: &Path, program: &str, args: &[&str]) -> Program {
    Program(Command::new(program).args(args).current_dir(dir).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap_or_else(|e| panic!("{program}: {e}")))
}

/// A mail server that keeps what it's sent.
pub struct Mailpit {
    pub port: u16,
    web: String,
    _runs: Program,
}
impl Mailpit {
    pub async fn new(dir: &Path, flags: &[&str]) -> Mailpit {
        let (port, web) = (free_port(), format!("127.0.0.1:{}", free_port()));
        let smtp = format!("127.0.0.1:{port}");
        let args = [&["--smtp", &smtp, "--listen", &web, "--disable-version-check"], flags].concat();
        let runs = begin(dir, "mailpit", &args);
        let web = format!("http://{web}");
        up(&format!("{web}/api/v1/messages")).await;
        Mailpit { port, web, _runs: runs }
    }
    /// What was sent to an address, the newest first.
    pub async fn sent(&self, to: &str) -> Vec<Value> {
        let get = async |path: String| -> Value { reqwest::get(format!("{}{path}", self.web)).await.unwrap().json().await.unwrap() };
        let mut found = vec![];
        for m in get("/api/v1/messages?limit=500".into()).await["messages"].as_array().unwrap() {
            if m["To"].as_array().unwrap().iter().any(|t| t["Address"] == to) {
                found.push(get(format!("/api/v1/message/{}", m["ID"].as_str().unwrap())).await);
            }
        }
        found
    }
    /// The token in the newest link sent there.
    pub async fn token(&self, to: &str) -> String {
        let sent = self.sent(to).await;
        after(sent.first().unwrap_or_else(|| panic!("nothing came for {to}"))["Text"].as_str().unwrap(), "/account/magic#")
    }
}

/// An OpenID provider, with people u0 to u9@example.test, whose password is "password".
pub struct Dex {
    pub issuer: String,
    _runs: Program,
}
impl Dex {
    pub async fn new(name: &str) -> Dex {
        let (dir, port) = (dir(name), free_port());
        let issuer = format!("http://127.0.0.1:{port}/dex");
        // Dex's documented example hash of "password".
        let hash = "$2a$10$2b2cU8CPhOTaGrs1HRQuAueS7JTT5ZHsHSzYiFPm1leZck7Mc8T4W";
        let people: Vec<Value> =
            (0..10).map(|n| json!({"email": format!("u{n}@example.test"), "hash": hash, "username": format!("u{n}"), "userID": format!("id-{n}")})).collect();
        // JSON is YAML.
        let config = json!({
            "issuer": issuer, "storage": {"type": "memory"}, "web": {"http": format!("127.0.0.1:{port}")}, "oauth2": {"skipApprovalScreen": true},
            "enablePasswordDB": true, "staticPasswords": people,
            "staticClients": [{"id": "node", "secret": "dex-test-secret", "name": "node", "redirectURIs": [format!("{ORIGIN}/account/oidc/callback/dex")]}],
        });
        std::fs::write(dir.join("dex.yaml"), config.to_string()).unwrap();
        let runs = begin(&dir, "dex", &["serve", "dex.yaml"]);
        up(&format!("{issuer}/.well-known/openid-configuration")).await;
        Dex { issuer, _runs: runs }
    }
    pub fn as_provider(&self) -> Value {
        json!({"id": "dex", "name": "Dex", "issuer": self.issuer, "clientId": "node", "clientSecret": "dex-test-secret", "scopes": ["openid", "email"]})
    }

    /// What somebody does there from when they're sent, until they're sent back; that address.
    pub async fn sign_in(&self, start: &str, user: u32) -> String {
        let http = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap();
        let mut url = Url::parse(start).unwrap();
        for _ in 0..10 {
            let mut r = http.get(url.clone()).send().await.unwrap();
            if !r.headers().contains_key("location") {
                let form = format!("login=u{user}%40example.test&password=password");
                r = http.post(url.clone()).header("content-type", "application/x-www-form-urlencoded").body(form).send().await.unwrap();
            }
            let to = r.headers().get("location").expect("Dex takes the password").to_str().unwrap();
            url = url.join(to).unwrap();
            if url.as_str().starts_with(ORIGIN) {
                return url.into();
            }
        }
        panic!("too many redirects at Dex");
    }
    /// There and back; where the browser is then sent.
    pub async fn trip(&self, b: &Browser, user: u32, query: &str) -> String {
        let start = b.get(&format!("/account/oidc/start/dex{query}")).await.to();
        if !start.starts_with("http") {
            return start;
        }
        b.get(&self.sign_in(&start, user).await).await.to()
    }
}

/// What servers of one world tell each other by.
pub async fn nats() -> (Program, String) {
    let port = free_port();
    let runs = begin(&dir("nats"), "nats-server", &["-a", "127.0.0.1", "-p", &port.to_string()]);
    for _ in 0..200 {
        if tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    (runs, format!("nats://127.0.0.1:{port}"))
}

/// Certificates made for this run: an authority, one from it for this machine and one for another name, and one that
/// signed itself.
pub fn certificates(dir: &Path) {
    let openssl = |args: &[&str]| {
        let r = Command::new("openssl").args(args).current_dir(dir).output().unwrap();
        assert!(r.status.success(), "openssl {args:?}: {}", String::from_utf8_lossy(&r.stderr));
    };
    let key = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"];
    let own = ["req", "-x509", "-days", "1"];
    openssl(
        &[
            &own[..],
            &key,
            &[
                "-subj",
                "/CN=Test authority",
                "-addext",
                "basicConstraints=critical,CA:TRUE",
                "-addext",
                "keyUsage=critical,keyCertSign",
                "-keyout",
                "ca.key",
                "-out",
                "ca.pem",
            ],
        ]
        .concat(),
    );
    openssl(&[&own[..], &key, &["-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", "self.key", "-out", "self.pem"]].concat());
    for (name, of) in [("here", "IP:127.0.0.1"), ("other", "DNS:mail.example.test")] {
        let (k, csr, ext, pem) = (format!("{name}.key"), format!("{name}.csr"), format!("{name}.ext"), format!("{name}.pem"));
        openssl(&[&["req"], &key[..], &["-subj", &format!("/CN={name}"), "-keyout", &k, "-out", &csr]].concat());
        std::fs::write(dir.join(&ext), format!("subjectAltName={of}\nextendedKeyUsage=serverAuth\n")).unwrap();
        openssl(&["x509", "-req", "-in", &csr, "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "1", "-extfile", &ext, "-out", &pem]);
    }
}
