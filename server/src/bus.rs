//! What server processes tell each other about who is where, and what passes by. None of it is kept.
//!
//! With one process there's nobody to tell. With several it's NATS, which passes a message only to those who asked
//! for its subject, so a process hears of the places its people have open and no others.

use bytes::Bytes;
use futures_util::StreamExt;
use rustc_hash::FxHashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::{mpsc, oneshot};

#[derive(Clone)]
pub enum Bus {
    Alone,
    Nats(Arc<Nats>),
}

pub struct Nats {
    client: async_nats::Client,
    /// Starts every subject, so that worlds can share a NATS.
    world: String,
    echo: String,
    echoes: Mutex<(u64, FxHashMap<u64, oneshot::Sender<()>>)>,
    to: mpsc::UnboundedSender<Heard>,
    subscribed: Mutex<FxHashMap<String, tokio::task::AbortHandle>>,
}

pub enum Heard {
    Said(Bytes),
    /// It was gone for a while, and what was said then is lost.
    Back,
}

impl Bus {
    pub async fn new(url: Option<&str>, world: &str, server: &str, to: mpsc::UnboundedSender<Heard>) -> Result<Bus, Box<dyn std::error::Error>> {
        let Some(url) = url else { return Ok(Bus::Alone) };
        let back = to.clone();
        let first = std::sync::atomic::AtomicBool::new(true);
        let client = async_nats::ConnectOptions::new()
            .event_callback(move |e| {
                if matches!(e, async_nats::Event::Connected) && !first.swap(false, std::sync::atomic::Ordering::Relaxed) {
                    let _ = back.send(Heard::Back);
                }
                async {}
            })
            .connect(url)
            .await?;
        let echo = format!("world.{world}.echo.{server}");
        let mut echoes = client.subscribe(echo.clone()).await?;
        let nats = Arc::new(Nats { client, world: world.into(), echo, echoes: Default::default(), to, subscribed: Default::default() });
        let n = nats.clone();
        tokio::spawn(async move {
            while let Some(m) = echoes.next().await {
                let n = n.echoes.lock().unwrap().1.remove(&u64::from_le_bytes(m.payload[..].try_into().unwrap_or_default()));
                n.map(|n| n.send(()));
            }
        });
        Ok(Bus::Nats(nats))
    }

    pub fn alone(&self) -> bool {
        matches!(self, Bus::Alone)
    }

    /// Hears a subject from now on: whatever is said on it after this returns arrives.
    pub async fn hear(&self, subject: &str) {
        let Bus::Nats(n) = self else { return };
        let Ok(mut s) = n.client.subscribe(format!("world.{}.{subject}", n.world)).await else { return };
        let to = n.to.clone();
        let task = tokio::spawn(async move {
            while let Some(m) = s.next().await {
                let _ = to.send(Heard::Said(m.payload));
            }
        });
        if let Some(old) = n.subscribed.lock().unwrap().insert(subject.to_owned(), task.abort_handle()) {
            old.abort();
        }
        n.settled().await;
    }
    /// The subscription ends with the task that reads it.
    pub fn stop(&self, subject: &str) {
        let Bus::Nats(n) = self else { return };
        if let Some(t) = n.subscribed.lock().unwrap().remove(subject) {
            t.abort();
        }
    }
    pub async fn say(&self, subject: &str, m: Bytes) {
        let Bus::Nats(n) = self else { return };
        let _ = n.client.publish(format!("world.{}.{subject}", n.world), m).await;
    }
}

impl Nats {
    /// One connection's messages are taken in order, so when this comes back, everything asked before it is in force.
    async fn settled(&self) {
        let (tx, rx) = oneshot::channel();
        let n = {
            let mut e = self.echoes.lock().unwrap();
            e.0 += 1;
            let n = e.0;
            e.1.insert(n, tx);
            n
        };
        let _ = self.client.publish(self.echo.clone(), Bytes::copy_from_slice(&n.to_le_bytes())).await;
        let _ = tokio::time::timeout(std::time::Duration::from_secs(5), rx).await;
    }
}
