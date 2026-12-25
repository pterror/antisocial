//! Things are numbers in this database and keys everywhere else. Neither changes for as long as a thing is there, so
//! what's known of them can be kept until the log says that it's gone.

use quick_cache::sync::Cache;
use rustc_hash::FxHashMap;
use sqlx::PgPool;
use uuid::Uuid;

pub struct Keys {
    db: PgPool,
    key: Cache<i64, Uuid>,
    id: Cache<Uuid, i64>,
}

impl Keys {
    pub fn new(db: PgPool, size: usize) -> Self {
        Keys { db, key: Cache::new(size), id: Cache::new(size) }
    }

    pub fn pool(&self) -> &PgPool {
        &self.db
    }

    pub fn learn(&self, id: i64, key: Uuid) {
        if self.key.get(&id).is_none() {
            self.key.insert(id, key);
            self.id.insert(key, id);
        }
    }

    pub fn cached(&self, id: i64) -> Option<Uuid> {
        self.key.get(&id)
    }

    /// The keys of these things. One that's gone and that nobody here knew has none.
    pub async fn keys(&self, ids: impl IntoIterator<Item = i64>) -> sqlx::Result<FxHashMap<i64, Uuid>> {
        let (mut found, mut asked) = (FxHashMap::default(), vec![]);
        for id in ids {
            if found.contains_key(&id) {
                continue;
            }
            match self.key.get(&id) {
                Some(k) => {
                    found.insert(id, k);
                }
                None => asked.push(id),
            }
        }
        if !asked.is_empty() {
            for (id, key) in sqlx::query_as::<_, (i64, Uuid)>("select id, key from thing where id = any($1)").bind(&asked).fetch_all(&self.db).await? {
                self.learn(id, key);
                found.insert(id, key);
            }
        }
        Ok(found)
    }

    pub async fn ids(&self, keys: &[Uuid]) -> sqlx::Result<FxHashMap<Uuid, i64>> {
        let mut found: FxHashMap<Uuid, i64> = keys.iter().filter_map(|k| Some((*k, self.id.get(k)?))).collect();
        let asked: Vec<Uuid> = keys.iter().filter(|k| !found.contains_key(k)).copied().collect();
        if !asked.is_empty() {
            for (id, key) in sqlx::query_as::<_, (i64, Uuid)>("select id, key from thing where key = any($1)").bind(&asked).fetch_all(&self.db).await? {
                self.learn(id, key);
                found.insert(key, id);
            }
        }
        Ok(found)
    }

    /// The oldest thing this one points at as what it says (`how` is `text`).
    pub async fn said_by(&self, page: i64) -> sqlx::Result<Option<i64>> {
        sqlx::query_scalar("select t.id from refers r join thing t on t.id = r.target where r.thing = $1 and r.how = 'text' order by t.key limit 1")
            .bind(page)
            .fetch_optional(&self.db)
            .await
    }

    pub async fn id(&self, key: Uuid) -> sqlx::Result<Option<i64>> {
        Ok(self.ids(&[key]).await?.get(&key).copied())
    }
}
