#![allow(dead_code)]
//! A world with a server or several, and clients that talk to them as anybody's would.

pub mod model;

use futures_util::{SinkExt, StreamExt};
pub use serde_json::{Value, json};
use sqlx::{AssertSqlSafe, PgPool};
use std::collections::VecDeque;
use std::time::Duration;
use tokio_tungstenite::tungstenite::{self, Message, client::IntoClientRequest};
pub use uuid::Uuid;
use world_server::{Running, config::Config};

pub struct Test {
    /// As the owner of the tables, for looking behind the server and for what only makers do.
    pub db: PgPool,
    pub url: String,
    pub files: std::path::PathBuf,
}

fn with(url: &str, database: &str, user: &str) -> String {
    let (start, query) = url.split_once('?').unwrap_or((url, ""));
    let host = start.rsplit_once('@').map_or("localhost", |s| s.1).split('/').next().unwrap();
    format!("postgres://{user}@{host}/{database}?{query}")
}

impl Test {
    /// A database of its own for each test, by the test's name.
    pub async fn new(name: &str) -> Test {
        let _ = tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::from_default_env()).with_test_writer().try_init();
        let url = std::env::var("DATABASE_URL").expect("DATABASE_URL, as `db/pg env` gives it");
        let admin = PgPool::connect(&url).await.unwrap();
        let name = format!("server_test_{name}");
        let run = |sql: String| {
            let admin = admin.clone();
            async move { sqlx::raw_sql(AssertSqlSafe(sql)).execute(&admin).await }
        };
        // A test that failed may have left one, which keeps the database from being deleted.
        run(format!("select pg_drop_replication_slot(slot_name) from pg_replication_slots where database = '{name}' and not active")).await.unwrap();
        run(format!("drop database if exists {name} with (force)")).await.unwrap();
        run(format!("create database {name}")).await.unwrap();
        let owner = with(&url, &name, "postgres");
        world_server::db::migrate(&owner).await.unwrap();
        // Several tests make it at once.
        let _ = run("create role world_test login replication in role world_server".into()).await;
        let files = std::env::temp_dir().join(format!("world-server-{}-{name}", std::process::id()));
        Test { db: PgPool::connect(&owner).await.unwrap(), url: with(&url, &name, "world_test"), files }
    }

    pub fn config(&self) -> Config {
        let mut c = Config::new(&self.url);
        c.listen = "127.0.0.1:0".parse().unwrap();
        c.files = self.files.clone();
        c.dev_sign_in = true;
        // Many tests share a Postgres.
        (c.act_connections, c.read_connections, c.maker_connections, c.later_connections) = (4, 6, 2, 1);
        c
    }
    pub async fn serve(&self) -> Running {
        world_server::start(self.config()).await.unwrap()
    }

    pub async fn run(&self, sql: impl Into<String>) {
        sqlx::raw_sql(AssertSqlSafe(sql.into())).execute(&self.db).await.unwrap();
    }
    pub async fn one<T>(&self, sql: impl Into<String>) -> T
    where
        T: Send + Unpin + for<'r> sqlx::Decode<'r, sqlx::Postgres> + sqlx::Type<sqlx::Postgres>,
    {
        sqlx::query_scalar(AssertSqlSafe(sql.into())).fetch_one(&self.db).await.unwrap()
    }
    pub async fn id(&self, key: Uuid) -> i64 {
        self.one(format!("select id from thing where key = '{key}'")).await
    }

    /// Somebody new, connected.
    pub async fn person(&self, s: &Running, name: &str) -> Client {
        let who = Who::new(s, name).await;
        who.connect(s).await
    }

    /// Runs SQL as somebody who makes new sorts of things, while everything else goes on.
    pub async fn maker(&self, person: Uuid, schema: &str, sql: &str) {
        use sqlx::{ConnectOptions, Connection};
        let role: String = self.one(format!("select add_maker({}, '{schema}')::text", self.id(person).await)).await;
        let mut c = (*self.db.connect_options()).clone().username(&role).connect().await.unwrap();
        sqlx::raw_sql(AssertSqlSafe(sql.to_owned())).execute(&mut c).await.unwrap();
        c.close().await.unwrap();
    }
}

#[derive(Clone, Debug)]
pub struct Who {
    pub key: Uuid,
    pub token: String,
    pub name: String,
}

impl Who {
    pub async fn new(s: &Running, name: &str) -> Who {
        let http = reqwest::Client::new();
        let r: Value = http.post(format!("http://{}/sign-in/dev?token=true", s.addr)).json(&json!({})).send().await.unwrap().json().await.unwrap();
        let token = r["token"].as_str().unwrap().to_owned();
        let key = Uuid::now_v7();
        let r = http.post(format!("http://{}/people", s.addr)).bearer_auth(&token).json(&json!({"name": name, "key": key})).send().await.unwrap();
        assert!(r.status().is_success(), "{}", r.text().await.unwrap());
        Who { key, token, name: name.into() }
    }

    pub async fn try_connect(&self, s: &Running) -> Result<Client, tungstenite::Error> {
        let mut r = format!("ws://{}/live?as={}", s.addr, self.key).into_client_request().unwrap();
        r.headers_mut().insert("authorization", format!("Bearer {}", self.token).parse().unwrap());
        let (ws, _) = tokio_tungstenite::connect_async(r).await?;
        let mut c = Client { ws, who: self.clone(), waiting: VecDeque::new(), log: vec![], n: 0, connection: Uuid::nil() };
        let hello = c.find("hello", |m| m.get("hello").is_some()).await;
        c.connection = key(&hello["hello"]["connection"]);
        Ok(c)
    }
    pub async fn connect(&self, s: &Running) -> Client {
        self.try_connect(s).await.unwrap()
    }
}

pub fn key(v: &Value) -> Uuid {
    v.as_str().and_then(|s| s.parse().ok()).unwrap_or_else(|| panic!("{v} is no key"))
}

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

pub struct Client {
    pub ws: Ws,
    pub who: Who,
    pub connection: Uuid,
    /// Messages that came and that nobody has asked for.
    pub waiting: VecDeque<Value>,
    /// Everything that ever came.
    pub log: Vec<Value>,
    pub n: i64,
}

impl Client {
    pub fn key(&self) -> Uuid {
        self.who.key
    }

    pub async fn send(&mut self, m: Value) {
        self.ws.send(Message::text(m.to_string())).await.unwrap();
    }

    async fn read(&mut self) -> Option<Value> {
        loop {
            match self.ws.next().await? {
                Ok(Message::Text(m)) => {
                    let v: Value = serde_json::from_str(&m).unwrap();
                    self.log.push(v.clone());
                    return Some(v);
                }
                Ok(Message::Close(_)) | Err(_) => return None,
                Ok(_) => {}
            }
        }
    }

    /// The first message like this among those that came and weren't asked for, or that comes soon.
    pub async fn find(&mut self, what: &str, like: impl Fn(&Value) -> bool) -> Value {
        if let Some(n) = self.waiting.iter().position(&like) {
            return self.waiting.remove(n).unwrap();
        }
        let r = tokio::time::timeout(Duration::from_secs(10), async {
            while let Some(m) = self.read().await {
                if like(&m) {
                    return Some(m);
                }
                self.waiting.push_back(m);
            }
            None
        })
        .await;
        match r {
            Ok(Some(m)) => m,
            r => panic!("{} waited for {what} ({}), and had: {:#}", self.who.name, if r.is_ok() { "closed" } else { "too long" }, json!(self.waiting)),
        }
    }

    /// Whether the server lets go of the connection soon.
    pub async fn closed(&mut self) -> bool {
        tokio::time::timeout(Duration::from_secs(10), async { while self.read().await.is_some() {} }).await.is_ok()
    }

    pub async fn ask(&mut self, act: &str, args: Value) -> Uuid {
        let request = Uuid::now_v7();
        self.send(json!({"act": act, "args": args, "request": request})).await;
        request
    }
    pub async fn answer(&mut self, request: Uuid) -> Value {
        let r = json!(request);
        self.find("an answer", |m| m["done"] == r || m["refused"] == r).await
    }
    pub async fn try_act(&mut self, act: &str, args: Value) -> Value {
        let r = self.ask(act, args).await;
        self.answer(r).await
    }
    pub async fn act(&mut self, act: &str, args: Value) -> Value {
        let m = self.try_act(act, args.clone()).await;
        assert!(m.get("done").is_some(), "{act} {args}: {m}");
        m
    }
    /// An act that makes a thing.
    pub async fn make(&mut self, act: &str, args: Value) -> Uuid {
        key(&self.act(act, args).await["thing"])
    }
    pub async fn say(&mut self, place: Uuid, text: &str) -> Uuid {
        self.make("say", json!({"place": place, "text": text})).await
    }
    /// A community and its first channel.
    pub async fn community(&mut self, t: &Test, open: bool) -> (Uuid, Uuid) {
        let c = self.make("create_community", json!({"name": "pond people", "open": open})).await;
        let channel =
            t.one(format!("select t.key from placed p join channel c using (thing) join thing t on t.id = p.thing where p.place = {}", t.id(c).await)).await;
        (c, channel)
    }

    pub async fn begin_open(&mut self, view: &str, args: Value, have: Value) -> i64 {
        self.n += 1;
        self.send(json!({"open": self.n, "view": view, "args": args, "have": have})).await;
        self.n
    }
    pub async fn open_with(&mut self, view: &str, args: Value, have: Value) -> (i64, Value) {
        let n = self.begin_open(view, args, have).await;
        (n, self.find(view, |m| m["view"] == n).await)
    }
    pub async fn open(&mut self, view: &str, args: Value) -> (i64, Value) {
        let (n, m) = self.open_with(view, args.clone(), Value::Null).await;
        assert!(m.get("refused").is_none(), "{view} {args}: {m}");
        (n, m)
    }

    pub async fn settle_into(&mut self, mut take: impl FnMut(&Value)) {
        let all = self.settle().await;
        all.iter().for_each(&mut take);
    }

    /// Waits until the server has passed on all that happened before now.
    pub async fn settle_keeping(&mut self) {
        let r = self.ask("set_mine", json!({"key": "settle", "value": Uuid::now_v7()})).await;
        self.answer(r).await;
        self.find("shown", |m| m["shown"] == json!(r)).await;
    }

    /// Everything that comes before the server has passed on all that happened before now, and wasn't asked for.
    pub async fn settle(&mut self) -> Vec<Value> {
        let r = self.ask("set_mine", json!({"key": "settle", "value": Uuid::now_v7()})).await;
        self.answer(r).await;
        self.find("shown", |m| m["shown"] == json!(r)).await;
        self.waiting.drain(..).collect()
    }
}

pub fn row<'a>(m: &'a Value, id: impl serde::Serialize) -> &'a Value {
    let id = json!(id);
    m["rows"].as_array().unwrap().iter().find(|r| r[0] == id).map_or(&Value::Null, |r| &r[2])
}
pub fn ids(m: &Value) -> Vec<Uuid> {
    m["rows"].as_array().unwrap().iter().map(|r| key(&r[0])).collect()
}
pub fn versions(m: &Value) -> Value {
    m["rows"].as_array().unwrap().iter().map(|r| (r[0].as_str().unwrap().to_owned(), r[1].clone())).collect::<serde_json::Map<_, _>>().into()
}
