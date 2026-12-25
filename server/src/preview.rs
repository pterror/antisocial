//! What a link leads to: a page's title, words and picture, fetched here so that readers' browsers never tell the site
//! who reads it. Whoever is signed in can have any address fetched, so nothing but the public internet is ever
//! connected to: that's checked for an address as it's written, and for a name on the very addresses that are then
//! connected to, again at each redirect.

use crate::World;
use crate::config::Config;
use crate::live::Fault;
use crate::session;
use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use bytes::Bytes;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Semaphore;
use url::{Host, Url};

const HOPS: usize = 4;
/// What a picture may be. SVG can carry code.
const PICTURES: [&str; 5] = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];

pub fn router() -> Router<Arc<World>> {
    Router::new().route("/preview", get(page)).route("/preview/picture", get(picture))
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Preview {
    /// Where it was read in the end.
    pub url: String,
    pub title: String,
    pub description: String,
    pub site: String,
    /// Whether it names a picture, which `/preview/picture` then gives.
    pub picture: bool,
    #[serde(skip)]
    image: Option<String>,
}

#[derive(Clone)]
enum Got {
    Page(Arc<Preview>),
    Picture(&'static str, Bytes),
    No(&'static str),
}
#[derive(Clone)]
struct Kept {
    at: Instant,
    got: Got,
}

#[derive(Clone)]
struct Weight;
impl quick_cache::Weighter<(bool, String), Kept> for Weight {
    fn weight(&self, key: &(bool, String), kept: &Kept) -> u64 {
        let held = match &kept.got {
            Got::Page(p) => p.url.len() + p.title.len() + p.description.len() + p.site.len() + p.image.as_ref().map_or(0, String::len),
            Got::Picture(_, b) => b.len(),
            Got::No(_) => 0,
        };
        (key.1.len() + held + 256) as u64
    }
}

pub struct Previews {
    http: reqwest::Client,
    kept: quick_cache::sync::Cache<(bool, String), Kept, Weight>,
    at_once: Semaphore,
}

/// Gives out only addresses on the public internet, and those are what's then connected to: asking twice could be
/// answered differently.
struct Public;
#[derive(Debug)]
struct NotPublic;
impl std::fmt::Display for NotPublic {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(PRIVATE)
    }
}
impl std::error::Error for NotPublic {}
const PRIVATE: &str = "that address isn't on the public internet";

impl Resolve for Public {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let found: Vec<SocketAddr> = tokio::net::lookup_host((name.as_str(), 0)).await?.collect();
            if !found.iter().all(|a| public(a.ip())) {
                return Err(NotPublic.into());
            }
            Ok(Box::new(found.into_iter()) as Addrs)
        })
    }
}

/// Whether the public internet routes to it (IANA's registries of special-purpose addresses).
pub fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => public4(ip),
        IpAddr::V6(ip) => match ip.to_ipv4_mapped() {
            Some(ip) => public4(ip),
            None => public6(ip),
        },
    }
}
fn public4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(matches!(a, 0 | 10 | 127 | 224..)
        || a == 100 && (64..128).contains(&b)
        || a == 169 && b == 254
        || a == 172 && (16..32).contains(&b)
        || a == 192 && (b == 168 || b == 0 && matches!(c, 0 | 2) || b == 88 && c == 99)
        || a == 198 && (matches!(b, 18 | 19) || b == 51 && c == 100)
        || a == 203 && b == 0 && c == 113)
}
fn public6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    // Only 2000::/3 is given out. In it, some is for tests or tunnels, or holds an IPv4 address.
    s[0] & 0xe000 == 0x2000 && !(s[0] == 0x2001 && (s[1] < 0x200 || s[1] == 0xdb8) || s[0] == 0x2002 || s[0] == 0x3fff && s[1] < 0x1000)
}

impl Previews {
    pub fn new(config: &Config) -> Result<Previews, crate::Error> {
        let http = reqwest::Client::builder()
            .dns_resolver(Arc::new(Public))
            .redirect(reqwest::redirect::Policy::none())
            // A proxy would look names up by itself.
            .no_proxy()
            .referer(false)
            .user_agent("link preview")
            .pool_max_idle_per_host(0)
            .build()?;
        Ok(Previews { http, kept: quick_cache::sync::Cache::with_weighter(1000, config.preview_keep, Weight), at_once: Semaphore::new(config.preview_at_once) })
    }

    async fn page(&self, config: &Config, url: &str) -> Got {
        self.once(config, false, url, async || {
            let (response, at) = self.get(config, url, "text/html,application/xhtml+xml").await?;
            let kind = kind(&response);
            if !matches!(&*kind, "text/html" | "application/xhtml+xml") {
                return Err("it isn't a web page");
            }
            let told = response.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).and_then(charset).map(str::to_owned);
            // What says what a page is comes first in it, so the rest needn't be read.
            let (bytes, _) = read(response, config.preview_page).await?;
            let read = tokio::task::spawn_blocking(move || about(&words(&bytes, told.as_deref()), &at)).await;
            read.map(|p| Got::Page(Arc::new(p))).map_err(|_| "it couldn't be read")
        })
        .await
    }

    /// The picture that a page names.
    async fn picture(&self, config: &Config, url: &str) -> Got {
        let image = match self.page(config, url).await {
            Got::Page(p) => p.image.clone(),
            no => return no,
        };
        let Some(image) = image else { return Got::No("it has no picture") };
        self.once(config, true, &image, async || {
            let (response, _) = self.get(config, &image, "image/avif,image/webp,image/png,image/jpeg,image/gif").await?;
            let kind = kind(&response);
            let kind = *PICTURES.iter().find(|p| **p == kind).ok_or("it isn't a picture a preview shows")?;
            match read(response, config.preview_picture).await? {
                (bytes, true) => Ok(Got::Picture(kind, bytes)),
                _ => Err("the picture is too large"),
            }
        })
        .await
    }

    /// Fetches it unless that was done lately, and once for everyone who asks at the same time.
    async fn once(&self, config: &Config, picture: bool, url: &str, fetch: impl AsyncFnOnce() -> Result<Got, &'static str>) -> Got {
        let key = (picture, url.to_owned());
        // What failed may work soon.
        let lasts = |k: &Kept| if matches!(k.got, Got::No(_)) { config.preview_fresh.min(Duration::from_secs(60)) } else { config.preview_fresh };
        if self.kept.get(&key).is_some_and(|k| k.at.elapsed() > lasts(&k)) {
            self.kept.remove(&key);
        }
        let fetched = self.kept.get_or_insert_async(&key, async {
            let got = tokio::time::timeout(config.preview_time, async {
                let _one = self.at_once.acquire().await;
                fetch().await
            });
            let got = got.await.unwrap_or(Err("the site took too long to answer")).unwrap_or_else(Got::No);
            Ok::<_, ()>(Kept { at: Instant::now(), got })
        });
        fetched.await.map_or(Got::No("it couldn't be read"), |k| k.got)
    }

    async fn get(&self, config: &Config, url: &str, accept: &'static str) -> Result<(reqwest::Response, Url), &'static str> {
        let mut at = Url::parse(url).map_err(|_| "that isn't a web address")?;
        for _ in 0..HOPS {
            check(config, &at)?;
            let response = self.http.get(at.clone()).header(header::ACCEPT, accept).send().await.map_err(|e| {
                let mut from: Option<&dyn std::error::Error> = Some(&e);
                while let Some(e) = from {
                    if e.is::<NotPublic>() {
                        return PRIVATE;
                    }
                    from = e.source();
                }
                "the site couldn't be reached"
            })?;
            let next = response.headers().get(header::LOCATION).and_then(|l| l.to_str().ok());
            match next.filter(|_| response.status().is_redirection()) {
                Some(next) => at = at.join(next).map_err(|_| "the site leads nowhere")?,
                None if response.status().is_success() => return Ok((response, at)),
                None => return Err("the site didn't give it"),
            }
        }
        Err("the site leads on and on")
    }
}

/// What can be told before connecting. Names are looked at when they're looked up; a bare address never is.
fn check(config: &Config, url: &Url) -> Result<(), &'static str> {
    if !matches!(url.scheme(), "http" | "https") {
        return Err("that isn't a web address");
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("an address with a name and password isn't fetched");
    }
    let port = url.port_or_known_default().unwrap_or(0);
    let ip = match url.host() {
        Some(Host::Ipv4(ip)) => Some(IpAddr::V4(ip)),
        Some(Host::Ipv6(ip)) => Some(IpAddr::V6(ip)),
        Some(Host::Domain(_)) => None,
        None => return Err("that isn't a web address"),
    };
    if ip.is_some_and(|ip| config.preview_anyway().contains(&SocketAddr::new(ip, port))) {
        return Ok(());
    }
    if ip.is_some_and(|ip| !public(ip)) {
        return Err(PRIVATE);
    }
    if !matches!(port, 80 | 443) {
        return Err("only the usual ports are fetched from");
    }
    Ok(())
}

fn kind(r: &reqwest::Response) -> String {
    let kind = r.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    kind.split(';').next().unwrap_or("").trim().to_ascii_lowercase()
}

/// Up to so many bytes, and whether that's all of it.
async fn read(mut r: reqwest::Response, most: usize) -> Result<(Bytes, bool), &'static str> {
    let mut all = bytes::BytesMut::new();
    while let Some(b) = r.chunk().await.map_err(|_| "the site stopped halfway")? {
        if all.len() + b.len() > most {
            all.extend_from_slice(&b[..most - all.len()]);
            return Ok((all.freeze(), false));
        }
        all.extend_from_slice(&b);
    }
    Ok((all.freeze(), true))
}

fn charset(kind: &str) -> Option<&str> {
    let at = kind.to_ascii_lowercase().find("charset=")? + "charset=".len();
    kind[at..].trim_start_matches(['"', '\'']).split(['"', '\'', ';', ' ', '>', '/']).next().filter(|c| !c.is_empty())
}

/// In the encoding the site says, or else the page itself near its start, or else UTF-8.
fn words(bytes: &[u8], told: Option<&str>) -> String {
    let start = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]);
    let encoding = told.or_else(|| charset(&start)).and_then(|c| encoding_rs::Encoding::for_label(c.as_bytes())).unwrap_or(encoding_rs::UTF_8);
    encoding.decode(bytes).0.into_owned()
}

fn about(html: &str, at: &Url) -> Preview {
    use scraper::{Html, Selector};
    let html = Html::parse_document(html);
    let metas = Selector::parse("meta[content]").expect("it's a selector");
    let titles = Selector::parse("title").expect("it's a selector");
    let mut said = std::collections::HashMap::new();
    for m in html.select(&metas).map(|m| m.value()) {
        if let (Some(k), Some(v)) = (m.attr("property").or(m.attr("name")), m.attr("content").map(tidy).filter(|v| !v.is_empty())) {
            said.entry(k.to_ascii_lowercase()).or_insert(v);
        }
    }
    let first = |keys: &[&str]| keys.iter().find_map(|k| said.get(*k).cloned());
    let image = first(&["og:image", "og:image:url", "twitter:image", "twitter:image:src"]).and_then(|i| at.join(&i).ok());
    let image = image.filter(|u| matches!(u.scheme(), "http" | "https")).map(String::from);
    let title = || html.select(&titles).next().map(|t| tidy(&t.text().collect::<String>()));
    Preview {
        url: at.to_string(),
        title: first(&["og:title", "twitter:title"]).or_else(title).unwrap_or_default(),
        description: first(&["og:description", "twitter:description", "description"]).unwrap_or_default(),
        site: first(&["og:site_name"]).unwrap_or_else(|| at.host_str().unwrap_or("").into()),
        picture: image.is_some(),
        image,
    }
}
fn tidy(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[derive(Deserialize)]
struct Of {
    url: String,
}

async fn allowed<'a>(world: &'a World, headers: &HeaderMap) -> Result<&'a Previews, Fault> {
    session::find(world, headers).await?.ok_or(Fault(StatusCode::UNAUTHORIZED, "AN403", "nobody is signed in".into()))?;
    world.previews.as_ref().ok_or(Fault(StatusCode::NOT_FOUND, "AN404", "this server fetches no previews".into()))
}
fn no(why: &str) -> Fault {
    Fault(StatusCode::UNPROCESSABLE_ENTITY, "AN404", why.into())
}

async fn page(State(world): State<Arc<World>>, Query(of): Query<Of>, headers: HeaderMap) -> Result<Response, Fault> {
    match allowed(&world, &headers).await?.page(&world.config, &of.url).await {
        Got::Page(p) => Ok(Json(&*p).into_response()),
        Got::No(why) => Err(no(why)),
        Got::Picture(..) => Err(no("it isn't a web page")),
    }
}

async fn picture(State(world): State<Arc<World>>, Query(of): Query<Of>, headers: HeaderMap) -> Result<Response, Fault> {
    let (kind, bytes) = match allowed(&world, &headers).await?.picture(&world.config, &of.url).await {
        Got::Picture(kind, bytes) => (kind, bytes),
        Got::No(why) => return Err(no(why)),
        Got::Page(_) => return Err(no("it has no picture")),
    };
    let age = format!("private, max-age={}", world.config.preview_fresh.as_secs());
    let mut r = Body::from(bytes).into_response();
    let h = r.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_str(&age).expect("digits"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox"));
    Ok(r)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_public_internet_is_public() {
        let no = "0.0.0.0 10.1.2.3 100.64.0.1 127.0.0.1 127.9.9.9 169.254.169.254 172.16.0.1 172.31.255.255 192.0.0.1 192.0.2.1 192.88.99.1 192.168.1.1 \
                  198.18.0.1 198.19.0.1 198.51.100.1 203.0.113.1 224.0.0.1 240.0.0.1 255.255.255.255 :: ::1 ::ffff:127.0.0.1 ::ffff:10.0.0.1 ::127.0.0.1 \
                  64:ff9b::7f00:1 64:ff9b:1::1 100::1 2001::1 2001:db8::1 2002:7f00:1::1 3fff::1 fc00::1 fd12::1 fe80::1 fec0::1 ff02::1";
        for ip in no.split_whitespace() {
            assert!(!public(ip.parse().unwrap()), "{ip}");
        }
        for ip in
            "1.1.1.1 8.8.8.8 100.63.0.1 100.128.0.1 172.15.0.1 172.32.0.1 192.0.1.1 198.17.0.1 223.255.255.255 ::ffff:8.8.8.8 2606:4700::1111 2a00:1450::1"
                .split_whitespace()
        {
            assert!(public(ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn a_page_says_what_it_is() {
        let at = Url::parse("https://example.org/a/b").unwrap();
        let p = about(
            "<title>\n Plain  title </title><meta name=description content='Tom &amp; &#74;'><meta property='og:image' content='../x.png'><meta property=og:title content=''>",
            &at,
        );
        assert_eq!((&*p.title, &*p.description, &*p.site, p.image.as_deref()), ("Plain title", "Tom & J", "example.org", Some("https://example.org/x.png")));
        let p = about("<meta property=og:image content='data:image/png;base64,AA'><p>hm", &at);
        assert_eq!((&*p.title, p.picture), ("", false));
        assert_eq!(words(b"<meta charset=\"windows-1252\">caf\xe9", None), "<meta charset=\"windows-1252\">café");
        assert_eq!(words(b"caf\xe9", charset("text/html; Charset=\"ISO-8859-1\"")), "café");
    }
}
