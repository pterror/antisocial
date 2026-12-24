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
    DEEDS = "deeds",
    EVENTS = "events",
    FEED = "feed",
    FILTERS = "filters",
    FIND = "find",
    HAVE = "have",
    HELD = "held",
    HERE = "here",
    HOLDS = "holds",
    LAYOUT = "layout",
    MAY = "may",
    MEMBERS = "members",
    MINE = "mine",
    MY_PLACES = "my_places",
    NOTICES = "notices",
    PERSON = "person",
    PLACE_FROM = "place_from",
    PLACE = "place",
    POLL = "poll",
    RANKED = "ranked",
    REPLIES = "replies",
    REQUESTS = "requests",
    SEARCH_IN = "search_in",
    SEARCH = "search",
    STORIES = "stories",
    TRENDS = "trends",
    UNREAD = "unread",
    VERSIONS = "versions",
    WHENEVERS = "whenevers",
    WHO = "who",
}
