//! Measures a running server: many people connected, each with their room open, some of them saying things.
//!
//!   cargo run --release --example load -- --database <its tables' owner> --address 127.0.0.1:8790 --pid <the server's> --people 10000
//!
//! It makes the people and rooms itself, so give it a database of its own. Latency is from just before an act is sent
//! to when another's message about it has been read, both by this process's clock. This process takes part of the
//! machine too, more of it than the server when many hear one thing.

use clap::Parser;
use futures_util::{SinkExt, StreamExt};
use rand::Rng;
use serde_json::json;
use sqlx::PgPool;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::{Message, client::IntoClientRequest, protocol::WebSocketConfig};
use uuid::Uuid;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

#[derive(Parser)]
struct Args {
    /// As the owner of the tables
    #[arg(long, env = "DATABASE_URL")]
    database: String,
    #[arg(long)]
    address: SocketAddr,
    /// The server's process, on this machine, for its memory and processor time
    #[arg(long)]
    pid: u32,
    /// How many people connect, once each
    #[arg(long, default_value_t = 1000)]
    people: usize,
    /// How many are in each room
    #[arg(long, default_value_t = 100)]
    room: usize,
    /// How much has been said in each room before
    #[arg(long, default_value_t = 100)]
    history: i32,
    /// How many of them are in one large room too
    #[arg(long, default_value_t = 0)]
    large: usize,
    /// Things said per second by everyone together, for each of these in turn
    #[arg(long, value_delimiter = ',', default_value = "100")]
    rates: Vec<f64>,
    #[arg(long, default_value_t = 10)]
    seconds: u64,
    /// People who each say something as soon as what they said before is done, to find the most there can be
    #[arg(long, default_value_t = 0)]
    writers: usize,
}

#[derive(Default)]
struct Stats {
    seen: [Mutex<Vec<u32>>; 32],
    done: Mutex<Vec<u32>>,
    refused: AtomicU64,
    answers: AtomicU64,
    messages: AtomicU64,
    bytes: AtomicU64,
    closed: AtomicU64,
}
impl Stats {
    fn count(&self) -> usize {
        self.seen.iter().map(|s| s.lock().unwrap().len()).sum()
    }
    fn take(&self) -> (Vec<u32>, Vec<u32>) {
        let mut all: Vec<u32> = self.seen.iter().flat_map(|s| std::mem::take(&mut *s.lock().unwrap())).collect();
        all.sort_unstable();
        let mut done = std::mem::take(&mut *self.done.lock().unwrap());
        done.sort_unstable();
        (all, done)
    }
}
fn show(name: &str, v: &[u32]) {
    if v.is_empty() {
        return println!("  {name}: none");
    }
    let at = |p: f64| f64::from(v[((v.len() - 1) as f64 * p) as usize]) / 1000.0;
    println!("  {name}: n {} | ms: p50 {:.2}  p90 {:.2}  p99 {:.2}  p99.9 {:.2}  max {:.2}", v.len(), at(0.5), at(0.9), at(0.99), at(0.999), at(1.0));
}

/// Resident memory in bytes and processor time in seconds.
fn process(pid: u32) -> (u64, f64) {
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).expect("the server's process");
    let kb: u64 = status.lines().find_map(|l| l.strip_prefix("VmRSS:")).unwrap().trim().trim_end_matches(" kB").parse().unwrap();
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).unwrap();
    let f: Vec<&str> = stat.rsplit_once(')').unwrap().1.split_whitespace().collect();
    // utime and stime, in hundredths of a second on Linux.
    (kb * 1024, (f[11].parse::<f64>().unwrap() + f[12].parse::<f64>().unwrap()) / 100.0)
}

struct Person {
    to: mpsc::UnboundedSender<String>,
    room: Uuid,
}

async fn connect(
    n: usize,
    a: SocketAddr,
    key: Uuid,
    token: String,
    stats: Arc<Stats>,
    start: Instant,
    next: Option<Uuid>,
    stop: Arc<AtomicU64>,
) -> mpsc::UnboundedSender<String> {
    // One address has fewer than 28,000 ports to go out from.
    let from = Ipv4Addr::new(127, 0, 1 + (n / 20_000) as u8, 1);
    let stream = loop {
        let s = tokio::net::TcpSocket::new_v4().unwrap();
        s.bind(SocketAddr::from((from, 0))).unwrap();
        match s.connect(a).await {
            Ok(s) => break s,
            Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
        }
    };
    stream.set_nodelay(true).unwrap();
    let mut r = format!("ws://{a}/live?as={key}").into_client_request().unwrap();
    r.headers_mut().insert("authorization", format!("Bearer {token}").parse().unwrap());
    let config = WebSocketConfig::default().read_buffer_size(4096).write_buffer_size(0);
    let (ws, _) = tokio_tungstenite::client_async_with_config(r, stream, Some(config)).await.unwrap();
    let (mut w, mut r) = ws.split();
    let (to, mut out) = mpsc::unbounded_channel::<String>();
    let again = to.clone();
    tokio::spawn(async move {
        while let Some(m) = out.recv().await {
            if w.send(Message::Text(m.into())).await.is_err() {
                return;
            }
        }
    });
    tokio::spawn(async move {
        let mut asked: Option<Instant> = None;
        while let Some(Ok(m)) = r.next().await {
            let now = Instant::now();
            let Message::Text(m) = m else { continue };
            let m = m.as_str();
            stats.messages.fetch_add(1, Relaxed);
            stats.bytes.fetch_add(m.len() as u64, Relaxed);
            // `"in"` with words that say when they were sent. Rows of an answer have them too, but aren't news.
            if m.starts_with("{\"view\"") || m.contains("\"view\":") {
                stats.answers.fetch_add(1, Relaxed);
                if m.contains("\"refused\"") {
                    stats.refused.fetch_add(1, Relaxed);
                }
            } else if let Some(at) = m.find("\"body\":\"at ") {
                let t: u64 = m[at + 11..].split('"').next().unwrap().parse().unwrap();
                stats.seen[n % 32].lock().unwrap().push((now.duration_since(start).as_micros() as u64 - t) as u32);
            } else if m.contains("\"done\"") {
                if let Some(room) = next.filter(|_| stop.load(Relaxed) == 0) {
                    if let Some(asked) = asked {
                        stats.done.lock().unwrap().push(now.duration_since(asked).as_micros() as u32);
                    }
                    asked = Some(Instant::now());
                    let _ = again.send(say(room, "more"));
                } else if let Some(at) = m.find("\"done\":\"") {
                    // Its request begins with when it was sent.
                    let r: Uuid = m[at + 8..at + 44].parse().unwrap();
                    let t = r.as_u64_pair().1 & 0x3fff_ffff_ffff_ffff;
                    let us = now.duration_since(start).as_micros() as u64;
                    if t <= us {
                        stats.done.lock().unwrap().push((us - t) as u32);
                    }
                }
            }
        }
        stats.closed.fetch_add(1, Relaxed);
    });
    to
}

fn say(room: Uuid, text: &str) -> String {
    json!({"act": "say", "args": {"place": room, "text": text}, "request": Uuid::now_v7()}).to_string()
}
fn say_now(room: Uuid, start: Instant) -> String {
    let t = start.elapsed().as_micros() as u64;
    let mut r = Uuid::new_v4().as_u64_pair();
    r.1 = t | 0x8000_0000_0000_0000;
    json!({"act": "say", "args": {"place": room, "text": format!("at {t}")}, "request": Uuid::from_u64_pair(r.0, r.1)}).to_string()
}

async fn until(what: &str, mut is: impl FnMut() -> bool) -> Duration {
    let at = Instant::now();
    while !is() {
        assert!(at.elapsed() < Duration::from_secs(900), "{what} took too long");
        tokio::time::sleep(Duration::from_millis(1)).await;
    }
    at.elapsed()
}

#[tokio::main]
async fn main() {
    let a = Args::parse();
    let db = PgPool::connect(&a.database).await.unwrap();
    println!("making {} people, {} to a room where {} things have been said", a.people, a.room, a.history);
    let rooms = a.people.div_ceil(a.room);
    let run = Uuid::new_v4().simple().to_string();
    // Each has a session, whose token is their number after the run's name.
    let people: Vec<(i64, Uuid)> = sqlx::query_as(
        "with n as (select n, gen_random_uuid() a from generate_series(0, $1 - 1) n), acc as (insert into account select a from n returning id), i as (insert into server.signed_in select id from acc returning account),
           s as (insert into server.session (token, account, until) select sha256(convert_to($2 || n, 'utf8')), i.account, now() + interval '1 day' from n join i on i.account = n.a returning 1)
         select n, a from n where (select count(*) from s) >= 0 order by n",
    )
    .bind(a.people as i32)
    .bind(&run)
    .fetch_all(&db)
    .await
    .map(|r: Vec<(i32, Uuid)>| r.into_iter().map(|(n, a)| (i64::from(n), a)).collect())
    .unwrap();
    let mut made = vec![];
    for part in people.chunks(people.len().div_ceil(16)) {
        let (part, db) = (part.to_vec(), db.clone());
        made.push(tokio::spawn(async move {
            let mut found = vec![];
            for some in part.chunks(500) {
                let (n, acc): (Vec<i64>, Vec<Uuid>) = some.iter().copied().unzip();
                let r: Vec<(i64, i64)> =
                    sqlx::query_as("select n, create_person('person ' || n, null, a, uuidv7()) from unnest($1::bigint[], $2::uuid[]) x(n, a)")
                        .bind(n)
                        .bind(acc)
                        .fetch_all(&db)
                        .await
                        .unwrap();
                found.extend(r);
            }
            found
        }));
    }
    let mut ids = vec![0i64; a.people];
    for m in made {
        for (n, id) in m.await.unwrap() {
            ids[n as usize] = id;
        }
    }
    let keys: std::collections::HashMap<i64, Uuid> =
        sqlx::query_as("select id, key from thing where id = any ($1)").bind(&ids).fetch_all(&db).await.unwrap().into_iter().collect();
    let community = async |owner: i64| -> (Uuid, Uuid) {
        let key = Uuid::now_v7();
        sqlx::query("select perform_as($1, 'create_community', $2)")
            .bind(owner)
            .bind(json!({"name": "a room", "open": true, "key": key}))
            .execute(&db)
            .await
            .unwrap();
        let channel = sqlx::query_scalar(
            "select t.key from thing c join placed p on p.place = c.id join channel h using (thing) join thing t on t.id = p.thing where c.key = $1",
        )
        .bind(key)
        .fetch_one(&db)
        .await
        .unwrap();
        (key, channel)
    };
    let mut channels = vec![];
    for r in 0..rooms {
        let (c, channel) = community(ids[r * a.room]).await;
        channels.push(channel);
        let members = &ids[r * a.room + 1..((r + 1) * a.room).min(a.people)];
        sqlx::query("select perform_as(p, 'join_in', $2) from unnest($1::bigint[]) p").bind(members).bind(json!({"place": c})).execute(&db).await.unwrap();
    }
    let mut large = None;
    if a.large > 0 {
        let (c, channel) = community(ids[0]).await;
        for some in ids[1..a.large.min(a.people)].chunks(1000) {
            sqlx::query("select perform_as(p, 'join_in', $2) from unnest($1::bigint[]) p").bind(some).bind(json!({"place": c})).execute(&db).await.unwrap();
        }
        large = Some((c, channel));
    }
    let mut saying = vec![];
    for part in channels.iter().copied().chain(large.map(|l| l.1)).enumerate().collect::<Vec<_>>().chunks(rooms.div_ceil(16)) {
        let (part, db, ids) = (part.to_vec(), db.clone(), ids.clone());
        let (room, history) = (a.room, a.history);
        saying.push(tokio::spawn(async move {
            for (r, channel) in part {
                let first = if r * room < ids.len() { r * room } else { 0 };
                let who = &ids[first..(first + room).min(ids.len())];
                sqlx::query("select perform_as(($1::bigint[])[1 + n % cardinality($1)], 'say', jsonb_build_object('place', $2, 'text', 'something said before, number ' || n)) from generate_series(1, $3) n")
                    .bind(who)
                    .bind(channel.to_string())
                    .bind(history)
                    .execute(&db)
                    .await
                    .unwrap();
            }
        }));
    }
    for s in saying {
        s.await.unwrap();
    }
    sqlx::raw_sql("vacuum analyze").execute(&db).await.unwrap();

    let stats = Arc::new(Stats::default());
    let stop = Arc::new(AtomicU64::new(1));
    let start = Instant::now();
    tokio::time::sleep(Duration::from_secs(2)).await;
    let empty = process(a.pid);
    println!("\nserver with nobody connected: {:.0} MB", empty.0 as f64 / 1e6);
    let mut all = vec![];
    let at = Instant::now();
    for some in (0..a.people).collect::<Vec<_>>().chunks(200) {
        let each = some.iter().map(|&n| {
            let token = format!("{run}{n}");
            let next = (n % a.room == 1 && n / a.room < a.writers).then(|| channels[n / a.room]);
            connect(n, a.address, keys[&ids[n]], token, stats.clone(), start, next, stop.clone())
        });
        for (&n, to) in some.iter().zip(futures_util::future::join_all(each).await) {
            all.push(Person { to, room: channels[n / a.room] });
        }
    }
    let took = at.elapsed();
    until("greeting", || stats.messages.load(Relaxed) >= a.people as u64).await;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let idle = process(a.pid);
    println!(
        "{} connected in {:.1} s ({:.0} a second), with nothing open: {:.0} MB, {:.1} KB each",
        a.people,
        took.as_secs_f64(),
        a.people as f64 / took.as_secs_f64(),
        idle.0 as f64 / 1e6,
        (idle.0 - empty.0) as f64 / a.people as f64 / 1e3
    );

    let at = Instant::now();
    for (n, p) in all.iter().enumerate() {
        for (i, (view, args)) in
            [("place", json!({"place": p.room})), ("here", json!({"place": p.room})), ("unread", json!({"places": [p.room]})), ("my_places", json!({}))]
                .into_iter()
                .enumerate()
        {
            let _ = p.to.send(json!({"open": i, "view": view, "args": args}).to_string());
        }
        if n % 200 == 199 {
            tokio::time::sleep(Duration::from_millis(1)).await;
        }
    }
    until("opening", || stats.answers.load(Relaxed) >= 4 * a.people as u64).await;
    let took = at.elapsed();
    tokio::time::sleep(Duration::from_secs(3)).await;
    let open = process(a.pid);
    println!(
        "each with a room, who is there, what's new and their places open, all opened in {:.1} s ({:.0} views a second): {:.0} MB, {:.1} KB each",
        took.as_secs_f64(),
        4.0 * a.people as f64 / took.as_secs_f64(),
        open.0 as f64 / 1e6,
        (open.0 - empty.0) as f64 / a.people as f64 / 1e3
    );
    stats.take();

    for rate in &a.rates {
        let (before, cpu, from) = (stats.messages.load(Relaxed), process(a.pid).1, Instant::now());
        let mut each = tokio::time::interval(Duration::from_secs_f64(1.0 / rate));
        let n = (rate * a.seconds as f64) as usize;
        for _ in 0..n {
            each.tick().await;
            let p = &all[rand::rng().random_range(0..all.len())];
            let _ = p.to.send(say_now(p.room, start));
        }
        let expected = n * (a.room.min(a.people));
        let at = Instant::now();
        while stats.count() < expected && at.elapsed() < Duration::from_secs(20) {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        let took = from.elapsed().as_secs_f64();
        let (seen, done) = stats.take();
        println!(
            "\n{rate} things said a second in rooms of {}, {:.0} messages a second out, server at {:.0} % of a core",
            a.room,
            (stats.messages.load(Relaxed) - before) as f64 / took,
            (process(a.pid).1 - cpu) / took * 100.0
        );
        if seen.len() != expected {
            println!("  {} of {expected} arrived", seen.len());
        }
        show("until it's done, for who said it", &done);
        show("until another has it", &seen);
    }

    if a.writers > 0 {
        let from = process(a.pid).1;
        stop.store(0, Relaxed);
        let writers: Vec<&Person> = (0..a.writers.min(rooms)).map(|r| &all[r * a.room + 1]).collect();
        writers.iter().for_each(|p| drop(p.to.send(say(p.room, "more"))));
        tokio::time::sleep(Duration::from_secs(a.seconds)).await;
        stop.store(1, Relaxed);
        let cpu = process(a.pid).1 - from;
        let (_, done) = stats.take();
        println!(
            "\n{} people in as many rooms, each saying the next thing once the last is done: {:.0} a second, server at {:.0} % of a core",
            writers.len(),
            done.len() as f64 / a.seconds as f64,
            cpu / a.seconds as f64 * 100.0
        );
        show("until it's done", &done);
        tokio::time::sleep(Duration::from_secs(3)).await;
        stats.take();
    }

    if let Some((place, channel)) = large {
        let some = &all[..a.large.min(a.people)];
        let answers = stats.answers.load(Relaxed);
        for p in some {
            let _ = p.to.send(json!({"open": 9, "view": "place", "args": {"place": channel}}).to_string());
        }
        until("opening the large room", || stats.answers.load(Relaxed) >= answers + some.len() as u64).await;
        tokio::time::sleep(Duration::from_secs(1)).await;
        stats.take();
        for _ in 0..20 {
            let before = stats.count();
            let _ = some[1].to.send(say_now(channel, start));
            until("everyone in the large room", || stats.count() >= before + some.len()).await;
        }
        let (seen, done) = stats.take();
        println!("\none thing said to {} people, 20 times", some.len());
        show("until it's done", &done);
        show("until each has it", &seen);

        // A rule that takes nothing from anybody: everyone is asked about, and nobody told.
        let request = json!({"act": "allow", "args": {"thing": channel, "act": "pin", "stand": "member", "who": place}, "request": Uuid::now_v7()});
        let _ = some[0].to.send(request.to_string());
        let before = stats.count();
        let at = say_now(channel, start);
        let _ = some[0].to.send(at);
        until("what's said after a rule", || stats.count() >= before + some.len()).await;
        let (seen, _) = stats.take();
        println!("a rule about the room, and something said right after it");
        show("until each has that", &seen);

        let refused = stats.refused.load(Relaxed);
        let _ = some[0].to.send(json!({"act": "allow", "args": {"thing": channel, "act": "see", "stand": "member", "who": place, "yes": false, "weight": 9}, "request": Uuid::now_v7()}).to_string());
        let took = until("everyone losing the room", || stats.refused.load(Relaxed) >= refused + some.len() as u64 - 1).await;
        println!("the room closed to all of them: the last is told after {:.0} ms", took.as_secs_f64() * 1e3);
    }
    println!(
        "\nserver at the end: {:.0} MB; {} connections were closed; {:.1} GB of messages",
        process(a.pid).0 as f64 / 1e6,
        stats.closed.load(Relaxed),
        stats.bytes.load(Relaxed) as f64 / 1e9
    );
}
