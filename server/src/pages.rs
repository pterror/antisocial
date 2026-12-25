//! The pages people see, from a directory that whoever builds them made: `index.html`, and what it asks for. They come
//! from the same origin as everything else, as cookies and `/live` need.

use crate::World;
use axum::extract::{Request, State};
use axum::http::{HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use std::path::{Component, Path};
use std::sync::Arc;
use tower_http::services::ServeFile;
use url::Url;

/// Tokens arrive after `#` on these, which are as good as a password.
const ACCOUNT: [(HeaderName, HeaderValue); 4] = [
    (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    (header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY")),
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("frame-ancestors 'none'")),
    (header::REFERRER_POLICY, HeaderValue::from_static("no-referrer")),
];

fn account(path: &str) -> bool {
    matches!(path, "/account" | "/account/magic" | "/account/node") || path.starts_with("/account/node/")
}

/// Whether the page itself is what's there: addresses it opens are written into the path, as `public/real-paths.ts` says.
fn page(path: &str) -> bool {
    let first = path[1..].split('/').next().unwrap_or("");
    match first {
        "" => path == "/",
        "http" | "https" => path[1..].split_once('/').is_some_and(|(s, rest)| !rest.starts_with('/') && Url::parse(&format!("{s}://{rest}")).is_ok()),
        _ => account(path) || first.contains(':') && percent_encoding::percent_decode_str(path).decode_utf8().is_ok(),
    }
}

/// A name with a hash of what's in it, `app.1x5h2k9.js`, always has the same in it.
fn hashed(name: &str) -> bool {
    let parts: Vec<&str> = name.split('.').collect();
    parts.len() > 2
        && parts[1..parts.len() - 1].iter().any(|p| p.len() >= 6 && p.bytes().any(|b| b.is_ascii_digit()) && p.bytes().all(|b| b.is_ascii_alphanumeric()))
}

pub async fn serve(State(world): State<Arc<World>>, request: Request) -> Response {
    let nothing = || StatusCode::NOT_FOUND.into_response();
    let Some(dir) = &world.config.pages else { return nothing() };
    if !matches!(*request.method(), Method::GET | Method::HEAD) {
        return nothing();
    }
    let path = request.uri().path().to_owned();
    if !path.starts_with('/') {
        return nothing();
    }
    let (file, page) = if page(&path) {
        (dir.join("index.html"), true)
    } else {
        let name = Path::new(&path[1..]);
        let plain = name.components().all(|c| matches!(c, Component::Normal(n) if !n.to_string_lossy().starts_with('.')));
        let file = dir.join(name);
        if !plain || path.contains(['\\', '%']) || !tokio::fs::metadata(&file).await.is_ok_and(|m| m.is_file()) {
            return nothing();
        }
        (file, false)
    };
    let kept = !page && file.file_name().is_some_and(|n| hashed(&n.to_string_lossy()));
    let mut response = match ServeFile::new(file).precompressed_br().precompressed_gzip().try_call(request).await {
        Ok(r) => r.into_response(),
        Err(e) => return crate::live::Fault::from(e).into_response(),
    };
    let h = response.headers_mut();
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static(if kept { "public, max-age=31536000, immutable" } else { "no-cache" }));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    if account(&path) {
        h.extend(ACCOUNT);
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn some_paths_are_the_pages_own() {
        for p in [
            "/",
            "/http/example.org",
            "/https/example.org/a/b",
            "/https/example.org:8/x",
            "/about:keys",
            "/:notes",
            "/account",
            "/account/magic",
            "/account/node/x",
        ] {
            assert!(page(p), "{p}");
        }
        for p in ["/http", "/http/", "/https//x", "/app.js", "/account/else", "/fonts/a.woff2", "//", "/:%ff"] {
            assert!(!page(p), "{p}");
        }
        assert!(hashed("app.1x5h2k9.js") && !hashed("app.js") && !hashed("manifest.webmanifest") && !hashed("jquery.min.js"));
    }
}
