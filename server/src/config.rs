use crate::accounts::keepers::{Signups, WhoInvites};
use crate::accounts::lifetimes::SESSION_DAYS;
use crate::signin;
use rustls_pki_types::CertificateDer;
use rustls_pki_types::pem::PemObject;
use std::{net::SocketAddr, path::PathBuf, time::Duration};

/// What whoever runs it decides. Every limit is here; the ones without a default aren't limited.
#[derive(clap::Args, Clone, Debug)]
pub struct Config {
    /// The database, as a login that is in `world_server`, may replicate, and is no superuser
    #[arg(long, env = "DATABASE_URL", hide_env_values = true)]
    pub database_url: String,
    #[arg(long, env = "LISTEN", default_value = "127.0.0.1:8790")]
    pub listen: SocketAddr,
    /// NATS, which carries presence and signals between server processes. Needed once there are two.
    #[arg(long, env = "NATS_URL")]
    pub nats: Option<String>,
    /// Where file bytes are kept. Processes sharing a database share it
    #[arg(long, env = "FILES", default_value = "files")]
    pub files: PathBuf,
    /// Origins besides this server's own whose pages may use someone's session, e.g. https://example.org
    #[arg(long, env = "ORIGINS", value_delimiter = ',')]
    pub origins: Vec<String>,
    /// Where the pages people see are, built: index.html and what it asks for. Without it, something else serves them
    #[arg(long, env = "PAGES")]
    pub pages: Option<PathBuf>,

    /// Whether to fetch what links lead to, to show it with them. That's the only thing this asks other sites for because of what people write
    #[arg(long, env = "PREVIEWS", default_value_t = true, action = clap::ArgAction::Set)]
    pub previews: bool,
    /// How much of a page is read for its preview, in bytes
    #[arg(long, env = "PREVIEW_PAGE", default_value_t = 512 << 10)]
    pub preview_page: usize,
    /// The largest picture a preview shows, in bytes
    #[arg(long, env = "PREVIEW_PICTURE", default_value_t = 4 << 20)]
    pub preview_picture: usize,
    /// How long a site may take, all redirects included, in milliseconds
    #[arg(long, env = "PREVIEW_MS", default_value = "5000", value_parser = ms)]
    pub preview_time: Duration,
    /// How many are fetched at once
    #[arg(long, env = "PREVIEW_AT_ONCE", default_value_t = 32)]
    pub preview_at_once: usize,
    /// How long a preview is shown before the site is asked again, in milliseconds
    #[arg(long, env = "PREVIEW_FRESH_MS", default_value = "3600000", value_parser = ms)]
    pub preview_fresh: Duration,
    /// Previews and their pictures kept in memory, in bytes
    #[arg(long, env = "PREVIEW_KEEP", default_value_t = 64 << 20)]
    pub preview_keep: u64,
    /// Addresses in this network that previews are fetched from all the same, for tests, e.g. 127.0.0.1:8080. Exists only in
    /// debug builds, and only together with --dev-sign-in
    #[cfg(debug_assertions)]
    #[arg(long, env = "PREVIEW_ANYWAY", value_delimiter = ',')]
    pub preview_anyway: Vec<SocketAddr>,

    /// Where people reach this, e.g. https://example.org. Passkeys, links in mail and other apps are bound to it, and with
    /// https cookies are never sent without it. If it isn't set, http://localhost with the port
    #[arg(long, env = "ORIGIN")]
    pub origin: Option<String>,
    /// What this server is called where someone's device keeps a passkey for it
    #[arg(long, env = "SERVER_NAME", default_value = "antisocial")]
    pub name: String,
    /// Whether a proxy in front of this adds the address of whoever asks to X-Forwarded-For, for limits on tries
    #[arg(long, env = "TRUST_PROXY", default_value_t = false, action = clap::ArgAction::Set, value_parser = clap::builder::FalseyValueParser::new())]
    pub trust_proxy: bool,
    /// Certificates of authorities to trust besides the public ones, for mail servers and OpenID providers, as a PEM file
    #[arg(long, env = "CA_CERTS")]
    pub ca_certs: Option<PathBuf>,
    /// Keys what is kept of recovery codes, and what other apps know people by. If it isn't set, the database keeps one
    #[arg(long, env = "ACCOUNTS_PEPPER", hide_env_values = true)]
    pub accounts_pepper: Option<String>,
    /// Who may sign up. If it's set, the settings page can't change it
    #[arg(long, env = "SIGNUPS")]
    pub signups: Option<Signups>,
    /// Who may invite people to this server. If it's set, the settings page can't change it
    #[arg(long, env = "INVITES")]
    pub invites: Option<WhoInvites>,
    #[command(flatten)]
    pub signin: signin::Options,
    /// Whether what's open to anyone can be read without signing in
    #[arg(long, env = "SIGNED_OUT", default_value_t = true, action = clap::ArgAction::Set)]
    pub signed_out: bool,
    /// Lets anybody be anybody. Exists only in debug builds, and only on a loopback address
    #[cfg(debug_assertions)]
    #[arg(long, env = "DEV_SIGN_IN")]
    pub dev_sign_in: bool,

    /// Database connections for what people do. Each act holds one until the disk has confirmed it, which takes up to two
    /// and a half of the disk's writes, so there should be as many as acts come in that time. All that wait at the same time
    /// are confirmed by one write
    #[arg(long, env = "ACT_CONNECTIONS", default_value_t = 64)]
    pub act_connections: u32,
    /// Database connections for what people open
    #[arg(long, env = "READ_CONNECTIONS", default_value_t = 16)]
    pub read_connections: u32,
    /// Database connections for code that others added, both what it does and what it's asked
    #[arg(long, env = "MAKER_CONNECTIONS", default_value_t = 8)]
    pub maker_connections: u32,
    /// Database connections for what's done at its time, or because something else happened
    #[arg(long, env = "LATER_CONNECTIONS", default_value_t = 4)]
    pub later_connections: u32,
    /// How long one act may take in the database, in milliseconds. Code that others added has limits of its own, in the table `bound`
    #[arg(long, env = "ACT_MS", default_value = "10000", value_parser = ms)]
    pub act_time: Duration,

    /// Messages waiting for one connection before it's closed, to come back and catch up
    #[arg(long, env = "QUEUE", default_value_t = 1024)]
    pub queue: usize,
    /// The largest message a client may send, in bytes
    #[arg(long, env = "MAX_MESSAGE", default_value_t = 1 << 20)]
    pub max_message: usize,
    /// Acts one connection may have waiting to be done
    #[arg(long, env = "MAX_ACTS", default_value_t = 1024)]
    pub max_acts: usize,
    /// Views one connection may have open
    #[arg(long, env = "MAX_VIEWS")]
    pub max_views: Option<usize>,
    /// Rows one view may ask for at once
    #[arg(long, env = "MAX_ROWS", default_value_t = 1000)]
    pub max_rows: i64,
    /// Things a view looks at to say what's the best or the most of late: found by a search, said by anyone, followed
    #[arg(long, env = "LOOK_AT", default_value_t = 5000)]
    pub look_at: i64,
    /// Rows a view that follows a place keeps up to date as it grows
    #[arg(long, env = "KEEP", default_value_t = 200)]
    pub keep: usize,
    /// Pieces (pictures, answers) sent along with the thing they're in
    #[arg(long, env = "PARTS", default_value_t = 10)]
    pub parts: usize,
    /// The largest file, in bytes
    #[arg(long, env = "MAX_FILE")]
    pub max_file: Option<i64>,

    /// The least time between two messages about one thing's counts, in milliseconds
    #[arg(long, env = "COUNTS_MS", default_value = "100", value_parser = ms)]
    pub counts_every: Duration,
    /// The least time between working out one view again, for views that have to be, in milliseconds
    #[arg(long, env = "AGAIN_MS", default_value = "100", value_parser = ms)]
    pub again_every: Duration,
    /// The least time between two messages of cursors and typing in one place, in milliseconds
    #[arg(long, env = "NOW_MS", default_value = "33", value_parser = ms)]
    pub now_every: Duration,
    /// The largest cursor or other passing signal, in bytes
    #[arg(long, env = "MAX_NOW", default_value_t = 4096)]
    pub max_now: usize,
    /// How often rankings are brought up to date, in milliseconds
    #[arg(long, env = "RANK_MS", default_value = "500", value_parser = ms)]
    pub rank_every: Duration,
    /// How many days a place's ranking is kept that somebody asked for and nobody arranging the place chose, since anybody
    /// last did
    #[arg(long, env = "RANK_DAYS", default_value_t = 7)]
    pub rank_days: i32,
    /// How often a silent connection is asked if it's there, in milliseconds. After two it's gone
    #[arg(long, env = "PING_MS", default_value = "15000", value_parser = ms)]
    pub ping_every: Duration,
    /// How far ahead to look for rights that end at a time, in milliseconds
    #[arg(long, env = "AHEAD_MS", default_value = "600000", value_parser = ms)]
    pub look_ahead: Duration,
    /// How often to look for servers that died without saying so, in milliseconds
    #[arg(long, env = "SWEEP_MS", default_value = "5000", value_parser = ms)]
    pub sweep_every: Duration,
    /// How often to stop code that others added and that has run for too long, in milliseconds
    #[arg(long, env = "MIND_MS", default_value = "1000", value_parser = ms)]
    pub mind_every: Duration,
    /// How often to measure how much room others' tables take, in milliseconds
    #[arg(long, env = "MEASURE_MS", default_value = "60000", value_parser = ms)]
    pub measure_every: Duration,
    /// How often to delete what places say is kept only for a while, in milliseconds
    #[arg(long, env = "FORGET_MS", default_value = "600000", value_parser = ms)]
    pub forget_every: Duration,
    /// Things whose keys are kept in memory
    #[arg(long, env = "KNOWN", default_value_t = 1_000_000)]
    pub known: usize,
    /// Texts written together that are kept in memory, merged
    #[arg(long, env = "TEXTS", default_value_t = 1000)]
    pub texts: usize,
    /// Whether the place in Postgres's log outlives this server, so that the next one starts at once even while others'
    /// transactions are open. If it isn't said: where Postgres has `max_slot_wal_keep_size` or
    /// `idle_replication_slot_timeout`, as it keeps the log for a server that never comes back otherwise
    #[arg(long, env = "KEEP_SLOT")]
    pub keep_slot: Option<bool>,
    /// How long after an edit of a text written together its words are written down for search and for whoever only reads
    /// them, in milliseconds
    #[arg(long, env = "TEXT_MS", default_value = "1000", value_parser = ms)]
    pub text_every: Duration,
    /// How much later that is for long texts: how many bytes of one are written down a second
    #[arg(long, env = "TEXT_RATE", default_value_t = 200_000.0)]
    pub text_rate: f64,
    /// How many days a session lasts
    #[arg(long, env = "SESSION_DAYS", default_value_t = SESSION_DAYS)]
    pub session_days: i32,
    /// How many days a request is remembered, which is how long an unsent act can wait and still be done just once
    #[arg(long, env = "REQUEST_DAYS", default_value_t = 90)]
    pub request_days: i32,
}

fn ms(s: &str) -> Result<Duration, std::num::ParseIntError> {
    s.parse().map(Duration::from_millis)
}

impl Config {
    /// What the defaults are, for tests and tools that start a server themselves.
    pub fn new(database_url: &str) -> Self {
        #[derive(clap::Parser)]
        struct Only {
            #[command(flatten)]
            config: Config,
        }
        <Only as clap::Parser>::parse_from(["", "--database-url", database_url]).config
    }
    /// The authorities in `ca_certs`.
    pub fn ca_certs(&self) -> Result<Vec<CertificateDer<'static>>, crate::Error> {
        let Some(file) = &self.ca_certs else { return Ok(vec![]) };
        let read = CertificateDer::pem_file_iter(file).and_then(|c| c.collect());
        read.map_err(|e| format!("CA_CERTS, {}: {e}", file.display()).into())
    }

    #[cfg(debug_assertions)]
    pub fn preview_anyway(&self) -> &[SocketAddr] {
        &self.preview_anyway
    }
    #[cfg(not(debug_assertions))]
    pub fn preview_anyway(&self) -> &[SocketAddr] {
        &[]
    }
    #[cfg(debug_assertions)]
    pub fn dev_sign_in(&self) -> bool {
        self.dev_sign_in
    }
    #[cfg(not(debug_assertions))]
    pub fn dev_sign_in(&self) -> bool {
        false
    }
}

/// An origin as browsers write it: scheme, host, and the port if it isn't the scheme's own.
pub fn origin(given: &str) -> Result<String, crate::Error> {
    let origin = url::Url::parse(given).ok().filter(|u| matches!(u.scheme(), "http" | "https")).map(|u| u.origin().ascii_serialization());
    origin.ok_or_else(|| format!("ORIGIN is where people reach this, like https://example.org, and not \"{given}\"").into())
}
