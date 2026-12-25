//! What clients can open, and how each is asked for, made into what they get, and known to have changed.
//!
//! The queries themselves are those of `db/queries`. Around each goes one statement that also gives, from the
//! same snapshot, what every thing in the answer is, whether the person may look at all, and what their being
//! allowed to rests on.

use crate::catalog::Catalog;
use crate::config::Config;
use crate::db::Seen;
use crate::keys::Keys;
use rustc_hash::{FxHashMap, FxHashSet};
use serde_json::{Map, Value, json};
use sqlx::postgres::{PgArguments, PgRow};
use sqlx::types::chrono::{DateTime, Utc};
use sqlx::{Arguments, AssertSqlSafe, PgPool, Row as _};
use std::borrow::Cow;
use std::fmt::Write;
use std::sync::LazyLock;
use uuid::Uuid;
use world_db::queries as db;

/// How a view is kept up to date.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Live {
    /// The newest of a place. Those who have it open share what's kept about it.
    Tail,
    /// Things in a place, in another order or not up to its end.
    In,
    /// The newest of everywhere one follows.
    Feed,
    /// How much is new in some places. After the answer the client counts.
    Unread,
    /// Who is somewhere now, and who is around. Kept by `now`.
    Here,
    People,
    /// Edits to a text, each passed on as it comes.
    Text,
    /// Worked out again when something it follows changes, and only the difference sent.
    Again,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Thing,
    Things,
    Text,
    Texts,
    Int,
    Int4,
    Count,
    /// How many of the newest are looked at to answer.
    Among,
    /// Something more, only if it's asked for.
    Also,
    Real,
    Time,
    /// Yes unless they say no.
    Yes,
    /// A kind's name; the query takes its number.
    KindName,
}

/// Which rows of the log matter: those with one of these things in the column.
#[derive(Clone, Debug)]
pub enum Side {
    Me,
    Arg(usize),
    /// A column of the answer.
    Row(&'static str),
    /// Things that SQL gives, as an array.
    Sql(&'static str),
}

#[derive(Clone, Debug)]
pub struct Query {
    pub name: Cow<'static, str>,
    pub sql: Cow<'static, str>,
    /// After `$1`, who asks. The last tells whether it must be given.
    pub args: Vec<(&'static str, Kind, bool)>,
    pub live: Live,
    /// The columns that tell a row from the others. Without any, all of it does.
    pub ids: Vec<Cow<'static, str>>,
    /// The columns that hold things, besides `thing`; `a.b` is `b` in the object or objects in `a`.
    pub things: Vec<Cow<'static, str>>,
    /// Whether it has the columns of `card`, for a thing in `thing`.
    pub items: bool,
    /// SQL for the place a row is seen in, which people can have another name in.
    pub within: &'static str,
    /// Refused altogether without this: an act, on which argument, and whether on what's inside it.
    pub right: Option<(&'static str, usize, bool)>,
    /// SQL for the things from which up everything decides what may be seen, as an array.
    pub above: &'static str,
    pub when: Vec<(Cow<'static, str>, Side)>,
    pub sorted: bool,
    /// SQL for whether what's in a thing `t.id` that has rules of its own is given with it.
    pub pieces: &'static str,
}

/// What's only pointed at is there for whoever may see it by what becomes of it elsewhere, and so is what has rules of its
/// own and is in several places. So it's followed there: what they have, and what's kept from them among it.
macro_rules! pointed {
    ($place:literal, $places:literal, $where:literal, $count:literal) => {
        concat!(
            "array(select q.thing from q_ q where not q.shares) || array(select p.thing from placed p where ",
            $place,
            " and not p.shares and p.actor is distinct from $1 and ",
            $where,
            " and not exists (select 1 from q_ q where q.thing = p.thing)",
            " and p.pos >= (select case when count(*) < ",
            $count,
            " then 0 else min(q.pos) end from q_ q)) || ",
            ruled!($places, $where)
        )
    };
}
/// What has rules of its own in one of these places and is somewhere else too. Each is looked up by itself, or Postgres may
/// go through all of a place for them.
macro_rules! ruled {
    ($places:literal, $where:literal) => {
        concat!(
            "array(select x.thing from unnest(",
            $places,
            ") l(place) join apart_in a on a.place = l.place cross join lateral (select p.thing from placed p where p.place = a.place and p.thing = a.thing",
            " and p.shares and ",
            $where,
            " and exists (select 1 from placed e where e.thing = p.thing and e.place <> p.place and e.shares offset 0)",
            " and exists (select 1 from may m where m.thing = p.thing offset 0) offset 0) x)"
        )
    };
}
const IN_PLACE: &str = "array[$2::bigint] || array(select q.thing from q_ q where not q.shares)";
const NEWEST: &str = concat!("array[$2::bigint] || ", pointed!("p.place = $2", "array[$2::bigint]", "p.pos < coalesce($3, 9223372036854775807)", "$4"));
const FROM: &str = concat!(
    "array[$2::bigint] || array(select q.thing from q_ q where not q.shares) || array(select p.thing from placed p where p.place = $2 and not p.shares",
    " and p.actor is distinct from $1 and p.pos >= $3 and p.pos <= (select case when count(*) < $4 then 9223372036854775807 else max(q.pos) end from q_ q)",
    " and not exists (select 1 from q_ q where q.thing = p.thing)) || ",
    ruled!("array[$2::bigint]", "p.pos >= $3")
);
const ARRANGED: &str = concat!(
    "array[$2::bigint] || array(select q.thing from q_ q where not q.shares) || array(select p.thing from placed p where p.place = $2 and not p.shares",
    " and p.actor is distinct from $1 and p.rank > coalesce($3, '') and (select count(*) < $4 or p.rank <= max(q.rank) from q_ q)",
    " and not exists (select 1 from q_ q where q.thing = p.thing)) || ",
    ruled!("array[$2::bigint]", "p.rank > coalesce($3, '')")
);
/// With those that are kept from them, by rules of their own or because they're elsewhere.
const PAGES: &str = "$2::bigint || array(select q.thing from q_ q)
  || array(select w from within(array[$2::bigint]) w where exists (select 1 from may m where m.thing = w))
  || case when $6 then array(select p.thing from within(array[$2::bigint]) w join placed p on p.place = w and not p.shares and is_holding(p.thing)) else '{}' end";
const HOLDS: &str = "array[$2::bigint] || array(select p.thing from placed p where p.place = $2 and not p.shares and is_holding(p.thing))";
const FEED: &str = concat!(
    "array(select f.place from follow f where f.person = $1) || array_remove(array[$1::bigint], null) || ",
    pointed!(
        "p.place in (select f.place from follow f where f.person = $1)",
        "array(select f.place from follow f where f.person = $1)",
        "p.pos <= coalesce($2, 9223372036854775807)",
        "$4"
    )
);
const FEED_OF: &str = concat!(
    "array(select l.thing from placed l where l.place = $5) || $5 || ",
    pointed!(
        "p.place in (select l.thing from placed l where l.place = $5)",
        "array(select l.thing from placed l where l.place = $5)",
        "p.pos <= coalesce($2, 9223372036854775807)",
        "$4"
    )
);
const UNREAD: &str = concat!(
    "$2::bigint[] || array(select x.thing from unnest($2::bigint[]) w(place) left join seen s on s.person = $1 and s.place = w.place,
  lateral (select p.thing from placed p where p.place = w.place and not p.shares and p.pos > coalesce(s.upto, 0) order by p.pos limit $3) x) || ",
    ruled!("$2::bigint[]", "p.pos > coalesce((select s.upto from seen s where s.person = $1 and s.place = p.place), 0)")
);
const ARG: &str = "array[$2::bigint]";
const ALL: &str = "array(select q.thing from q_ q)";
const ALL_AND_ARG: &str = "$2::bigint || array(select q.thing from q_ q)";
const NOTHING: &str = "'{}'::bigint[]";

/// With what a placement says besides that it's there: whether that's for everyone, and until when.
fn placed(sql: &str, place: &str, also: &str) -> String {
    format!(
        "select x.*, {also}, p.plain, p.quiet, p.held, nullif(p.until, '-infinity') as until from (select row_number() over () as o_, y.* from ({sql}\n) y) x join placed p on p.thing = x.thing and p.place = {place} order by x.o_"
    )
}

fn query(name: &'static str, sql: impl Into<Cow<'static, str>>, args: &[(&'static str, Kind, bool)], live: Live) -> Query {
    Query {
        name: name.into(),
        sql: sql.into(),
        args: args.to_vec(),
        live,
        ids: vec!["thing".into()],
        things: vec!["thing".into()],
        items: false,
        within: "null::bigint",
        right: None,
        above: NOTHING,
        when: vec![],
        sorted: true,
        pieces: "can($1, 'see', t.id, true)",
    }
}

impl Query {
    fn ids(mut self, c: &[&'static str]) -> Self {
        self.ids = c.iter().map(|c| (*c).into()).collect();
        self
    }
    fn things(mut self, c: &[&'static str]) -> Self {
        self.things.extend(c.iter().map(|c| (*c).into()));
        self
    }
    fn items(mut self, within: &'static str) -> Self {
        (self.items, self.within) = (true, within);
        self
    }
    fn right(mut self, act: &'static str, arg: usize, inside: bool) -> Self {
        self.right = Some((act, arg, inside));
        self
    }
    fn above(mut self, sql: &'static str) -> Self {
        self.above = sql;
        self
    }
    fn when(mut self, on: &[(&'static str, Side)]) -> Self {
        self.when = on.iter().map(|(c, s)| ((*c).into(), s.clone())).collect();
        self
    }
    fn unsorted(mut self) -> Self {
        self.sorted = false;
        self
    }
}

pub static QUERIES: LazyLock<FxHashMap<&'static str, Query>> = LazyLock::new(|| {
    use Kind::*;
    use Side::*;
    let count = ("count", Count, false);
    let all = vec![
        query("place", placed(db::PLACE, "$2", "p.rank"), &[("place", Thing, true), ("before", Int, false), count, ("has", Texts, false), ("removed", Also, false)], Live::Tail)
            .items("$2::bigint").things(&["actor"]).right("see", 0, true).above(NEWEST),
        query("from", placed(db::PLACE_FROM, "$2", "p.rank"), &[("place", Thing, true), ("from", Int, true), count, ("removed", Also, false)], Live::Tail)
            .items("$2::bigint").things(&["actor"]).right("see", 0, true).above(FROM),
        query("arranged", placed(db::ARRANGED, "$2", "p.pos"), &[("place", Thing, true), ("after", Text, false), count], Live::In)
            .items("$2::bigint").things(&["actor"]).right("see", 0, true).above(ARRANGED),
        query("holds", format!(
                "select h.thing, p.rank, p.pos, p.actor, p.shares, p.quiet, p.plain, c.* from ({}\n) h join placed p on p.thing = h.thing and p.place = $2, lateral card($1, h.thing, $2) c order by p.rank nulls last, p.pos",
                db::HOLDS), &[("place", Thing, true)], Live::In)
            .items("$2::bigint").things(&["actor"]).right("see", 0, true).above(HOLDS),
        query("pages", format!("select g.*, c.* from ({}\n) g, lateral card($1, g.thing, g.place) c order by g.thing", db::PAGES),
                &[("place", Thing, true), ("styles", Texts, false), ("after", Thing, false), count, ("pointed", Also, false)], Live::Again)
            .items("q.place").things(&["place", "actor", "pointed.place", "pointed.actor"]).right("see", 0, true).above(PAGES)
            .when(&[("inner_place.place", Sql("array(select within(array[$2]))")), ("placed.thing", Row("thing")),
                ("placed.place", Sql("case when $6 then array(select within(array[$2])) else '{}' end"))]),
        query("feed", placed(db::FEED, "x.place", "p.rank"), &[("before", Int, false), ("before_thing", Thing, false), count, ("has", Texts, false)], Live::Feed)
            .items("q.place").ids(&["place", "thing"]).things(&["place", "actor"])
            .above(FEED)
            .when(&[("follow.person", Me), ("mute.person", Me),
                ("", Sql("array(select a from allowed($1, 'see', array(select f.place from follow f where f.person = $1) || array_remove(array[$1::bigint], null), true) a)"))]),
        query("unread", format!(
                "select u.* from ({}\n) u", db::UNREAD),
                &[("places", Things, true), ("stop", Int, false)], Live::Unread)
            .ids(&["place"]).things(&["place"]).above(UNREAD)
            .when(&[("seen.person", Me), ("mute.person", Me)]).unsorted(),
        // Who is there comes from `now`; this says whether they may be told.
        query("here", "select null::bigint as thing where false", &[("place", Thing, true), ("be", Yes, false), ("tell", Yes, false)], Live::Here)
            .right("see", 0, true).above(ARG),
        query("people", "select p as thing from unnest($2::bigint[]) p where can($1, 'notice', p)", &[("people", Things, true)], Live::People)
            .above(NOTHING),
        query("text", "select e.version, e.actor, e.format, translate(encode(e.edit, 'base64'), E'\\n', '') as edit from said_edit e where e.thing = $2 and e.version > coalesce($3, 0) and can($1, 'see', $2) order by e.version",
                &[("thing", Thing, true), ("after", Int, false)], Live::Text)
            .ids(&["version"]).things(&["actor"]).right("see", 0, false).above(ARG),

        query("thing", "select x.id as thing, c.* from unnest($2::bigint[]) with ordinality x(id, n), lateral card($1, x.id, null) c where x.id in (select a from allowed($1, 'see', $2) a) order by x.n",
                &[("things", Things, true)], Live::Again)
            .items("null::bigint").above("$2::bigint[]"),
        query("notices", db::NOTICES, &[("before", Time, false), count], Live::Again)
            .ids(&["at", "why", "actor", "about", "item"]).things(&["actor", "about", "item", "place", "within"])
            .above("array(select coalesce(q.item, q.about) from q_ q)")
            .when(&[("notice.person", Me), ("hears.person", Me), ("mute.person", Me), ("member.person", Me),
                ("refers.target", Sql("array(select m.of from member m where m.person = $1)")), ("placed.place", Sql("array(select h.place from heard_places($1) h)"))]),
        query("my_places", db::MY_PLACES, &[], Live::Again)
            .ids(&["place"]).things(&["place", "people.person", "pictures.picture"])
            .when(&[("member.person", Me), ("named.thing", Row("place")), ("member.of", Row("place")), ("pictured.thing", Row("place")), ("channel.thing", Row("place"))]),
        query("counts", db::COUNTS, &[("places", Things, true), ("among", Among, false)], Live::Again)
            .ids(&["place"]).things(&["place"]).above("$2::bigint[] || array(select x.thing from unnest($2::bigint[]) w, lateral (
                (select a.thing from apart_in a where a.place = w limit $3) union all (select p.thing from placed p where p.place = w and not p.shares order by p.pos desc limit $3)) x)")
            .when(&[("amount_in.place", Arg(0)), ("amount_of.place", Arg(0)), ("apart_in.place", Arg(0)), ("placed.place", Arg(0))]),
        query("members", format!("select m.person, m.name, m.handle, m.details, m.profile, m.picture, m.since, m.role, m.rank, m.color, m.moderates from ({}\n) m", db::MEMBERS),
                &[("place", Thing, true), ("after", Text, false), ("after_person", Thing, false), count], Live::Again)
            .ids(&["person"]).things(&["person", "role", "profile", "picture"]).right("members", 0, false).above(ARG)
            .when(&[("member.of", Arg(0)), ("known_as.place", Arg(0)), ("known_as.person", Row("person")), ("named.thing", Row("person")), ("named.thing", Row("profile")),
                ("pictured.thing", Row("person")), ("member.person", Row("person")), ("handle.thing", Row("person")), ("detail.thing", Row("person")),
                ("known_detail.place", Arg(0)), ("known_detail.person", Row("person"))]),
        query("roles_of", db::ROLES_OF, &[("place", Thing, true), ("person", Thing, true)], Live::Again)
            .ids(&["role"]).things(&["role", "actor"]).right("members", 0, false).above(ARG)
            .when(&[("member.person", Arg(1)), ("placed.place", Arg(0)), ("role.thing", Row("role")), ("named.thing", Row("role"))]),
        query("person", db::PERSON, &[("person", Thing, true), ("place", Thing, false)], Live::Again)
            .ids(&["id"]).things(&["id", "profile", "pictures.picture", "both_in", "both_know"]).right("see", 0, false).above(ARG)
            .when(&[("named.thing", Arg(0)), ("said.thing", Arg(0)), ("handle.thing", Arg(0)), ("pictured.thing", Arg(0)), ("detail.thing", Arg(0)),
                ("amount_in.place", Arg(0)), ("may.thing", Arg(0)),
                ("known_as.person", Arg(0)), ("follow.place", Arg(0)), ("follow.person", Arg(0)), ("approved.person", Arg(0)), ("approved.who", Arg(0)),
                ("named.thing", Row("profile")), ("said.thing", Row("profile")), ("pictured.thing", Row("profile"))]),
        query("replies", db::REPLIES, &[("thing", Thing, true), ("each", Int4, true), ("deep", Int4, true)], Live::Again)
            .items("null::bigint").things(&["parent"]).right("see", 0, false).above(ALL_AND_ARG)
            .when(&[("refers.target", Arg(0)), ("refers.target", Row("thing"))]),
        query("ranked", db::RANKED, &[("place", Thing, true), ("ranking", Text, true), ("after", Real, false), ("after_thing", Thing, false), count, ("since", Time, false), ("among", Among, false)], Live::Again)
            .items("$2::bigint").right("see", 0, true).above(ALL_AND_ARG)
            .when(&[("ranked.place", Arg(0)), ("placed.place", Arg(0)), ("ranks_by.place", Arg(0))]),
        query("backlinks", db::BACKLINKS, &[("thing", Thing, true), ("before", Thing, false), count], Live::Again)
            .ids(&["how", "thing"]).right("see", 0, false).above(ALL_AND_ARG)
            .when(&[("refers.target", Arg(0)), ("placed.thing", Arg(0))]),
        query("poll", db::POLL, &[("poll", Thing, true)], Live::Again)
            .ids(&["answer"]).things(&["answer"]).right("see", 0, false).above(ARG)
            .when(&[("chose.poll", Arg(0)), ("placed.place", Arg(0)), ("poll.thing", Arg(0)), ("named.thing", Row("answer"))]),
        query("events", db::EVENTS, &[("places", Things, true), ("from", Time, true), count], Live::Again)
            .items("q.place").ids(&["place", "thing"]).things(&["place"])
            .above("$2::bigint[] || array(select q.thing from q_ q) || array(select a.thing from apart_in a join event e on e.thing = a.thing where a.place = any ($2))")
            .when(&[("placed.place", Arg(0)), ("event.thing", Row("thing"))]),
        query("layout", db::LAYOUT, &[("place", Thing, true)], Live::Again)
            .ids(&["layout", "key", "mine"]).right("see", 0, false).above(ARG)
            .when(&[("part.place", Arg(0)), ("part_mine.person", Me)]),
        query("may", db::MAY, &[("thing", Thing, true), ("acts", Texts, true)], Live::Again)
            .ids(&["act"]).above(ARG),
        query("have", db::HAVE, &[], Live::Again)
            .when(&[("holds.holder", Me), ("amount.holder", Me), ("holds.thing", Row("thing"))]),
        query("held", db::HELD, &[("place", Thing, true)], Live::Again)
            .items("$2::bigint").things(&["actor"]).right("arrange", 0, false).above(ARG)
            .when(&[("placed.place", Arg(0))]),
        query("requests", db::REQUESTS, &[], Live::Again)
            .ids(&["what", "person", "place"]).things(&["person", "place"])
            .when(&[("follow.place", Me), ("approved.who", Me), ("approved.person", Me), ("invited.person", Me),
                ("asked.to", Sql("array(select m.of from member m where m.person = $1)"))]),
        query("copying", db::COPYING, &[count], Live::Again)
            .ids(&["key"]).things(&["what", "place", "lacks.needs", "lacks.thing"]).when(&[("copying.actor", Me)]),
        query("stories", db::STORIES, &[], Live::Again)
            .ids(&["person"]).things(&["person"])
            .above("array(select f.place from follow f where f.person = $1)")
            .when(&[("follow.person", Me), ("viewed.person", Me), ("placed.place", Sql("array(select f.place from follow f where f.person = $1)"))]),
        query("deeds", db::DEEDS, &[("place", Thing, true), ("before", Int, false), count], Live::Again)
            .ids(&["id"]).things(&["who", "place", "other", "whose"]).right("moderate", 0, false).above(ARG)
            .when(&[("deed_in.place", Arg(0))]),
        query("filters", db::FILTERS, &[("place", Thing, true)], Live::Again)
            .ids(&["id"]).things(&["actor"]).right("rule", 0, false).above(ARG).when(&[("filter.place", Arg(0))]),
        query("whenevers", db::WHENEVERS, &[("place", Thing, false)], Live::Again)
            .ids(&["id"]).things(&["person", "place"]).above("array_remove(array[$2::bigint], null)")
            .when(&[("whenever.person", Me), ("whenever.place", Arg(0))]),
        query("versions", db::VERSIONS, &[("thing", Thing, true)], Live::Again)
            .ids(&["at", "what", "op"]).things(&["actor", "was.thing"]).right("see", 0, false).above(ARG).when(&[("history.thing", Arg(0))]),

        // As of when they're asked: something new doesn't come into them by itself, and what's in them is kept up to date.
        query("trends", db::TRENDS, &[("place", Thing, true), ("since", Time, true), count], Live::Again)
            .ids(&["tag"]).things(&["tag"]).right("see", 0, true).above(ARG),
        query("trending", db::TRENDING, &[("since", Time, true), count, ("among", Among, false)], Live::Again).ids(&["word"]),
        query("whom_to_follow", db::WHOM_TO_FOLLOW, &[count, ("among", Among, false)], Live::Again)
            .items("null::bigint").things(&["followed_by"]).above(ALL),
        query("search", db::SEARCH, &[("words", Text, false), ("by", Thing, false), ("kind", KindName, false), ("before", Thing, false), count,
                ("has", Texts, false), ("mentions", Thing, false), ("since", Time, false), ("until", Time, false), ("best", Text, false), ("among", Among, false), ("excerpts", Int4, false)], Live::Again)
            .items("null::bigint").things(&["places"]).above(ALL),
        query("search_in", db::SEARCH_IN, &[("words", Text, false), ("places", Things, true), ("by", Thing, false), ("before", Thing, false), count,
                ("has", Texts, false), ("mentions", Thing, false), ("since", Time, false), ("until", Time, false), ("best", Text, false), ("among", Among, false), ("excerpts", Int4, false)], Live::Again)
            .items("q.place").things(&["place"]).above(ALL).when(&[("words.thing", Arg(1))]),
        // What a code leads to is for whoever has the code, so no right is asked.
        query("invite", db::INVITE, &[("code", Text, true)], Live::Again)
            .ids(&["place"]).things(&["place", "actor", "pictures.picture"])
            .when(&[("invite.to", Row("place")), ("invites_paused.place", Row("place")), ("named.thing", Row("place")), ("pictured.thing", Row("place")), ("member.person", Me)]),
        query("find", db::FIND, &[("start", Text, true), count], Live::Again),

        query("pins", db::PINS, &[("place", Thing, true)], Live::Again)
            .items("$2::bigint").things(&["actor"]).right("see", 0, true).above("$2::bigint || array(select p.thing from pinned p where p.place = $2)").when(&[("pinned.place", Arg(0))]),
        query("invites", db::INVITES, &[("place", Thing, true)], Live::Again)
            .ids(&["code"]).things(&["actor", "roles"]).right("invite", 0, false).above(ARG).when(&[("invite.to", Arg(0)), ("invites_paused.place", Arg(0))]),
        query("roles", db::ROLES, &[("place", Thing, true)], Live::Again)
            .ids(&["role"]).things(&["role", "includes.who"]).right("members", 0, false).above(ARG)
            .when(&[("placed.place", Arg(0)), ("role.thing", Row("role")), ("named.thing", Row("role")), ("member.of", Row("role")), ("includes.of", Row("role")), ("may.thing", Arg(0))]),
        query("emojis", db::EMOJIS, &[("places", Things, true)], Live::Again)
            .ids(&["emoji"]).things(&["emoji", "place", "actor"]).above("$2::bigint[]").when(&[("emoji.place", Arg(0))]),
        query("banned", db::BANNED, &[("place", Thing, true)], Live::Again)
            .ids(&["person"]).things(&["person", "deed.who"]).right("expel", 0, false).above(ARG).when(&[("may.thing", Arg(0))]),
        query("lists", db::LISTS, &[("person", Thing, true), ("thing", Thing, false)], Live::Again)
            .ids(&["list"]).things(&["list"]).right("see", 0, false).above(ARG)
            .when(&[("member.person", Arg(0)), ("placed.place", Row("list")), ("named.thing", Row("list")), ("list.thing", Row("list"))]),
        query("labels", db::LABELS, &[("place", Thing, true)], Live::Again)
            .ids(&["label"]).things(&["label"]).right("see", 0, true).above(ARG)
            .when(&[("placed.place", Arg(0)), ("label.thing", Row("label")), ("named.thing", Row("label")), ("label_limit.place", Arg(0))]),
        query("labeled", placed(db::LABELED, "$2", "p.rank"), &[("place", Thing, true), ("label", Thing, true), ("before", Int, false), count], Live::Again)
            .items("$2::bigint").things(&["actor"]).right("see", 0, true).above(IN_PLACE).when(&[("labeled.label", Arg(1))]),
        query("threads", db::THREADS, &[("place", Thing, true), ("closed", Yes, false), count], Live::Again)
            .things(&["actor", "on", "under", "newest", "newest_by"]).right("see", 0, true)
            .above("$2::bigint || array(select q.thing from q_ q) || array(select c.thing from channel c where c.under = $2 and exists (select 1 from may m where m.thing = c.thing))")
            .when(&[("channel.under", Arg(0)), ("channel.thing", Row("thing")), ("placed.place", Row("thing")), ("said.thing", Row("newest")), ("member.of", Row("thing")), ("named.thing", Row("thing"))]),
        query("follows", db::FOLLOWS, &[("person", Thing, true), ("they", Yes, false), ("before", Time, false), count], Live::Again)
            .ids(&["person"]).things(&["person"]).right("see", 0, true).above(ARG).when(&[("follow.person", Arg(0)), ("follow.place", Arg(0))]),
        query("welcome", db::WELCOME, &[("place", Thing, true)], Live::Again)
            .ids(&[]).things(&["channels", "asks.poll", "asks.options.answer", "asks.options.roles"]).right("see", 0, false).above(ARG)
            .when(&[("welcome.place", Arg(0)), ("guideline.place", Arg(0)), ("asks.place", Arg(0)), ("starts_with.place", Arg(0)), ("agreed.place", Arg(0))]),
        query("epochs", db::EPOCHS, &[("place", Thing, true)], Live::Again)
            .ids(&["epoch"]).things(&["actor", "readers"]).right("see", 0, true).above(ARG).when(&[("epoch_key.place", Arg(0))]),
        query("feed_of", placed(db::FEED_OF, "x.place", "p.rank"), &[("before", Int, false), ("before_thing", Thing, false), count, ("list", Thing, true), ("has", Texts, false)], Live::Feed)
            .items("q.place").ids(&["place", "thing"]).things(&["place", "actor"])
            .above(FEED_OF)
            .when(&[("placed.place", Arg(3)), ("mute.person", Me),
                ("", Sql("array(select a from allowed($1, 'see', array(select l.thing from placed l where l.place = $5 and l.plain and (select can($1, 'see', $5, true))), true) a)"))]),
        query("made", db::MINE, &[("after", Thing, false), count], Live::Again)
            .items("null::bigint").things(&["places.place"]),
    ];
    all.into_iter()
        .map(|q| {
            (
                match q.name {
                    Cow::Borrowed(n) => n,
                    _ => unreachable!(),
                },
                q,
            )
        })
        .collect()
});

/// What's one person's alone: the table, whose column, and what tells its rows apart.
const OWN: &[(&str, &str, &str, &[&str])] = &[
    ("setting", "setting", "person", &["about", "key"]),
    ("mute", "mute", "person", &["who"]),
    ("hears", "hears", "person", &["place", "why"]),
    ("seen", "seen", "person", &["place"]),
    ("follow", "follow", "person", &["place"]),
    ("approved", "approved", "person", &["who"]),
    ("approved_me", "approved", "who", &["person"]),
    ("refuses", "refuses", "person", &["who", "act"]),
    ("member", "member", "person", &["of"]),
    ("invited", "invited", "person", &["to"]),
    ("asked", "asked", "person", &["to"]),
    ("known_as", "known_as", "person", &["place"]),
    ("known_detail", "known_detail", "person", &["place", "label"]),
    ("ignored", "ignored", "person", &["who"]),
    ("later", "later", "person", &["id"]),
    ("part_mine", "part_mine", "person", &["place", "layout", "key"]),
    ("amount", "amount", "holder", &["unit"]),
];

#[derive(Debug)]
pub enum Refusal {
    /// A code of the schema's, or one of its kind, and words for people.
    No(&'static str, String),
    Broken(sqlx::Error),
}
impl Refusal {
    /// A code, and words for whoever asked, which say nothing about what broke.
    pub fn words(self) -> (&'static str, String) {
        match self {
            Refusal::No(code, why) => (code, why),
            Refusal::Broken(e) => {
                tracing::warn!("the database: {e}");
                ("AN503", "this didn't work; it may later".into())
            }
        }
    }
}
impl From<sqlx::Error> for Refusal {
    fn from(e: sqlx::Error) -> Self {
        Refusal::Broken(e)
    }
}
pub fn bad(why: impl Into<String>) -> Refusal {
    Refusal::No("AN400", why.into())
}
pub fn nothing() -> Refusal {
    Refusal::No("AN404", "there is nothing here".into())
}

#[derive(Clone, Debug)]
pub enum Val {
    Thing(Option<i64>),
    Things(Vec<i64>),
    Text(Option<String>),
    Texts(Vec<String>),
    Int(Option<i64>),
    Int4(Option<i32>),
    Real(Option<f64>),
    Time(Option<DateTime<Utc>>),
    Yes(bool),
    /// The arguments of somebody's function.
    Json(Value),
    /// How many rows somebody's function may give.
    Rows(i32),
}

/// One view as somebody asked for it.
#[derive(Clone, Debug)]
pub struct Asked {
    pub query: std::sync::Arc<Query>,
    pub vals: Vec<Val>,
    /// Run in the person's name, since it's somebody else's code.
    pub theirs: bool,
    /// What it was asked by, where the query goes by which tables there are, and the catalog that it was made from.
    pub made: Option<std::sync::Arc<Made>>,
}

#[derive(Debug)]
pub struct Made {
    pub view: String,
    pub args: Value,
    pub from: std::sync::Arc<Catalog>,
}

pub fn uuid(v: &Value) -> Option<Uuid> {
    Uuid::parse_str(v.as_str()?).ok()
}

impl Asked {
    pub async fn read(view: &str, args: &Value, catalog: &std::sync::Arc<Catalog>, keys: &Keys, config: &Config) -> Result<Asked, Refusal> {
        let mut asked = Self::put(view, args, catalog, keys, config).await?;
        if !QUERIES.contains_key(view) {
            asked.made = Some(Made { view: view.to_owned(), args: args.clone(), from: catalog.clone() }.into());
        }
        Ok(asked)
    }

    /// The same by the tables there are now, if that can be another.
    pub async fn renewed(&self, catalog: &std::sync::Arc<Catalog>, keys: &Keys, config: &Config) -> Result<Option<Asked>, Refusal> {
        match self.made.as_ref().filter(|m| !std::sync::Arc::ptr_eq(&m.from, catalog)) {
            Some(m) => Self::read(&m.view, &m.args, catalog, keys, config).await.map(Some),
            None => Ok(None),
        }
    }

    async fn put(view: &str, args: &Value, catalog: &Catalog, keys: &Keys, config: &Config) -> Result<Asked, Refusal> {
        let max_rows = config.max_rows;
        let empty = Map::new();
        let given = args.as_object().unwrap_or(&empty);
        let word = |k: &str| given.get(k).and_then(Value::as_str).ok_or_else(|| bad(format!("{view} needs \"{k}\"")));
        let mut wants = given.clone();
        let query = match view {
            "mine" => {
                let of = word("of")?;
                let (_, table, person, ids) = OWN.iter().find(|o| o.0 == of).ok_or_else(nothing)?;
                wants.remove("of");
                let t = catalog.table(table).ok_or_else(nothing)?;
                let mut q = self::query("mine", format!("select to_jsonb(x.*) as theirs_ from \"{table}\" x where x.\"{person}\" = $1"), &[], Live::Again)
                    .ids(ids)
                    .unsorted();
                q.things = t.things.iter().map(|c| c.0.clone().into()).collect();
                q.when = vec![(format!("{table}.{person}").into(), Side::Me)];
                q
            }
            "who" => {
                let fact = catalog.table(word("fact")?).filter(|t| t.mark).ok_or_else(nothing)?.clone();
                let about = fact.about.clone().unwrap_or_default();
                let mut q =
                    self::query("who", db::WHO, &[("thing", Kind::Thing, true), ("fact", Kind::Text, true), ("count", Kind::Count, false)], Live::Again)
                        .ids(&["person", "said"])
                        .right("see", 0, false)
                        .above(ARG)
                        .unsorted();
                q.things = vec!["person".into()];
                q.things.extend(fact.things.iter().map(|c| format!("said.{}", c.0).into()));
                q.when = vec![(format!("{}.{about}", fact.name).into(), Side::Arg(0))];
                q
            }
            "facts" => {
                let fact = catalog.table(word("fact")?).filter(|t| t.plain_fact()).ok_or_else(nothing)?.clone();
                wants.remove("fact");
                let about = fact.about.clone().unwrap_or_default();
                let mut q = self::query(
                    "facts",
                    // Its columns can have any names, so they're kept apart from ours.
                    format!("select to_jsonb(x.*) as theirs_ from {} x where x.{} = $2 and can($1, 'see', $2) limit $3", dotted(&fact.name), quoted(&about)),
                    &[("thing", Kind::Thing, true), ("count", Kind::Count, false)],
                    Live::Again,
                )
                .right("see", 0, false)
                .above(ARG)
                .unsorted();
                q.ids = fact.key.iter().map(|c| c.clone().into()).collect();
                q.things = fact.things.iter().map(|c| c.0.clone().into()).collect();
                q.when = vec![(format!("{}.{about}", fact.name).into(), Side::Arg(0))];
                q
            }
            _ => match QUERIES.get(view) {
                Some(q) => q.clone(),
                None => return function(view, given, catalog, keys, max_rows).await,
            },
        };
        let mut found = vec![];
        for (_, v) in &wants {
            found.extend(uuid(v));
            found.extend(v.as_array().into_iter().flatten().filter_map(uuid));
        }
        let ids = keys.ids(&found).await?;
        if let ("text", Some(page)) = (view, wants.remove("page").filter(|v| !v.is_null())) {
            // What it says is a thing of its own: the oldest that it points at so, if several began at once. Whether
            // that may be seen is asked of it, as if it had been given.
            let page = uuid(&page).and_then(|k| ids.get(&k)).ok_or_else(nothing)?;
            let text = keys.said_by(*page).await?.ok_or_else(nothing)?;
            return Ok(Asked {
                query: query.into(),
                vals: vec![Val::Thing(Some(text)), Val::Int(given.get("after").and_then(Value::as_i64))],
                theirs: false,
                made: None,
            });
        }
        let mut vals = vec![];
        for (name, kind, need) in &query.args {
            let v = wants.remove(*name).filter(|v| !v.is_null());
            if v.is_none() && *need {
                return Err(bad(format!("{view} needs \"{name}\"")));
            }
            let wrong = || bad(format!("\"{name}\" is not what {view} takes"));
            macro_rules! take {
                ($f:expr) => {
                    match &v {
                        None => None,
                        Some(v) => Some($f(v).ok_or_else(wrong)?),
                    }
                };
            }
            let thing = |v: &Value| uuid(v).map(|k| ids.get(&k).copied());
            vals.push(match kind {
                Kind::Thing => match take!(thing) {
                    Some(None) => return Err(nothing()),
                    id => Val::Thing(id.flatten()),
                },
                // One that isn't there is left out, as one that may not be seen is.
                Kind::Things => Val::Things(
                    take!(|v: &Value| v.as_array()?.iter().map(thing).collect::<Option<Vec<_>>>()).unwrap_or_default().into_iter().flatten().collect(),
                ),
                Kind::Text => Val::Text(take!(|v: &Value| v.as_str().map(str::to_owned))),
                Kind::Texts => {
                    Val::Texts(take!(|v: &Value| v.as_array()?.iter().map(|v| v.as_str().map(str::to_owned)).collect::<Option<Vec<_>>>()).unwrap_or_default())
                }
                Kind::Int => Val::Int(take!(Value::as_i64)),
                Kind::Int4 => Val::Int4(Some(take!(Value::as_i64).unwrap_or(0).clamp(0, max_rows) as i32)),
                Kind::Count => Val::Int(Some(take!(Value::as_i64).unwrap_or(50).clamp(0, max_rows))),
                Kind::Among => Val::Int(Some(take!(Value::as_i64).unwrap_or(config.look_at).clamp(1, config.look_at))),
                Kind::Real => Val::Real(take!(Value::as_f64)),
                Kind::Time => Val::Time(take!(|v: &Value| v.as_str()?.parse().ok())),
                Kind::Yes => Val::Yes(take!(Value::as_bool).unwrap_or(true)),
                Kind::Also => Val::Yes(take!(Value::as_bool).unwrap_or(false)),
                Kind::KindName => Val::Int4(match take!(|v: &Value| v.as_str().map(str::to_owned)) {
                    Some(k) => Some(catalog.table(&k).filter(|t| t.kind).ok_or_else(nothing)?.kind_id),
                    None => None,
                }),
            });
        }
        if let Some(k) = wants.keys().next() {
            return Err(bad(format!("{view} has no \"{k}\"")));
        }
        Ok(Asked { query: query.into(), vals, theirs: false, made: None })
    }

    pub fn thing(&self, arg: usize) -> Option<i64> {
        match self.vals.get(arg) {
            Some(Val::Thing(t)) => *t,
            _ => None,
        }
    }
    pub fn things(&self, arg: usize) -> &[i64] {
        match self.vals.get(arg) {
            Some(Val::Things(t)) => t,
            Some(Val::Thing(Some(t))) => std::slice::from_ref(t),
            _ => &[],
        }
    }
    pub fn given(&self, name: &str) -> bool {
        self.query.args.iter().position(|a| a.0 == name).is_some_and(|n| !matches!(self.vals[n], Val::Int(None)))
    }
    pub fn yes(&self, name: &str) -> bool {
        self.query.args.iter().position(|a| a.0 == name).is_some_and(|n| matches!(self.vals[n], Val::Yes(true)))
    }
    /// What all it shows has to have.
    pub fn has(&self) -> &[String] {
        match self.query.args.iter().position(|a| a.0 == "has").map(|n| &self.vals[n]) {
            Some(Val::Texts(t)) => t,
            _ => &[],
        }
    }
    /// Whether it shows what was removed and keeps its place.
    pub fn removed(&self) -> bool {
        self.query.args.iter().position(|a| a.0 == "removed").is_some_and(|n| matches!(self.vals[n], Val::Yes(true)))
    }
    pub fn count(&self) -> i64 {
        let n = self.query.args.iter().position(|a| a.1 == Kind::Count);
        match n.map(|n| &self.vals[n]) {
            Some(Val::Int(Some(n))) => *n,
            _ => i64::MAX,
        }
    }
    pub fn set_count(&mut self, to: i64) {
        if let Some(n) = self.query.args.iter().position(|a| a.1 == Kind::Count) {
            self.vals[n] = Val::Int(Some(to));
        }
    }
}

/// Whether something that has these is one that `wanted` asks for, as `has_all` in the database.
pub fn has_all(has: Option<&Value>, wanted: &[String]) -> bool {
    let has = |w: &str| has.and_then(Value::as_array).into_iter().flatten().any(|h| h == w);
    wanted.iter().all(|w| w.split('|').any(&has))
}

pub fn quoted(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}
pub fn dotted(name: &str) -> String {
    match name.split_once('.') {
        Some((s, n)) => format!("{}.{}", quoted(s), quoted(n)),
        None => quoted(name),
    }
}

/// Something a maker wrote to be asked by name (`add_read`).
async fn function(view: &str, given: &Map<String, Value>, catalog: &Catalog, keys: &Keys, max_rows: i64) -> Result<Asked, Refusal> {
    let found = sqlx::query(
        "select coalesce(f.proargnames[1:f.pronargs], '{}') as names, array(select t from unnest(f.proargtypes) with ordinality x(t, n) order by n) as types, c.oid as returns, m.schema::text as schema
         from reading q join pg_proc f on f.oid = q.fn join pg_type t on t.oid = f.prorettype left join pg_class c on c.oid = t.typrelid left join maker_role m on m.role = f.proowner
         where q.name = $1",
    )
    .bind(view)
    .fetch_optional(keys.pool())
    .await?;
    let f = found.ok_or_else(nothing)?;
    let types: Vec<sqlx::postgres::types::Oid> = f.get("types");
    let params: Vec<(String, u32)> =
        f.get::<Vec<String>, _>("names").into_iter().map(|n| n.trim_end_matches('_').to_owned()).zip(types.iter().map(|t| t.0)).collect();
    let mut args = Value::Object(given.clone());
    to_ids(&mut args, &params, keys, true).await?;
    let returns = f.get::<Option<sqlx::postgres::types::Oid>, _>("returns").and_then(|o| catalog.tables.get(&o.0).cloned());
    let mut q = query(
        "function",
        format!("select r.r as theirs_ from read_as($1, '{}', $2, $4) r(r) where $3::bigint[] is not null", view.replace('\'', "''")),
        &[],
        Live::Again,
    );
    q.name = view.to_owned().into();
    if let Some(t) = &returns {
        q.ids = t.key.iter().map(|c| c.clone().into()).collect();
        q.things = t.things.iter().map(|c| c.0.clone().into()).collect();
    } else {
        q.ids = vec![];
    }
    // What it reads can't be known. Its maker's own tables are the likeliest.
    if let Some(schema) = f.get::<Option<String>, _>("schema") {
        q.when = catalog.tables.values().filter(|t| t.name.starts_with(&format!("{schema}."))).map(|t| (t.name.clone().into(), Side::Me)).collect();
    }
    // It may say something else once their rights to what it was asked about change.
    let above: Vec<i64> = params.iter().filter(|p| p.1 == crate::catalog::INT8).filter_map(|p| args.get(&p.0)?.as_i64()).collect();
    q.above = "$3::bigint[]";
    Ok(Asked {
        query: q.into(),
        vals: vec![Val::Json(args), Val::Things(above), Val::Rows(max_rows.clamp(0, i32::MAX as i64) as i32)],
        theirs: true,
        made: None,
    })
}

/// Puts this database's numbers for the keys in an act's arguments: everywhere, or only in lists, which
/// `perform_as` looks for by reading every thing there is.
pub async fn to_ids(args: &mut Value, params: &[(String, u32)], keys: &Keys, all: bool) -> Result<(), Refusal> {
    let Some(o) = args.as_object_mut() else { return Err(bad("the arguments are an object")) };
    let mut found = vec![];
    let is = |k: &str, t: u32| params.iter().any(|p| p.0 == k && p.1 == t);
    for (k, v) in o.iter() {
        if is(k, crate::catalog::INT8S) {
            found.extend(v.as_array().into_iter().flatten().filter_map(uuid));
        } else if all && is(k, crate::catalog::INT8) {
            found.extend(uuid(v));
        }
    }
    if found.is_empty() {
        return Ok(());
    }
    let ids = keys.ids(&found).await?;
    let put = |v: &mut Value| {
        if let Some(k) = uuid(v) {
            *v = json!(ids.get(&k).ok_or_else(nothing)?);
        }
        Ok::<_, Refusal>(())
    };
    for (k, v) in o.iter_mut() {
        if is(k, crate::catalog::INT8S) {
            for v in v.as_array_mut().into_iter().flatten() {
                put(v)?;
            }
        } else if all && is(k, crate::catalog::INT8) {
            put(v)?;
        }
    }
    Ok(())
}

/// What tells a row from the others of its view.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum RowId {
    Key(Uuid),
    Text(Box<str>),
}
impl RowId {
    pub fn parse(s: &str) -> RowId {
        match Uuid::parse_str(s) {
            Ok(k) if s.len() == 36 => RowId::Key(k),
            _ => RowId::Text(s.into()),
        }
    }
    pub fn json(&self) -> Value {
        match self {
            RowId::Key(k) => json!(k),
            RowId::Text(t) => json!(t),
        }
    }
}

/// A thing as someone who may see it does.
#[derive(Clone, Debug)]
pub struct Item {
    pub id: i64,
    pub key: Uuid,
    /// Who wrote it.
    pub author: Option<i64>,
    /// Whose it is, which is somebody else if they copied it: rights and refusals go by this.
    pub owner: Option<i64>,
    /// It has rules of its own.
    pub ruled: bool,
    pub holds: bool,
    pub value: Map<String, Value>,
    /// What's shown along with it.
    pub parts: Vec<(i64, Uuid)>,
    /// What it points at that not everyone who sees it may see.
    pub apart: Vec<i64>,
    /// What was left out of it and of what's shown in it, since its asker may not see it, or it's for many at once.
    pub fuller: Vec<Fuller>,
}

/// A thing that points at others this was asked without, those, and its `refers` and `is` with them.
/// Or one that has others with it that have rules of their own, those, and its `parts` and `has` with them.
#[derive(Debug, Clone)]
pub struct Fuller {
    pub thing: i64,
    pub key: Uuid,
    pub those: Vec<i64>,
    pub rest: Map<String, Value>,
    /// Those are in it, which is only for who may see what's in it.
    pub within: bool,
}

#[derive(Debug)]
pub struct AnswerRow {
    pub id: RowId,
    pub version: u64,
    pub json: String,
    /// Before its columns were turned into keys, those that `Side::Row` names.
    pub columns: Vec<(&'static str, i64)>,
    pub thing: Option<i64>,
    pub place: Option<i64>,
    pub pos: i64,
    pub shares: bool,
    /// Its place shows it to whoever may see into the place.
    pub plain: bool,
    pub item: Option<Item>,
    /// Everything but the item.
    pub rest: Map<String, Value>,
}

/// A person's name and picture, everywhere or in a place that has others for them.
#[derive(Clone, Debug)]
pub struct Named {
    pub who: i64,
    pub json: Value,
}

#[derive(Debug, Default)]
pub struct Answer {
    /// It was read from tables that had changed since the catalog it was put together by: it's of no use.
    pub stale: bool,
    pub ok: bool,
    /// When not: whether they may at least know it is there.
    pub sees: bool,
    pub seen: Seen,
    pub refusers: Vec<i64>,
    pub above: Vec<i64>,
    pub follows: Vec<Vec<i64>>,
    pub rows: Vec<AnswerRow>,
    pub people: Vec<Named>,
}

const CARD: [&str; 12] = ["key", "author", "author_name", "made_at", "dated", "name", "body", "kinds", "counts", "mine", "profile", "edited_at"];

/// The statement for a query: the query, and from the same snapshot everything else about its answer.
pub fn statement(q: &Query, lsn: &str, parts: usize, catalog: &str) -> String {
    let mut s = format!("with recursive q_ as materialized (select row_number() over () as n_, q.* from ({}\n) q),\n", q.sql.trim());
    if q.items {
        // Pieces are placed when the thing is made, so they are the first in it and there's no need to look further.
        write!(s, "i_ as materialized (select array_agg(distinct q.thing) as a from q_ q where q.key is not null),
p_ as materialized (select b.parent, b.part, b.pos, b.rank, b.own, b.sees, c.* from i_, unnest(i_.a) t(id)
  cross join lateral (select p.place as parent, p.thing as part, p.pos, p.rank, p.shares, o.own, case when o.own then {sees} else true end as sees
    from (select * from placed f where f.place = t.id order by f.pos limit {parts}) p, lateral (select exists (select 1 from may m where m.thing = p.thing) as own) o
    where p.quiet and p.plain
      and (not p.shares or (select h.author from thing h where h.id = p.thing) is not distinct from (select h.author from thing h where h.id = t.id))) b
  left join lateral card($1, b.part, null) c on b.shares and b.sees
  where not exists (select 1 from is_a a join kind k on k.id = a.kind and k.holds where a.thing = t.id)
    and (not exists (select 1 from may m where m.thing = t.id) or {pieces})),
a_ as materialized (select array(select unnest(i_.a) from i_ union select p.part from p_ p where p.key is not null) as a),
w_ as (select distinct x.who, x.place from (select q.author, {w} from q_ q{actor} union all select p.author, null::bigint from p_ p union all select c.actor, null::bigint from i_, copied c where c.thing = any (i_.a)) x(who, place) where x.who is not null),\n",
            w = q.within,
            pieces = q.pieces,
            // What's for many at once says all of it, for `answer` to take apart.
            sees = if q.name == "shared" { "true" } else { "coalesce(can($1, 'see', p.thing), false)" },
            actor = if q.things.iter().any(|t| t == "actor") { format!(" union all select q.actor, {} from q_ q", q.within) } else { String::new() },
        ).unwrap();
    }
    write!(
        s,
        "up_(t) as (select unnest({}) union select p.place from up_ u join placed p on p.thing = u.t and p.shares)
select {} as ok, {} as sees, pg_current_snapshot()::text as snapshot, {lsn}::text as lsn, refusers($1) as refusers,
  exists (select 1 from shaped h where not pg_visible_in_snapshot(h.xid, '{catalog}')) as stale, (select array_agg(u.t) from up_ u) as above,
  (select jsonb_agg(to_jsonb(q.*) - '{{n_,o_}}'::text[] order by q.n_) from q_ q) as rows",
        if q.above.is_empty() { NOTHING } else { q.above },
        match q.right {
            Some((act, arg, inside)) => format!("can($1, '{act}', ${}, {inside})", arg + 2),
            None => "true".into(),
        },
        match q.right {
            Some((act, arg, _)) if act != "see" => format!("can($1, 'see', ${})", arg + 2),
            _ => "false".into(),
        },
    )
    .unwrap();
    for (n, (_, side)) in q.when.iter().enumerate() {
        if let Side::Sql(sql) = side {
            write!(s, ", {sql} as f{n}").unwrap();
        }
    }
    if q.items {
        // What it has only by a file that's kept from them is told apart: for many at once, by any with rules of its own.
        write!(s, ",
  (select jsonb_agg(jsonb_build_array(w.thing, w.has, case when 'file' = any (w.has) then array(
      select y from placed p join media m on m.thing = p.thing join file f on f.hash = m.file, unnest(array['file', case split_part(f.type, '/', 1) when 'audio' then 'sound' else split_part(f.type, '/', 1) end]) y
      where p.place = w.thing group by y having bool_and((not p.shares or exists (select 1 from may r where r.thing = p.thing)) and not {sees}) order by y) else '{{}}' end,
      case when 'file' = any (w.has) then array(select p.thing from placed p join media m on m.thing = p.thing where p.place = w.thing and (not p.shares or exists (select 1 from may r where r.thing = p.thing))) else '{{}}' end))
    from a_, words w, lateral (select w.thing as id) t where w.thing = any (a_.a) and w.has <> '{{}}' and (not exists (select 1 from may m where m.thing = w.thing) or {pieces})) as has",
            sees = if q.name == "shared" { "false" } else { "coalesce(can($1, 'see', p.thing), false)" },
            pieces = q.pieces).unwrap();
        s.push_str(",
  (select jsonb_agg(to_jsonb(p) order by p.rank nulls last, p.pos) from p_ p) as parts,
  (select jsonb_agg(jsonb_build_array(r.thing, r.kind, r.row_)) from a_, rows_of(a_.a) r) as kinds,
  (select jsonb_agg(jsonb_build_array(f.thing, f.fact, f.row_)) from a_, facts_of(a_.a) f) as facts,
  (select jsonb_agg(jsonb_build_array(c.thing, h.author, c.actor, c.at)) from a_, copied c join thing h on h.id = c.thing where c.thing = any (a_.a)) as copied,
  (select jsonb_agg(jsonb_build_array(g.thing, jsonb_build_object('at', g.at, 'by', case when g.own then 'author' else 'other' end))) from a_, gone g where g.thing = any (a_.a)) as removed,
  (select jsonb_agg(jsonb_build_array(r.thing, r.how, r.target) order by r.how, r.target) from a_, refers r where r.thing = any (a_.a)) as refers,
  (select jsonb_agg(jsonb_build_array(x.thing, x.part, jsonb_build_object('epoch', x.epoch, 'format', x.format, 'cipher', encode(x.cipher, 'base64')))) from a_, sealed x where x.thing = any (a_.a)) as sealed,
  (select jsonb_agg(jsonb_build_array(m.thing, jsonb_build_object('type', f.type, 'size', f.size, 'arrived', f.arrived))) from a_, media m join file f on f.hash = m.file where m.thing = any (a_.a)) as files,
  (select array_agg(distinct m.thing) from a_, may m where m.thing = any (a_.a)) as ruled,
  (select jsonb_agg(jsonb_build_array(w.who, w.place, server.called(w.who, null), case when known_at(w.who, w.place) is not null then server.called(w.who, w.place) end)) from w_ w) as people");
    }
    s
}

pub struct Asker<'a> {
    pub db: &'a PgPool,
    /// For what isn't ours, which can take its time.
    pub makers: &'a PgPool,
    pub keys: &'a Keys,
    pub catalog: &'a Catalog,
    pub lsn: &'a str,
    pub parts: usize,
}

impl Asker<'_> {
    pub async fn ask(&self, me: Option<i64>, asked: &Asked) -> Result<Answer, Refusal> {
        let q = &asked.query;
        let mut inside = None;
        if q.name == "search_in" {
            // Looked up before, so that the search is planned for how many places these are.
            let mut all = asked.clone();
            all.vals[1] = Val::Things(sqlx::query_scalar("select within($1)").bind(asked.things(1)).fetch_all(self.db).await?);
            inside = Some(all);
        }
        let asked = inside.as_ref().unwrap_or(asked);
        let sql = statement(q, self.lsn, self.parts, &self.catalog.snapshot);
        let mut args = PgArguments::default();
        args.add(me).map_err(sqlx::Error::Encode)?;
        for v in &asked.vals {
            match v {
                Val::Thing(v) | Val::Int(v) => args.add(v),
                Val::Things(v) => args.add(v),
                Val::Text(v) => args.add(v),
                Val::Texts(v) => args.add(v),
                Val::Int4(v) => args.add(v),
                Val::Real(v) => args.add(v),
                Val::Time(v) => args.add(v),
                Val::Yes(v) => args.add(v),
                Val::Json(v) => args.add(v),
                Val::Rows(v) => args.add(v),
            }
            .map_err(sqlx::Error::Encode)?;
        }
        let once = matches!(&*q.name, "search" | "search_in") || asked.theirs;
        // How common the words are decides how a search is best run, so it's planned for them each time.
        let query = sqlx::query_with(AssertSqlSafe(sql), args).persistent(!once);
        if !asked.theirs {
            let row = query.fetch_one(self.db).await?;
            return self.answer(q, row, me).await;
        }
        // Nothing of it is to stay, not even word that it sent.
        let mut t = self.makers.begin().await?;
        let row = query.fetch_one(&mut *t).await;
        t.rollback().await?;
        self.answer(q, row.map_err(crate::acts::refusal)?, me).await
    }

    pub async fn answer(&self, q: &Query, row: PgRow, me: Option<i64>) -> Result<Answer, Refusal> {
        let ids = |c: &str| row.try_get::<Option<Vec<i64>>, _>(c).map(Option::unwrap_or_default);
        let list = |c: &str| {
            row.try_get::<Option<Value>, _>(c).map(|v| match v {
                Some(Value::Array(a)) => a,
                _ => vec![],
            })
        };
        let mut a = Answer {
            stale: row.try_get("stale")?,
            ok: row.try_get::<Option<bool>, _>("ok")?.unwrap_or(false),
            sees: row.try_get::<Option<bool>, _>("sees")?.unwrap_or(false),
            seen: Seen::parse(row.try_get("snapshot")?, row.try_get("lsn")?),
            refusers: ids("refusers")?,
            above: ids("above")?,
            ..Default::default()
        };
        if !a.ok || a.stale {
            return Ok(a);
        }
        for (n, (_, side)) in q.when.iter().enumerate() {
            a.follows.push(match side {
                Side::Sql(_) => ids(&format!("f{n}"))?,
                Side::Me => me.into_iter().collect(),
                _ => vec![],
            });
        }
        let rows = list("rows")?;
        let mut wanted: Vec<i64> = vec![];
        let mut items: FxHashMap<i64, Item> = FxHashMap::default();
        let (mut parts, mut people) = (vec![], vec![]);
        if q.items {
            (parts, people) = (list("parts")?, list("people")?);
            let mut kinds = list("kinds")?;
            for r in rows.iter().chain(&parts) {
                let id = r["part"].as_i64().or_else(|| r["thing"].as_i64());
                if let (Some(id), Some(key)) = (id, uuid(&r["key"])) {
                    self.keys.learn(id, key);
                    items.entry(id).or_insert_with(|| self.item(id, key, r));
                }
            }
            for k in &mut kinds {
                let table = self.catalog.table(k[1].as_str().unwrap_or(""));
                let Some(item) = k[0].as_i64().and_then(|id| items.get_mut(&id)) else { continue };
                let (Some(name), Some(row)) = (k[1].as_str().map(str::to_owned), k[2].as_object_mut()) else { continue };
                row.remove("thing");
                item.holds |= table.is_some_and(|t| t.holds);
                item.value["is"][&name] = Value::Object(std::mem::take(row));
            }
            for mut f in list("facts")? {
                let Some(item) = f[0].as_i64().and_then(|id| items.get_mut(&id)) else { continue };
                let Some(name) = f[1].as_str().map(str::to_owned) else { continue };
                if let Some(rows) = item.value["is"].as_object_mut().map(|is| is.entry(name).or_insert_with(|| json!([]))).and_then(Value::as_array_mut) {
                    rows.push(f[2].take());
                }
            }
            for (name, column) in [("refers", "refers"), ("sealed", "sealed")] {
                for mut r in list(column)? {
                    let Some(item) = r[0].as_i64().and_then(|id| items.get_mut(&id)) else { continue };
                    if name == "refers" {
                        let v = json!({"how": r[1], "to": r[2]});
                        item.value.entry("refers").or_insert_with(|| json!([])).as_array_mut().unwrap().push(v);
                    } else {
                        let part = r[1].as_str().unwrap_or("").to_owned();
                        item.value.entry("sealed").or_insert_with(|| json!({}))[part] = r[2].take();
                    }
                }
            }
            for mut r in list("files")? {
                let Some(media) = r[0].as_i64().and_then(|id| items.get_mut(&id)).and_then(|i| i.value["is"]["media"].as_object_mut()) else { continue };
                if let Value::Object(file) = r[1].take() {
                    media.extend(file);
                }
            }
            for r in list("has")? {
                let Some(i) = r[0].as_i64().and_then(|id| items.get_mut(&id)) else { continue };
                let hidden = r[2].as_array().map(Vec::as_slice).unwrap_or_default();
                let has: Vec<&Value> = r[1].as_array().into_iter().flatten().filter(|h| !hidden.contains(h)).collect();
                if !has.is_empty() {
                    i.value.insert("has".into(), json!(has));
                }
                // Files with rules from elsewhere: whether it has them is each one's own question.
                let those: Vec<i64> = r[3].as_array().into_iter().flatten().filter_map(Value::as_i64).collect();
                i.ruled |= !those.is_empty();
                i.apart.extend(&those);
                if q.name == "shared" && !hidden.is_empty() {
                    i.fuller.push(Fuller { thing: i.id, key: i.key, those, rest: Map::from_iter([("has".to_owned(), r[1].clone())]), within: true });
                }
            }
            for r in list("copied")? {
                if let Some(i) = r[0].as_i64().and_then(|id| items.get_mut(&id)) {
                    i.owner = r[1].as_i64();
                    i.value.insert("copied".into(), json!({"by": r[2], "at": r[3]}));
                }
            }
            for r in list("removed")? {
                if let Some(i) = r[0].as_i64().and_then(|id| items.get_mut(&id)) {
                    i.value.insert("removed".into(), r[1].clone());
                }
            }
            for id in ids("ruled")? {
                if let Some(i) = items.get_mut(&id) {
                    i.ruled = true;
                }
            }
            for i in items.values_mut() {
                self.each_thing(&mut i.value, &mut |v| wanted.extend(v.as_i64()));
            }
            self.leave_out(me, q.name == "shared", &mut items).await?;
            for p in &people {
                wanted.extend([&p[0], &p[1], &p[2]["picture"], &p[2]["profile"], &p[3]["picture"], &p[3]["profile"]].iter().filter_map(|v| v.as_i64()));
            }
            wanted.extend(parts.iter().filter_map(|p| p["part"].as_i64()));
        }
        let mut rows: Vec<Map<String, Value>> = rows
            .into_iter()
            .filter_map(|r| match r {
                Value::Object(mut o) => match o.remove("theirs_") {
                    None => Some(o),
                    Some(Value::Object(o)) => Some(o),
                    Some(v) => Some(Map::from_iter([("value".to_owned(), v)])),
                },
                _ => None,
            })
            .collect();
        for r in &mut rows {
            at_paths(r, &q.things, &mut |v| wanted.extend(v.as_i64()));
        }
        let keys = self.keys.keys(wanted).await?;
        // A thing that's gone leaves nothing to point at.
        let mut put = |v: &mut Value| *v = v.as_i64().and_then(|id| keys.get(&id)).map_or(Value::Null, |k| json!(k));
        for i in items.values_mut() {
            self.each_thing(&mut i.value, &mut put);
            for f in &mut i.fuller {
                self.each_thing(&mut f.rest, &mut put);
            }
        }
        // What each has that isn't for everyone who sees what's in it, and all it has, in turn.
        let mut own: FxHashMap<i64, (Vec<i64>, Vec<Value>)> = FxHashMap::default();
        for p in parts.iter().filter(|p| p["own"] == true) {
            let (parent, part) = (p["parent"].as_i64().unwrap_or(0), p["part"].as_i64().unwrap_or(0));
            if let Some(i) = items.get_mut(&parent) {
                i.ruled = true;
                i.apart.push(part);
            }
            if q.name == "shared" {
                own.entry(parent).or_default().0.push(part);
            }
        }
        for p in &mut parts {
            let (parent, part) = (p["parent"].as_i64().unwrap_or(0), p["part"].as_i64().unwrap_or(0));
            let Some(key) = keys.get(&part) else { continue };
            if p["sees"] == false {
                continue;
            }
            let mut v = json!({"thing": key, "pos": p["pos"], "rank": p["rank"]});
            let mut apart = (vec![], vec![]);
            // One that's only pointed at isn't shown by this, whether or not it's in the answer for another reason.
            if let Some(i) = items.get(&part).filter(|_| p["key"].is_string()) {
                // Not in turn with what's in that, whether or not that's in the answer as well.
                let mut item = i.value.clone();
                item.remove("parts");
                v["item"] = Value::Object(item);
                if p["own"] == true && q.name == "shared" {
                    // It goes only to those who see all of these, and what they point at.
                    for f in i.fuller.iter().filter(|f| f.thing == part && !f.within) {
                        v["item"].as_object_mut().unwrap().extend(f.rest.clone());
                        own.get_mut(&parent).unwrap().0.extend(&f.those);
                    }
                }
                apart = (i.apart.clone(), i.fuller.iter().filter(|f| f.thing == part).cloned().collect());
            }
            if let Some(o) = own.get_mut(&parent) {
                o.1.push(v.clone());
                if p["own"] == true {
                    continue;
                }
            }
            if let Some(i) = items.get_mut(&parent) {
                i.ruled |= !apart.0.is_empty();
                i.apart.extend(apart.0);
                i.fuller.extend(apart.1);
                i.value.entry("parts").or_insert_with(|| json!([])).as_array_mut().unwrap().push(v);
                if p["key"].is_string() {
                    i.parts.push((part, *key));
                }
            }
        }
        for (parent, (those, all)) in own {
            let Some(i) = items.get_mut(&parent) else { continue };
            let key = i.key;
            let f = match i.fuller.iter_mut().position(|f| f.within && f.thing == parent) {
                Some(n) => &mut i.fuller[n],
                None => {
                    i.fuller.push(Fuller { thing: parent, key, those: vec![], rest: Map::new(), within: true });
                    i.fuller.last_mut().unwrap()
                }
            };
            f.those.extend(those);
            f.those.sort_unstable();
            f.those.dedup();
            f.rest.insert("parts".into(), Value::Array(all));
        }
        let mut general = FxHashSet::default();
        for p in &people {
            let Some(who) = p[0].as_i64() else { continue };
            let key = |v: &Value| v.as_i64().and_then(|id| keys.get(&id));
            if general.insert(who) {
                a.people.push(Named { who, json: called(key(&p[0]), None, &p[2], &key) });
            }
            if p[3].is_object() {
                a.people.push(Named { who, json: called(key(&p[0]), key(&p[1]), &p[3], &key) });
            }
        }
        let columns: Vec<&'static str> = q.when.iter().filter_map(|w| if let Side::Row(c) = w.1 { Some(c) } else { None }).collect();
        for mut r in rows {
            let thing = r.get("thing").and_then(Value::as_i64);
            let place = r.get("place").and_then(Value::as_i64);
            let columns = columns.iter().filter_map(|c| Some((*c, r.get(*c)?.as_i64()?))).collect();
            at_paths(&mut r, &q.things, &mut put);
            let mut item = None;
            if q.items {
                CARD.iter().for_each(|c| {
                    r.remove(*c);
                });
                // As good as `shares` and the item, and what it answers is in the item.
                r.remove("open");
                r.remove("reply_to");
                item = thing.and_then(|t| items.get(&t)).cloned();
                // A file has itself, unless it was put there quietly, as something that another has.
                if let Some(i) = item.as_mut().filter(|_| r.get("quiet") != Some(&Value::Bool(true)))
                    && let Some(kind) = i.value["is"]["media"]["type"].as_str().and_then(|t| t.split('/').next())
                {
                    let kind = if kind == "audio" { "sound" } else { kind }.to_owned();
                    let mut has: Vec<String> = i.value.get("has").and_then(|h| serde_json::from_value(h.clone()).ok()).unwrap_or_default();
                    has.extend(["file".to_owned(), kind]);
                    has.sort_unstable();
                    has.dedup();
                    i.value.insert("has".into(), json!(has));
                }
            }
            let plain = r.remove("plain") == Some(Value::Bool(true));
            if plain {
                r.remove("held");
                r.remove("until");
            }
            let id = match &q.ids[..] {
                [c] if r.get(&**c).and_then(uuid).is_some() => RowId::Key(uuid(&r[&**c]).unwrap()),
                [] => RowId::Text(format!("{:016x}", xxhash_rust::xxh3::xxh3_64(json!(r).to_string().as_bytes())).into()),
                cs => RowId::Text(
                    cs.iter()
                        .map(|c| match &r.get(&**c) {
                            Some(Value::String(s)) => s.clone(),
                            None | Some(Value::Null) => String::new(),
                            Some(v) => v.to_string(),
                        })
                        .collect::<Vec<_>>()
                        .join("/")
                        .into(),
                ),
            };
            let mut whole = r.clone();
            if let Some(i) = &item {
                whole.insert("item".into(), Value::Object(i.value.clone()));
            }
            let json = Value::Object(whole).to_string();
            a.rows.push(AnswerRow {
                id,
                version: xxhash_rust::xxh3::xxh3_64(json.as_bytes()),
                json,
                columns,
                thing,
                place,
                pos: r.get("pos").and_then(Value::as_i64).unwrap_or(0),
                shares: r.get("shares") == Some(&Value::Bool(true)),
                plain,
                item,
                rest: r,
            });
        }
        Ok(a)
    }

    fn item(&self, id: i64, key: Uuid, r: &Value) -> Item {
        let mut value = Map::new();
        let mut is = json!({});
        for (column, kind) in [("name", "named"), ("body", "said")] {
            if !r[column].is_null() {
                is[kind] = json!({column: r[column]});
            }
        }
        if !r["body"].is_null() && !r["edited_at"].is_null() {
            is["said"]["edited_at"] = r["edited_at"].clone();
        }
        value.insert("author".into(), r["author"].clone());
        value.insert("made_at".into(), r["made_at"].clone());
        value.insert("is".into(), is);
        for c in ["dated", "counts"] {
            if !r[c].is_null() {
                value.insert(c.into(), r[c].clone());
            }
        }
        if !r["mine"].is_null() {
            value.insert("mine".into(), r["mine"].clone());
        }
        Item {
            id,
            key,
            author: r["author"].as_i64(),
            owner: r["author"].as_i64(),
            ruled: false,
            holds: false,
            value,
            parts: vec![],
            apart: vec![],
            fuller: vec![],
        }
    }

    /// Takes out of items what they point at that the asker may not see.
    async fn leave_out(&self, me: Option<i64>, shared: bool, items: &mut FxHashMap<i64, Item>) -> sqlx::Result<()> {
        let (mut from, mut to) = (vec![], vec![]);
        for (id, i) in items.iter_mut() {
            self.each_pointer(&mut i.value, &mut |v| {
                if let Some(t) = v.as_i64() {
                    from.push(*id);
                    to.push(t);
                }
            });
        }
        if from.is_empty() {
            return Ok(());
        }
        let apart: Vec<(i64, i64, bool)> =
            sqlx::query_as("select \"from\", \"to\", may from pointed_at($1, $2, $3)").bind(me).bind(from).bind(to).fetch_all(self.db).await?;
        for (id, to, _) in &apart {
            if let Some(i) = items.get_mut(id) {
                // As with rules of its own: what it says is each one's own question.
                i.ruled = true;
                i.apart.push(*to);
            }
        }
        // What nobody is refused who isn't signed in may still be refused to someone, by who made it.
        let hidden: Vec<(i64, i64)> = apart.into_iter().filter(|a| shared || !a.2).map(|a| (a.0, a.1)).collect();
        for (id, _) in &hidden {
            let Some(i) = items.get_mut(id).filter(|i| i.fuller.iter().all(|f| f.within)) else { continue };
            let those: Vec<i64> = hidden.iter().filter(|h| h.0 == *id).map(|h| h.1).collect();
            let rest = ["refers", "is"].iter().filter_map(|k| Some(((*k).to_owned(), i.value.get(*k)?.clone()))).collect();
            self.each_pointer(&mut i.value, &mut |v| {
                if v.as_i64().is_some_and(|t| those.contains(&t)) {
                    *v = Value::Null;
                }
            });
            if let Some(refers) = i.value.get_mut("refers").and_then(Value::as_array_mut) {
                refers.retain(|r| !r["to"].is_null());
                if refers.is_empty() {
                    i.value.remove("refers");
                }
            }
            i.fuller.push(Fuller { thing: *id, key: i.key, those, rest, within: false });
        }
        Ok(())
    }

    /// Everything an item says it points at.
    fn each_pointer(&self, item: &mut Map<String, Value>, f: &mut dyn FnMut(&mut Value)) {
        for r in item.get_mut("refers").and_then(Value::as_array_mut).into_iter().flatten() {
            f(&mut r["to"]);
        }
        for (kind, row) in item.get_mut("is").and_then(Value::as_object_mut).into_iter().flatten() {
            match row {
                Value::Array(rows) => rows.iter_mut().for_each(|r| self.of_table(kind, r, f)),
                row => self.of_table(kind, row, f),
            }
        }
    }
    /// Everything in an item that is a thing.
    fn each_thing(&self, item: &mut Map<String, Value>, f: &mut dyn FnMut(&mut Value)) {
        if let Some(v) = item.get_mut("author") {
            f(v);
        }
        if let Some(v) = item.get_mut("copied").and_then(|c| c.get_mut("by")) {
            f(v);
        }
        self.each_pointer(item, f);
        if let Some(m) = item.get_mut("mine") {
            self.marks(m, f);
        }
    }
    /// What someone said about a thing, as `marks_of` gives it.
    pub fn marks(&self, marks: &mut Value, f: &mut dyn FnMut(&mut Value)) {
        for m in marks.as_array_mut().into_iter().flatten() {
            let what = m["what"].as_str().unwrap_or("").to_owned();
            // A place they point at it from, which isn't a table of its own.
            if what == "kept" {
                f(&mut m["place"]);
                continue;
            }
            self.of_table(&what, m, f);
        }
    }
    fn of_table(&self, table: &str, row: &mut Value, f: &mut dyn FnMut(&mut Value)) {
        let (Some(t), Some(row)) = (self.catalog.table(table), row.as_object_mut()) else { return };
        for (c, _) in &t.things {
            match row.get_mut(c) {
                Some(Value::Array(a)) => a.iter_mut().for_each(&mut *f),
                Some(v) if v.is_number() => f(v),
                _ => {}
            }
        }
    }
}

/// How clients get what the server's function `called` says of someone.
pub fn called<'a>(person: Option<&Uuid>, place: Option<&Uuid>, v: &Value, key: &dyn Fn(&Value) -> Option<&'a Uuid>) -> Value {
    let mut m = json!({"person": person, "name": v["name"], "picture": key(&v["picture"])});
    for k in ["handle", "details"] {
        if !v[k].is_null() {
            m[k] = v[k].clone();
        }
    }
    if let Some(p) = place {
        m["place"] = json!(p);
    }
    if let Some(p) = key(&v["profile"]) {
        m["profile"] = json!(p);
    }
    m
}

/// Every value at these places in a row.
fn at_paths(r: &mut Map<String, Value>, paths: &[Cow<'static, str>], f: &mut dyn FnMut(&mut Value)) {
    fn at(v: &mut Value, path: &str, f: &mut dyn FnMut(&mut Value)) {
        match v {
            Value::Array(a) => a.iter_mut().for_each(|v| at(v, path, f)),
            Value::Object(o) if !path.is_empty() => {
                let (outer, inner) = path.split_once('.').unwrap_or((path, ""));
                if let Some(v) = o.get_mut(outer) {
                    at(v, inner, f);
                }
            }
            Value::Number(_) if path.is_empty() => f(v),
            _ => {}
        }
    }
    for p in paths {
        let (outer, inner) = p.split_once('.').unwrap_or((p, ""));
        if let Some(v) = r.get_mut(outer) {
            at(v, inner, f);
        }
    }
}
