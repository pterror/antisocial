//! File bytes, kept by their SHA-256. They're sent in as many pieces as it takes, from where the last one got to, and
//! are nobody's until the act `add_media` makes a thing of them, which is then seen by whoever may see that thing.

use crate::World;
use crate::live::Fault;
use crate::session;
use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use uuid::Uuid;

pub fn router() -> Router<Arc<World>> {
    Router::new().route("/files", post(declare)).route("/files/{hash}", patch(append)).route("/media/{thing}", get(read))
}

#[derive(Deserialize)]
struct Declared {
    hash: String,
    size: i64,
    r#type: String,
}

fn hash(s: &str) -> Result<[u8; 32], Fault> {
    let bytes: Option<Vec<u8>> = (s.len() == 64 && s.is_ascii()).then(|| (0..32).filter_map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect());
    bytes.and_then(|b| b.try_into().ok()).ok_or(Fault(StatusCode::BAD_REQUEST, "AN400", "\"hash\" is a SHA-256 in hexadecimal".into()))
}
fn hex(h: &[u8]) -> String {
    h.iter().map(|b| format!("{b:02x}")).collect()
}

/// Where a file is, by the first two digits, so that no directory gets too many. While it's arriving it's elsewhere.
fn path(world: &World, hash: &[u8], whole: bool) -> PathBuf {
    let h = hex(hash);
    world.config.files.join(&h[..2]).join(if whole { h } else { format!("{h}.part") })
}

async fn someone(world: &World, headers: &HeaderMap) -> Result<session::Session, Fault> {
    session::find(world, headers).await?.ok_or(Fault(StatusCode::UNAUTHORIZED, "AN403", "nobody is signed in".into()))
}

/// Says what's coming, and hears how much of it is here.
async fn declare(State(world): State<Arc<World>>, headers: HeaderMap, Json(d): Json<Declared>) -> Result<Response, Fault> {
    someone(&world, &headers).await?;
    let h = hash(&d.hash)?;
    if d.size < 0 || world.config.max_file.is_some_and(|m| d.size > m) {
        return Err(Fault(StatusCode::PAYLOAD_TOO_LARGE, "AN400", "this file is too large".into()));
    }
    if HeaderValue::from_str(&d.r#type).is_err() {
        return Err(Fault(StatusCode::BAD_REQUEST, "AN400", "\"type\" is a media type".into()));
    }
    // Whoever says it first may be wrong about it. That's settled once bytes with this hash have been that many.
    sqlx::query("insert into file (hash, size, type) values ($1, $2, $3) on conflict (hash) do update set size = excluded.size, type = excluded.type where file.arrived < file.size and file.size <> excluded.size").bind(&h[..]).bind(d.size).bind(&d.r#type).execute(&world.reads).await?;
    let size: i64 = sqlx::query_scalar("select size from file where hash = $1").bind(&h[..]).fetch_one(&world.reads).await?;
    let arrived = arrived(&world, &h).await.unwrap_or(0);
    // The bytes may be here from before, when this database knew nothing of them.
    sqlx::query("update file set arrived = $2 where hash = $1 and arrived <> $2 and $2 <= size").bind(&h[..]).bind(arrived).execute(&world.reads).await?;
    Ok(Json(json!({"size": size, "arrived": arrived})).into_response())
}

async fn arrived(world: &World, h: &[u8]) -> Option<i64> {
    for whole in [true, false] {
        if let Ok(m) = tokio::fs::metadata(path(world, h, whole)).await {
            return Some(m.len() as i64);
        }
    }
    None
}

/// Takes the bytes from `Upload-Offset` on, which is where the last piece got to.
async fn append(State(world): State<Arc<World>>, Path(h): Path<String>, headers: HeaderMap, body: Body) -> Result<Response, Fault> {
    someone(&world, &headers).await?;
    let h = hash(&h)?;
    let size: i64 = sqlx::query_scalar("select size from file where hash = $1").bind(&h[..]).fetch_optional(&world.reads).await?.ok_or(Fault(
        StatusCode::NOT_FOUND,
        "AN404",
        "say what the file is first".into(),
    ))?;
    let from: i64 = headers.get("upload-offset").and_then(|v| v.to_str().ok()?.parse().ok()).ok_or(Fault(
        StatusCode::BAD_REQUEST,
        "AN400",
        "Upload-Offset says where this goes on from".into(),
    ))?;
    let (part, whole) = (path(&world, &h, false), path(&world, &h, true));
    let told = |n: i64, code: StatusCode| (code, [("upload-offset", n.to_string())]).into_response();
    if tokio::fs::try_exists(&whole).await? {
        return Ok(told(size, StatusCode::NO_CONTENT));
    }
    tokio::fs::create_dir_all(part.parent().expect("it has a directory")).await?;
    let file = std::fs::OpenOptions::new().create(true).read(true).append(true).open(&part)?;
    // One at a time, also between processes. The lock goes with the file handle.
    if file.try_lock().is_err() {
        return Err(Fault(StatusCode::CONFLICT, "AN409", "this file is being sent already".into()));
    }
    let mut file = tokio::fs::File::from_std(file);
    let mut at = file.metadata().await?.len() as i64;
    if at > size {
        // Of what somebody was wrong about.
        file.set_len(0).await?;
        at = 0;
    }
    if at != from {
        return Ok(told(at, StatusCode::CONFLICT));
    }
    let mut stream = body.into_data_stream();
    while let Some(Ok(b)) = stream.next().await {
        if at + b.len() as i64 > size {
            return Err(Fault(StatusCode::BAD_REQUEST, "AN400", "this is more than the file's size".into()));
        }
        file.write_all(&b).await?;
        at += b.len() as i64;
    }
    file.flush().await?;
    if at == size {
        file.sync_all().await?;
        file.rewind().await?;
        let mut std = file.into_std().await;
        let (std, digest) = tokio::task::spawn_blocking(move || {
            let mut d = Sha256::new();
            std::io::copy(&mut std, &mut d).map(|_| (std, d.finalize()))
        })
        .await
        .map_err(std::io::Error::other)??;
        if digest[..] != h {
            std.set_len(0)?;
            return Err(Fault(StatusCode::UNPROCESSABLE_ENTITY, "AN400", "these bytes are not the file with this hash".into()));
        }
        tokio::fs::rename(&part, &whole).await?;
    }
    // Tells those who have it open how far it is.
    sqlx::query("update file set arrived = $2 where hash = $1").bind(&h[..]).bind(at).execute(&world.reads).await?;
    Ok(told(at, StatusCode::NO_CONTENT))
}

#[derive(Deserialize)]
struct By {
    invite: Option<String>,
}

/// A media thing's bytes, for whoever may see it, or what it's the picture of, as any of the people they are, or has an
/// invitation there.
async fn read(State(world): State<Arc<World>>, Path(thing): Path<Uuid>, Query(by): Query<By>, request: Request) -> Result<Response, Fault> {
    let account = session::find(&world, request.headers()).await?.map(|s| s.account);
    let nothing = || Fault(StatusCode::NOT_FOUND, "AN404", "there is nothing here".into());
    if account.is_none() && !world.config.signed_out {
        return Err(nothing());
    }
    let found: Option<(Vec<u8>, String)> = sqlx::query_as(
        "select f.hash, f.type from thing t join media m on m.thing = t.id join file f on f.hash = m.file
         where t.key = $1 and (case when $2::uuid is null then may_look(null, t.id) else exists (select 1 from acts_as a where a.account = $2 and may_look(a.person, t.id)) end
           or exists (select 1 from invite i join pictured p on p.thing = i.\"to\" where i.code = $3 and p.picture = t.id and (i.until is null or i.until > now()) and i.uses_left is distinct from 0))",
    )
    .bind(thing)
    .bind(account)
    .bind(by.invite)
    .fetch_optional(&world.reads)
    .await?;
    let (hash, kind) = found.ok_or_else(nothing)?;
    let path = path(&world, &hash, true);
    if !tokio::fs::try_exists(&path).await? {
        return Err(Fault(StatusCode::CONFLICT, "AN409", "this file has not arrived yet".into()));
    }
    let tag = HeaderValue::from_str(&format!("\"{}\"", hex(&hash))).expect("digits");
    let mut response = if request.headers().get(header::IF_NONE_MATCH) == Some(&tag) {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        match tower_http::services::ServeFile::new(path).try_call(request).await {
            Ok(r) => r.into_response(),
            Err(e) => return Err(e.into()),
        }
    };
    let h = response.headers_mut();
    if let Ok(kind) = HeaderValue::from_str(&kind) {
        h.insert(header::CONTENT_TYPE, kind);
    }
    h.insert(header::ETAG, tag);
    // Asked again each time, since who may see it changes, though the bytes never do.
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
    // Whatever somebody sent, a browser is never to run it as a page of ours.
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox"));
    Ok(response)
}
