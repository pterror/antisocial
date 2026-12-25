//! What people reach: the WebSocket each of them has open, and the few plain requests beside it.

use crate::World;
use crate::accounts;
use crate::acts::{self, Done, Job};
use crate::query::{Asked, Refusal, RowId};
use crate::session::{self, Session};
use crate::{files, hub, now, pages, preview, signin};
use axum::extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::value::RawValue;
use serde_json::{Map, Value, json};
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

/// What a plain request is refused with.
pub struct Fault(pub StatusCode, pub &'static str, pub String);

impl IntoResponse for Fault {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"refused": {"code": self.1, "why": self.2}}))).into_response()
    }
}
impl From<Refusal> for Fault {
    fn from(r: Refusal) -> Self {
        let (code, why) = r.words();
        let status = match code {
            "AN400" => StatusCode::BAD_REQUEST,
            "AN403" => StatusCode::FORBIDDEN,
            "AN404" => StatusCode::NOT_FOUND,
            "AN409" => StatusCode::CONFLICT,
            "AN410" => StatusCode::GONE,
            _ => StatusCode::SERVICE_UNAVAILABLE,
        };
        Fault(status, code, why)
    }
}
impl From<sqlx::Error> for Fault {
    fn from(e: sqlx::Error) -> Self {
        acts::refusal(e).into()
    }
}
impl From<std::io::Error> for Fault {
    fn from(e: std::io::Error) -> Self {
        tracing::error!("the file store: {e}");
        Fault(StatusCode::SERVICE_UNAVAILABLE, "AN503", "this didn't work; it may later".into())
    }
}

pub fn router(world: Arc<World>) -> Router {
    Router::new()
        .route("/live", any(open))
        .route("/me", get(me))
        .route("/people", post(new_person))
        .merge(files::router())
        .merge(preview::router())
        .fallback(pages::serve)
        .merge(accounts::router(&world))
        .merge(signin::router(&world))
        .with_state(world)
}

/// The account, and the people it can be.
async fn me(State(world): State<Arc<World>>, headers: HeaderMap) -> Result<Response, Fault> {
    let Some(s) = session::find(&world, &headers).await? else { return Ok(Json(Value::Null).into_response()) };
    let people: Vec<(Uuid, Option<String>, Option<Uuid>)> = sqlx::query_as(
        "select t.key, n.name, (select p.key from pictured v join thing p on p.id = v.picture where v.thing = t.id and v.use = 'avatar')
         from server.people_of($1) a (person) join thing t on t.id = a.person left join named n on n.thing = t.id order by t.id",
    )
    .bind(&s.token)
    .fetch_all(&world.reads)
    .await?;
    let people: Vec<Value> = people.into_iter().map(|p| json!({"person": p.0, "name": p.1, "picture": p.2})).collect();
    Ok(Json(json!({"account": s.account, "people": people})).into_response())
}

#[derive(Deserialize)]
struct NewPerson {
    name: String,
    handle: Option<String>,
    /// Made by the client, so that asking twice makes one.
    key: Uuid,
}

async fn new_person(State(world): State<Arc<World>>, headers: HeaderMap, Json(p): Json<NewPerson>) -> Result<Response, Fault> {
    let s = session::find(&world, &headers).await?.ok_or_else(nobody)?;
    if s.limited {
        return Err(Fault(StatusCode::FORBIDDEN, "AN403", "this token is only for some of the people the account is".into()));
    }
    let made = sqlx::query("select create_person($1, $2, $3, $4)").bind(&p.name).bind(&p.handle).bind(s.account).bind(p.key).execute(&world.acts_db).await;
    if let Err(e) = made {
        let theirs: bool = sqlx::query_scalar("select exists (select 1 from acts_as a join thing t on t.id = a.person where a.account = $1 and t.key = $2)")
            .bind(s.account)
            .bind(p.key)
            .fetch_one(&world.reads)
            .await?;
        if !theirs {
            return Err(e.into());
        }
    }
    Ok(Json(json!({"person": p.key})).into_response())
}

fn nobody() -> Fault {
    Fault(StatusCode::UNAUTHORIZED, "AN403", "nobody is signed in".into())
}

#[derive(Deserialize)]
struct As {
    r#as: Option<Uuid>,
}

/// Somebody's session and which person they are by it, if they may be.
async fn who(world: &World, headers: &HeaderMap, person: Option<Uuid>) -> Result<Option<(Session, i64, Uuid)>, Fault> {
    let Some(s) = session::find(world, headers).await? else {
        // Whoever says who they are isn't to be taken for a visitor when their session is over.
        return if person.is_some() { Err(nobody()) } else { Ok(None) };
    };
    let people: Vec<(i64, Uuid)> =
        sqlx::query_as("select t.id, t.key from server.people_of($1) a (person) join thing t on t.id = a.person where $2::uuid is null or t.key = $2 limit 2")
            .bind(&s.token)
            .bind(person)
            .fetch_all(&world.reads)
            .await?;
    match people[..] {
        [(id, key)] => {
            world.keys.learn(id, key);
            Ok(Some((s, id, key)))
        }
        [] => Err(Fault(StatusCode::FORBIDDEN, "AN403", "this account can't be that person".into())),
        _ => Err(Fault(StatusCode::BAD_REQUEST, "AN400", "\"as\" says which person".into())),
    }
}

/// Browsers send the cookie from any page that asks, and say which page that is. Programs that aren't browsers don't.
pub fn from_here(world: &World, headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok()) else { return true };
    let host = headers.get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    origin.split_once("://").is_some_and(|o| o.1 == host) || origin == world.origin || world.config.origins.iter().any(|o| o == origin)
}

async fn open(State(world): State<Arc<World>>, Query(q): Query<As>, headers: HeaderMap, ws: WebSocketUpgrade) -> Result<Response, Fault> {
    if !from_here(&world, &headers) {
        return Err(Fault(StatusCode::FORBIDDEN, "AN403", "this page may not".into()));
    }
    if who(&world, &headers, q.r#as).await?.is_none() && !world.config.signed_out {
        return Err(nobody());
    }
    // The defaults are for few connections with much to say: 128 KiB for reading alone.
    let ws = ws.read_buffer_size(4096).write_buffer_size(0).max_message_size(world.config.max_message).max_frame_size(world.config.max_message);
    Ok(ws.on_upgrade(move |socket| async move {
        if let Err(why) = Live::run(world, headers, q.r#as, socket).await {
            tracing::debug!("a connection ended: {why}");
        }
    }))
}

/// One message from a client. Which of the first five it has says what it is.
#[derive(Deserialize)]
struct Said<'a> {
    open: Option<i64>,
    close: Option<i64>,
    act: Option<String>,
    now: Option<Uuid>,
    doing: Option<String>,
    #[serde(borrow)]
    ping: Option<&'a RawValue>,

    view: Option<String>,
    #[serde(default)]
    args: Value,
    have: Option<Map<String, Value>>,
    request: Option<Uuid>,
    what: Option<String>,
    #[serde(borrow)]
    value: Option<&'a RawValue>,
}

struct Live {
    world: Arc<World>,
    socket: WebSocket,
    conn: usize,
    person: Option<(i64, Uuid)>,
    token: Option<Arc<[u8]>>,
    /// Acts not begun, in the order they came.
    acts: VecDeque<Job>,
    /// The line those that are begun wait in, and how many there are. Others wait until it's done, so that nothing
    /// overtakes what it may be about.
    line: Uuid,
    begun: usize,
    done: mpsc::UnboundedSender<Done>,
}

type Ended = Result<(), Box<dyn std::error::Error + Send + Sync>>;

impl Live {
    async fn run(world: Arc<World>, headers: HeaderMap, person: Option<Uuid>, socket: WebSocket) -> Ended {
        let (out, waiting) = mpsc::channel(world.config.queue);
        let kill = world.stop.child_token();
        let found = who(&world, &headers, person).await.map_err(|f| f.2)?;
        let id = Uuid::new_v4();
        let me = found.as_ref().map(|f| (f.1, f.2));
        let (reply, conn) = oneshot::channel();
        let new = hub::NewConn {
            person: me,
            account: found.as_ref().map(|f| f.0.account),
            session: found.as_ref().map(|f| format!("\\x{}", f.0.token.iter().map(|b| format!("{b:02x}")).collect::<String>())),
            out: out.clone(),
            kill: kill.clone(),
        };
        world.hub.send(hub::Cmd::Connect(new, reply)).await?;
        let conn = conn.await?;
        if let Some(who) = me {
            world.now.send(now::Cmd::Online { conn, id, who })?;
        }
        let (done, dones) = mpsc::unbounded_channel();
        let mut live = Live {
            world: world.clone(),
            socket,
            conn,
            person: me,
            token: found.as_ref().map(|f| f.0.token[..].into()),
            acts: VecDeque::new(),
            line: Uuid::nil(),
            begun: 0,
            done,
        };
        // The hub lets them go if the session ends from here on. It may have ended just before.
        let ended = match who(&world, &headers, person).await {
            Ok(again) if again.is_some() == found.is_some() => live.live(id, found.map(|f| f.0.left), waiting, dones, &kill).await,
            Ok(_) => Err("signed out".into()),
            Err(f) => Err(f.2.into()),
        };
        if me.is_some() {
            world.now.send(now::Cmd::Offline { conn })?;
        }
        world.hub.send(hub::Cmd::Disconnect(conn)).await?;
        ended
    }

    async fn live(
        &mut self,
        id: Uuid,
        left: Option<f64>,
        mut waiting: mpsc::Receiver<Utf8Bytes>,
        mut dones: mpsc::UnboundedReceiver<Done>,
        kill: &CancellationToken,
    ) -> Ended {
        let c = self.world.config.clone();
        let hello = json!({"hello": {
            "connection": id, "person": self.person.map(|p| p.1), "now": now::micros(), "request_days": c.request_days,
            "keep": c.keep, "max_rows": c.max_rows, "look_at": c.look_at, "max_message": c.max_message, "max_views": c.max_views, "max_now": c.max_now, "max_file": c.max_file,
            "now_every": c.now_every.as_millis() as u64, "ping_every": c.ping_every.as_millis() as u64,
        }});
        let late = c.ping_every * 2;
        self.send(hello.to_string().into(), late, kill).await?;
        let mut ping = tokio::time::interval_at((Instant::now() + c.ping_every).into(), c.ping_every);
        ping.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut heard = Instant::now();
        let expires = tokio::time::sleep(left.map_or(Duration::MAX, |s| Duration::from_secs_f64(s.clamp(0.0, 1e9))).min(Duration::from_secs(1 << 30)));
        tokio::pin!(expires);
        loop {
            tokio::select! {
                _ = kill.cancelled() => {
                    let going = self.world.stop.is_cancelled();
                    let frame = CloseFrame { code: if going { 1012 } else { 1008 }, reason: Utf8Bytes::default() };
                    let _ = tokio::time::timeout(Duration::from_millis(50), self.socket.send(Message::Close(Some(frame)))).await;
                    return Ok(());
                }
                Some(m) = waiting.recv() => {
                    // What else is waiting goes out with it, in one write.
                    let write = async {
                        use futures_util::SinkExt;
                        self.socket.feed(Message::Text(m)).await?;
                        while let Ok(m) = waiting.try_recv() {
                            self.socket.feed(Message::Text(m)).await?;
                        }
                        self.socket.flush().await
                    };
                    tokio::select! {
                        r = tokio::time::timeout(late, write) => r??,
                        _ = kill.cancelled() => return Err("too far behind, or let go".into()),
                    }
                }
                Some(d) = dones.recv() => {
                    self.begun -= 1;
                    let m = match d.got {
                        Ok(a) => {
                            let mut m = json!({"done": d.request});
                            if let Some(t) = a.thing {
                                m["thing"] = json!(t);
                            }
                            if !a.value.is_null() {
                                m["answer"] = a.value;
                            }
                            m
                        }
                        Err((code, why)) => json!({"refused": d.request, "code": code, "why": why}),
                    };
                    let ok = m.get("done").is_some();
                    self.send(m.to_string().into(), late, kill).await?;
                    if ok {
                        self.world.hub.send(hub::Cmd::Acted { conn: self.conn, request: d.request, lsn: d.lsn, xid: d.xid }).await?;
                    }
                    self.begin();
                }
                // With enough of theirs waiting, no more is read, and it's their own network that makes them wait.
                m = self.socket.recv(), if self.acts.len() < c.max_acts => {
                    heard = Instant::now();
                    match m {
                        None => return Ok(()),
                        Some(Err(e)) => return Err(e.into()),
                        Some(Ok(Message::Text(m))) => {
                            if let Some(answer) = self.said(&m).await? {
                                self.send(answer.to_string().into(), late, kill).await?;
                            }
                        }
                        Some(Ok(Message::Close(_))) => return Ok(()),
                        Some(Ok(_)) => {}
                    }
                }
                _ = ping.tick() => {
                    if heard.elapsed() > late && self.acts.len() < c.max_acts {
                        return Err("silent".into());
                    }
                    self.socket.send(Message::Ping(Default::default())).await?;
                }
                _ = &mut expires => return Err("the session is over".into()),
            }
        }
    }

    async fn send(&mut self, m: Utf8Bytes, late: Duration, kill: &CancellationToken) -> Ended {
        tokio::select! {
            r = tokio::time::timeout(late, self.socket.send(Message::Text(m))) => Ok(r??),
            _ = kill.cancelled() => Err("let go".into()),
        }
    }

    /// Takes one message. What's wrong with it is answered, and nothing else happens.
    async fn said(&mut self, m: &str) -> Result<Option<Value>, Box<dyn std::error::Error + Send + Sync>> {
        let wrong = |why: &str| Ok(Some(json!({"wrong": why})));
        let said: Said = match serde_json::from_str(m) {
            Ok(s) => s,
            Err(e) => return wrong(&format!("this can't be read: {e}")),
        };
        if let Some(n) = said.open {
            let view = said.view.unwrap_or_default();
            let asked = Asked::read(&view, &said.args, &self.world.catalog.load_full(), &self.world.keys, &self.world.config).await;
            let have = said.have.map(|h| h.iter().map(|(k, v)| (RowId::parse(k), u64::from_str_radix(v.as_str().unwrap_or("x"), 16).unwrap_or(0))).collect());
            match asked {
                Ok(asked) => self.world.hub.send(hub::Cmd::Open { conn: self.conn, n, asked, have }).await?,
                Err(e) => {
                    // The number may be in use by another that this was to take the place of.
                    self.world.hub.send(hub::Cmd::Close { conn: self.conn, n }).await?;
                    let (code, why) = e.words();
                    return Ok(Some(json!({"view": n, "refused": {"code": code, "why": why}})));
                }
            }
        } else if let Some(n) = said.close {
            self.world.hub.send(hub::Cmd::Close { conn: self.conn, n }).await?;
        } else if let Some(act) = said.act {
            let Some(request) = said.request else { return wrong("an act needs a \"request\", a UUID that stays the same when it's sent again") };
            let Some((person, _)) = self.person else {
                return Ok(Some(json!({"refused": request, "code": "AN403", "why": "nobody is signed in"})));
            };
            let args = if said.args.is_null() { json!({}) } else { said.args };
            self.acts.push_back(Job { person, act, args, request, token: self.token.clone(), done: self.done.clone() });
            self.begin();
        } else if let Some(place) = said.now {
            let (Some(what), Some(value)) = (said.what, said.value) else { return wrong("\"now\" needs \"what\" and \"value\"") };
            if what.len() + value.get().len() > self.world.config.max_now {
                return wrong("this is too large to pass on");
            }
            let place = match self.world.keys.id(place).await {
                Ok(Some(p)) => p,
                Ok(None) => return Ok(None),
                Err(e) => return Err(e.into()),
            };
            self.world.now.send(now::Cmd::Say { conn: self.conn, place, what, value: value.to_owned() })?;
        } else if let Some(doing) = said.doing {
            if doing.len() > self.world.config.max_now {
                return wrong("this is too large to pass on");
            }
            if self.person.is_some() {
                self.world.now.send(now::Cmd::Doing { conn: self.conn, doing })?;
            }
        } else if let Some(ping) = said.ping {
            return Ok(Some(json!({"pong": ping, "now": now::micros()})));
        } else {
            return wrong("this is none of open, close, act, now, doing or ping");
        }
        Ok(None)
    }

    fn begin(&mut self) {
        let Some((_, me)) = self.person else { return };
        while let Some(a) = self.acts.front() {
            let line = acts::line(&self.world, me, &a.act, &a.args, a.request);
            if self.begun > 0 && line != self.line {
                return;
            }
            self.line = line;
            self.begun += 1;
            let a = self.acts.pop_front().expect("it was there");
            acts::submit(&self.world, line, a);
        }
    }
}
