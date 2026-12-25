//! The world's schema, and the queries behind the app's features.
//!
//! What each query takes and gives is at the top of its file in `queries/`.

/// Every migration, in order.
pub static MIGRATIONS: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

macro_rules! queries {
    ($($name:ident = $file:literal),* $(,)?) => {
        pub mod queries {
            $(pub const $name: &str = include_str!(concat!("../queries/", $file, ".sql"));)*
        }
    };
}

queries! {
    ARRANGED = "arranged",
    BACKLINKS = "backlinks",
    BANNED = "banned",
    COPYING = "copying",
    COUNTS = "counts",
    DEEDS = "deeds",
    EMOJIS = "emojis",
    EPOCHS = "epochs",
    EVENTS = "events",
    FEED = "feed",
    FEED_OF = "feed_of",
    FILTERS = "filters",
    FIND = "find",
    FOLLOWS = "follows",
    HAVE = "have",
    HELD = "held",
    HERE = "here",
    HOLDS = "holds",
    INVITE = "invite",
    INVITES = "invites",
    LABELED = "labeled",
    LABELS = "labels",
    LAYOUT = "layout",
    LISTS = "lists",
    MAY = "may",
    MEMBERS = "members",
    MINE = "mine",
    MY_PLACES = "my_places",
    NOTICES = "notices",
    PAGES = "pages",
    PERSON = "person",
    PINS = "pins",
    PLACE = "place",
    PLACE_FROM = "place_from",
    POLL = "poll",
    RANKED = "ranked",
    REPLIES = "replies",
    REQUESTS = "requests",
    ROLES = "roles",
    ROLES_OF = "roles_of",
    SEARCH = "search",
    SEARCH_IN = "search_in",
    STORIES = "stories",
    THREADS = "threads",
    TRENDING = "trending",
    TRENDS = "trends",
    UNREAD = "unread",
    VERSIONS = "versions",
    WELCOME = "welcome",
    WHENEVERS = "whenevers",
    WHO = "who",
    WHOM_TO_FOLLOW = "whom_to_follow",
}
