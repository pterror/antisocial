//! What kinds, facts, rules and acts there are at the moment, read from the database, which is the only place
//! that knows. Read again when the log shows that something was added.

use rustc_hash::FxHashMap;
use sqlx::{PgPool, Row};
use std::sync::Arc;

/// Columns that hold a thing and have no foreign key saying so, because what they say outlives the thing.
/// The schema has no other record of them.
const UNDECLARED: &[(&str, &[&str])] = &[
    ("thing", &["id"]),
    ("placed", &["actor"]),
    ("said_edit", &["actor"]),
    ("notice", &["actor", "item"]),
    ("history", &["thing", "actor"]),
    ("deed", &["who", "thing", "place"]),
    ("exchange", &["actor"]),
    ("member", &["actor"]),
    ("invited", &["actor"]),
    ("invite", &["actor"]),
    ("pinned", &["actor"]),
    ("between_us", &["people"]),
    ("connection", &["person"]),
    ("here", &["place", "person"]),
    ("rank_due", &["thing"]),
    ("filter", &["actor"]),
];

#[derive(Debug, Default)]
pub struct Table {
    pub oid: u32,
    /// As the schema's `short_name` has it.
    pub name: String,
    /// The columns whose values are things, and their numbers.
    pub things: Vec<(String, u16)>,
    /// The column naming the thing whose readers may read the row.
    pub about: Option<String>,
    pub kind: bool,
    pub kind_id: i32,
    /// A kind of place.
    pub holds: bool,
    /// Its primary key.
    pub key: Vec<String>,
    /// Something people say about a thing, one row for each who does.
    pub mark: bool,
    /// Ways to stand to something that its rows are: the name, the something's column, the person's.
    pub stands: Vec<(String, String, String)>,
    /// A fact whose rows go along with the thing they're about.
    pub shown: bool,
    /// When what a row says someone may, or what stands in a place, ends.
    pub until: Option<String>,
}

#[derive(Debug)]
pub struct Act {
    pub args: Vec<(String, u32)>,
    /// Whether what it answers with, if a number, is a thing.
    pub answers: Answers,
    /// Somebody's own code, which can take as long as they're let.
    pub theirs: bool,
}
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Answers {
    Thing,
    /// By somebody else's code, so it might be.
    Maybe,
    Other,
}

#[derive(Debug, Default)]
pub struct Catalog {
    pub tables: FxHashMap<u32, Arc<Table>>,
    names: FxHashMap<String, Arc<Table>>,
    pub acts: FxHashMap<String, Act>,
    /// Acts that whoever may do them may also see, and also notice.
    pub sees: Vec<String>,
    pub notices: Vec<String>,
}

pub const INT8: u32 = 20;
pub const INT8S: u32 = 1016;

impl Catalog {
    pub async fn read(db: &PgPool) -> sqlx::Result<Self> {
        let mut t = db.begin().await?;
        sqlx::query("set transaction isolation level repeatable read read only").execute(&mut *t).await?;
        let mut tables: FxHashMap<u32, Table> = FxHashMap::default();
        let mut columns: FxHashMap<(u32, String), u16> = FxHashMap::default();
        for r in sqlx::query(
            "select c.oid, case when n.nspname = 'public' then c.relname else n.nspname || '.' || c.relname end as name,
               array_agg(a.attname::text) as names, array_agg(a.attnum) as nums
             from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
             where c.relkind in ('r', 'p', 'v') and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') group by 1, 2",
        )
        .fetch_all(&mut *t)
        .await?
        {
            let oid = r.get::<sqlx::postgres::types::Oid, _>(0).0;
            let nums: Vec<i16> = r.get(3);
            for (name, num) in r.get::<Vec<String>, _>(2).into_iter().zip(nums) {
                columns.insert((oid, name), num as u16);
            }
            tables.insert(oid, Table { oid, name: r.get(1), ..Default::default() });
        }
        let names: FxHashMap<String, u32> = tables.values().map(|t| (t.name.clone(), t.oid)).collect();
        let mut add = |oid: u32, col: String| {
            if let (Some(t), Some(n)) = (tables.get_mut(&oid), columns.get(&(oid, col.clone())))
                && !t.things.iter().any(|c| c.1 == *n)
            {
                t.things.push((col, *n));
                return true;
            }
            false
        };
        for (table, cols) in UNDECLARED {
            for c in *cols {
                if let Some(oid) = names.get(*table) {
                    add(*oid, (*c).into());
                }
            }
        }
        // A column holds a thing if it points at `thing`, or at a column that does.
        let points: Vec<(sqlx::postgres::types::Oid, String, sqlx::postgres::types::Oid, String)> = sqlx::query_as(
            "select c.conrelid, a.attname::text, c.confrelid, b.attname::text from pg_constraint c
               join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
               join pg_attribute b on b.attrelid = c.confrelid and b.attnum = c.confkey[1]
             where c.contype = 'f' and cardinality(c.conkey) = 1",
        )
        .fetch_all(&mut *t)
        .await?;
        let mut known: std::collections::HashSet<(u32, String)> = [(names["thing"], "id".to_owned())].into();
        loop {
            let before = known.len();
            for (from, col, to, target) in &points {
                if known.contains(&(to.0, target.clone())) && known.insert((from.0, col.clone())) {
                    add(from.0, col.clone());
                }
            }
            if known.len() == before {
                break;
            }
        }
        // Who may read a table's rows is a policy on the table, `see`: whoever may see the thing in one column.
        for (oid, col) in sqlx::query_as::<_, (sqlx::postgres::types::Oid, String)>(
            "select p.polrelid, a.attname::text from pg_policy p
               join pg_depend d on d.classid = 'pg_policy'::regclass and d.objid = p.oid and d.refclassid = 'pg_class'::regclass and d.refobjid = p.polrelid
               join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
             where p.polname = 'see' and pg_get_expr(p.polqual, p.polrelid) ~ 'may_(read|i)[(]'",
        )
        .fetch_all(&mut *t)
        .await?
        {
            if let Some(t) = tables.get_mut(&oid.0) {
                t.about = Some(col);
            }
        }
        for (oid, id, holds) in sqlx::query_as::<_, (sqlx::postgres::types::Oid, i32, bool)>("select tbl::oid, id, holds from kind").fetch_all(&mut *t).await? {
            tables.entry(oid.0).and_modify(|t| (t.kind, t.kind_id, t.holds) = (true, id, holds));
        }
        for (oid, key) in sqlx::query_as::<_, (sqlx::postgres::types::Oid, Vec<String>)>(
            "select i.indrelid, array_agg(a.attname::text order by a.attnum) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indisprimary group by 1",
        )
        .fetch_all(&mut *t)
        .await?
        {
            tables.entry(oid.0).and_modify(|t| t.key = key);
        }
        for oid in sqlx::query_scalar::<_, sqlx::postgres::types::Oid>("select tbl::oid from mark").fetch_all(&mut *t).await? {
            tables.entry(oid.0).and_modify(|t| t.mark = true);
        }
        for oid in sqlx::query_scalar::<_, sqlx::postgres::types::Oid>("select tbl::oid from travels where shown").fetch_all(&mut *t).await? {
            tables.entry(oid.0).and_modify(|t| t.shown = true);
        }
        for name in ["may", "placed", "refuses", "mute"] {
            tables.entry(names[name]).and_modify(|t| t.until = Some("until".into()));
        }
        for (name, oid, who, person, until) in sqlx::query_as::<_, (String, sqlx::postgres::types::Oid, String, String, Option<String>)>(
            "select name, tbl::oid, who_col::text, person_col::text, until_col::text from standing",
        )
        .fetch_all(&mut *t)
        .await?
        {
            if name == "friend" {
                // A view over both sides of `approved`, so one side changing may change it for either.
                let of = tables.get_mut(&names["approved"]).unwrap();
                of.stands.push((name.clone(), "person".into(), "who".into()));
                of.stands.push((name, "who".into(), "person".into()));
            } else if let Some(t) = tables.get_mut(&oid.0) {
                t.stands.push((name, who, person));
                t.until = until.or(t.until.take());
            }
        }
        let mut acts = FxHashMap::default();
        for r in sqlx::query(
            "select a.name, coalesce(f.proargnames[1:f.pronargs], '{}') as names, array(select t from unnest(f.proargtypes) with ordinality x(t, n) order by n) as types, f.prorettype = 'int8'::regtype as number,
               r.rolsuper as ours, f.proowner = (select relowner from pg_class where oid = 'thing'::regclass) as owned
             from act a join pg_proc f on f.oid = a.fn join pg_roles r on r.oid = f.proowner",
        )
        .fetch_all(&mut *t)
        .await?
        {
            let name: String = r.get("name");
            let types: Vec<sqlx::postgres::types::Oid> = r.get("types");
            let args: Vec<(String, u32)> = r
                .get::<Vec<String>, _>("names")
                .into_iter()
                .map(|n| n.trim_end_matches('_').to_owned())
                .zip(types.iter().map(|t| t.0))
                .collect();
            let answers = if !r.get::<bool, _>("number") {
                Answers::Other
            } else if args.iter().any(|a| a.0 == "key") || name == "use_invite" {
                Answers::Thing
            } else if r.get::<bool, _>("ours") || r.get::<bool, _>("owned") {
                // An exchange's number, or that of something to be done later.
                Answers::Other
            } else {
                Answers::Maybe
            };
            acts.insert(name, Act { args, answers, theirs: !r.get::<bool, _>("ours") });
        }
        let imply = "select act from implies where also = $1";
        let sees = sqlx::query_scalar(imply).bind("see").fetch_all(&mut *t).await?;
        let notices = sqlx::query_scalar(imply).bind("notice").fetch_all(&mut *t).await?;
        t.commit().await?;
        let tables: FxHashMap<u32, Arc<Table>> = tables.into_iter().map(|(k, v)| (k, Arc::new(v))).collect();
        let names = tables.values().map(|t| (t.name.clone(), t.clone())).collect();
        Ok(Catalog { tables, names, acts, sees, notices })
    }

    pub fn table(&self, name: &str) -> Option<&Arc<Table>> {
        self.names.get(name)
    }

    /// A column by `table.column`, as rows of the log name it.
    pub fn column(&self, name: &str) -> Option<Column> {
        let (table, col) = name.rsplit_once('.')?;
        let t = self.table(table)?;
        Some(Column(t.oid, t.things.iter().find(|c| c.0 == col)?.1))
    }
}

impl Table {
    pub fn column(&self, name: &str) -> Option<u16> {
        self.things.iter().find(|c| c.0 == name).map(|c| c.1)
    }
    pub fn holds_thing(&self, column: &str) -> bool {
        self.things.iter().any(|c| c.0 == column)
    }
    /// A fact about things that nobody in particular said: a detail, a move in a game.
    pub fn plain_fact(&self) -> bool {
        self.about.is_some() && !self.kind && !self.mark && !matches!(&*self.name, "placed" | "is_a" | "refers" | "handle" | "tally" | "thing")
    }
}

/// A table and one of its columns that holds a thing.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Column(pub u32, pub u16);
