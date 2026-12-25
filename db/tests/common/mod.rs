#![allow(dead_code)]
//! A world to test in, and short ways to act in it and ask it things.

pub use serde_json::{Value, json};
use sqlx::postgres::{PgConnectOptions, PgPool};
use sqlx::{AssertSqlSafe, ConnectOptions, PgConnection, Row};

pub struct World {
    pub db: PgPool,
}

/// What a query is asked with.
pub enum Arg {
    Id(i64),
    Ids(Vec<i64>),
    Text(&'static str),
    Texts(Vec<&'static str>),
    NoId,
    NoText,
    NoTexts,
    Time(&'static str),
    NoTime,
    Count(i32),
    Yes(bool),
    Real(f64),
    NoReal,
}
pub use Arg::*;

impl World {
    pub fn new(db: PgPool) -> Self {
        World { db }
    }

    pub async fn person(&self, name: &str) -> i64 {
        sqlx::query_scalar("select create_person($1, $1)")
            .bind(name)
            .fetch_one(&self.db)
            .await
            .unwrap()
    }

    /// Acts as someone, giving the answer or the code of the refusal.
    pub async fn try_act(&self, who: i64, act: &str, args: Value) -> Result<Value, String> {
        sqlx::query_scalar::<_, Option<Value>>("select perform_as($1, $2, $3)")
            .bind(who)
            .bind(act)
            .bind(args)
            .fetch_one(&self.db)
            .await
            .map(|v| v.unwrap_or(Value::Null))
            .map_err(code)
    }

    pub async fn act(&self, who: i64, act: &str, args: Value) -> Value {
        self.try_act(who, act, args.clone())
            .await
            .unwrap_or_else(|e| panic!("{act} {args}: {e}"))
    }

    /// An act that makes a thing, giving its id.
    pub async fn make(&self, who: i64, act: &str, args: Value) -> i64 {
        self.act(who, act, args).await.as_i64().unwrap()
    }

    pub async fn say(&self, who: i64, place: i64, text: &str) -> i64 {
        self.make(who, "say", json!({"place": place, "text": text}))
            .await
    }

    /// Everything that's left of a copy, one portion after another.
    pub async fn finish_copying(&self) {
        while self
            .one("select to_jsonb(exists (select 1 from later where heard ? 'copying' and at <= now()))")
            .await
            == json!(true)
        {
            self.run("select run_later()").await;
            // One that failed is tried again in a minute. Here it says why.
            self.run("select go_on_copying((heard ->> 'copying')::bigint, 'infinity') from later where heard ? 'tries'").await;
        }
    }

    /// The rows of one of `queries/`.
    pub async fn ask(&self, query: &str, mut args: Vec<Arg>) -> Vec<Value> {
        // Searches, for the newest unless a ranking is given.
        if args.len() == 10 && query.contains("$12") {
            args.extend([NoText, NoId]);
        }
        // And lists of what's in a place, whatever it has.
        if query == world_db::queries::PLACE && args.len() == 4
            || query == world_db::queries::FEED && args.len() == 4
            || query == world_db::queries::FEED_OF && args.len() == 5
        {
            args.push(NoTexts);
        }
        if query == world_db::queries::PLACE && args.len() == 5
            || query == world_db::queries::PLACE_FROM && args.len() == 4
        {
            args.push(Yes(false));
        } else if query == world_db::queries::RANKED && args.len() == 7 {
            args.push(Count(1000));
        } else if query == world_db::queries::PAGES && args.len() == 5 {
            args.push(Yes(false));
        } else if (query == world_db::queries::SEARCH || query == world_db::queries::SEARCH_IN)
            && args.len() == 12
        {
            args.push(Count(0));
        }
        let sql = format!("select to_jsonb(q) from ({}) q", query.trim());
        let mut q = sqlx::query_scalar::<_, Value>(AssertSqlSafe(sql));
        for a in args {
            q = match a {
                Id(v) => q.bind(v),
                Ids(v) => q.bind(v),
                Text(v) => q.bind(v),
                Texts(v) => q.bind(v),
                Time(v) => q.bind(
                    v.parse::<sqlx::types::chrono::DateTime<sqlx::types::chrono::Utc>>()
                        .unwrap(),
                ),
                NoId => q.bind(None::<i64>),
                NoText => q.bind(None::<String>),
                NoTexts => q.bind(None::<Vec<String>>),
                NoTime => q.bind(None::<sqlx::types::chrono::DateTime<sqlx::types::chrono::Utc>>),
                Count(v) => q.bind(v),
                Yes(v) => q.bind(v),
                Real(v) => q.bind(v),
                NoReal => q.bind(None::<f64>),
            };
        }
        q.fetch_all(&self.db).await.unwrap()
    }

    pub async fn may(&self, who: impl Into<Option<i64>>, act: &str, thing: i64) -> bool {
        sqlx::query_scalar("select can($1, $2, $3)")
            .bind(who.into())
            .bind(act)
            .bind(thing)
            .fetch_one(&self.db)
            .await
            .unwrap()
    }

    /// One value from plain SQL, for looking behind the queries.
    pub async fn one(&self, sql: impl Into<String>) -> Value {
        let row = sqlx::query(AssertSqlSafe(format!(
            "select to_jsonb(x) from ({}) x(x)",
            sql.into()
        )))
        .fetch_one(&self.db)
        .await
        .unwrap();
        row.get::<Option<Value>, _>(0).unwrap_or(Value::Null)
    }

    pub async fn run(&self, sql: impl Into<String>) {
        sqlx::raw_sql(AssertSqlSafe(sql.into()))
            .execute(&self.db)
            .await
            .unwrap();
    }

    /// A thing with nothing said of it yet.
    pub async fn thing(&self, author: i64) -> i64 {
        sqlx::query_scalar("insert into thing (author) values ($1) returning id")
            .bind(author)
            .fetch_one(&self.db)
            .await
            .unwrap()
    }

    /// The first channel of a new community.
    pub async fn community(&self, owner: i64, open: bool) -> (i64, i64) {
        let place = self
            .make(
                owner,
                "create_community",
                json!({"name": "pond people", "open": open}),
            )
            .await;
        let channel = self
            .one(format!(
                "select p.thing from placed p join channel c using (thing) where p.place = {place}"
            ))
            .await;
        (place, channel.as_i64().unwrap())
    }

    /// The same maker, connected again.
    pub async fn maker_again(&self, person: i64) -> PgConnection {
        let role = self
            .one(format!(
                "select role::regrole::text from maker_role where person = {person}"
            ))
            .await;
        let as_them: PgConnectOptions = (*self.db.connect_options())
            .clone()
            .username(role.as_str().unwrap());
        as_them.connect().await.unwrap()
    }

    /// Someone who makes new sorts of things, connected as the role they were given.
    pub async fn maker(&self, person: i64, schema: &str) -> PgConnection {
        let role: String = sqlx::query_scalar("select add_maker($1, $2::text::name)::text")
            .bind(person)
            .bind(schema)
            .fetch_one(&self.db)
            .await
            .unwrap();
        let as_them: PgConnectOptions = (*self.db.connect_options()).clone().username(&role);
        as_them.connect().await.unwrap()
    }
}

pub fn code(e: sqlx::Error) -> String {
    match e.as_database_error().and_then(|d| d.code()) {
        Some(c) if c.starts_with("AN") => c.into_owned(),
        Some(c) => format!("{c}: {e:?}"),
        None => e.to_string(),
    }
}

pub fn ids(rows: &[Value], column: &str) -> Vec<i64> {
    rows.iter().map(|r| r[column].as_i64().unwrap()).collect()
}
