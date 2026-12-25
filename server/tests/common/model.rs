//! What a client keeps of its views, by nothing but the messages: `PROTOCOL.md` as code.

use super::*;
use std::collections::BTreeMap;

#[derive(Default)]
pub struct Model {
    pub views: BTreeMap<i64, View>,
    /// Whose own aren't new to them.
    pub me: Option<Uuid>,
}
pub struct View {
    /// The place it is of, or for a feed those it's from.
    pub place: Option<Uuid>,
    pub places: Option<Vec<Value>>,
    pub rows: BTreeMap<String, Value>,
    /// Of rows that are still as an answer gave them.
    pub versions: BTreeMap<String, Value>,
    pub refused: bool,
    /// Answered since it was opened. Whatever comes before that is of a moment before the answer's.
    pub ready: bool,
    /// For a view of only some of a place.
    pub only: Option<fn(&serde_json::Map<String, Value>) -> bool>,
    /// It shows what was removed and keeps its place.
    pub removed: bool,
}

impl View {
    /// The row a thing in a place is, if it belongs here, and whether this is a feed.
    fn id(&self, place: &Value, thing: &Value) -> Option<(String, bool)> {
        let thing = thing.as_str().unwrap();
        // A refused view is closed, whatever still comes for others.
        if self.refused || !self.ready {
            return None;
        }
        if let Some(ps) = &self.places {
            return ps.contains(place).then(|| (format!("{}/{thing}", place.as_str().unwrap()), true));
        }
        (self.place.map(|p| json!(p)).as_ref() == Some(place)).then(|| (thing.to_owned(), false))
    }
}

impl Model {
    /// `old` is what was kept of it from before, whose versions it was opened with.
    pub fn open(&mut self, n: i64, place: Option<Uuid>, only: Option<fn(&serde_json::Map<String, Value>) -> bool>, old: Option<View>) {
        let old = old.unwrap_or(View {
            place,
            places: None,
            rows: Default::default(),
            versions: Default::default(),
            refused: false,
            ready: false,
            only,
            removed: false,
        });
        // What has no version wasn't said to be had, so if it's still there it comes again.
        let rows = old.rows.into_iter().filter(|r| old.versions.contains_key(&r.0)).collect();
        self.views.insert(n, View { place, places: old.places, rows, versions: old.versions, refused: false, ready: false, only, removed: false });
    }

    pub fn take(&mut self, m: &Value) {
        if let Some(n) = m.get("view").and_then(Value::as_i64) {
            let Some(v) = self.views.get_mut(&n) else { return };
            v.ready = true;
            if m.get("refused").is_some() {
                v.rows.clear();
                v.versions.clear();
                v.refused = true;
                return;
            }
            if let Some(p) = m.get("places") {
                v.places = Some(p.as_array().unwrap().clone());
            }
            if m["whole"] == true {
                v.rows.clear();
                v.versions.clear();
            }
            for r in m["rows"].as_array().unwrap() {
                v.rows.insert(r[0].as_str().unwrap().into(), r[2].clone());
                v.versions.insert(r[0].as_str().unwrap().into(), r[1].clone());
            }
            for g in m.get("gone").and_then(Value::as_array).into_iter().flatten() {
                v.rows.remove(g.as_str().unwrap());
                v.versions.remove(g.as_str().unwrap());
            }
        } else if let Some(p) = m.get("new") {
            self.count(p, m);
        } else if let Some(p) = m.get("in") {
            self.count(p, m);
            let mut row = m.as_object().unwrap().clone();
            row.remove("in");
            row.remove("people");
            for v in self.views.values_mut() {
                let Some((id, feed)) = v.id(p, &m["thing"]) else { continue };
                let mut row = row.clone();
                if feed {
                    row.insert("place".into(), p.clone());
                }
                if v.only.is_some_and(|only| !only(&row)) || !v.removed && row.get("item").is_some_and(|i| i.get("removed").is_some()) {
                    v.rows.remove(&id);
                    v.versions.remove(&id);
                    continue;
                }
                v.versions.remove(&id);
                v.rows.insert(id, row.into());
            }
        } else if let Some(p) = m.get("out") {
            for v in self.views.values_mut() {
                if let Some((id, _)) = v.id(p, &m["thing"]) {
                    v.rows.remove(&id);
                    v.versions.remove(&id);
                }
            }
        } else if let Some(t) = m.get("gone") {
            for v in self.views.values_mut().filter(|v| v.ready) {
                v.rows.retain(|_, r| r["thing"] != *t);
                v.versions.retain(|id, _| v.rows.contains_key(id));
            }
        } else if let Some(t) = m.get("mine") {
            self.each(t, &mut |i, _| put(i, "mine", &m["marks"]));
        } else if let Some(t) = m.get("thing") {
            self.each(t, &mut |i, part| {
                for (k, v) in m.as_object().unwrap() {
                    match &**k {
                        "thing" | "people" => {}
                        // What's in a thing, and what there is of that, is only shown where the thing is a row.
                        "parts" | "has" if part => {}
                        "is" => {
                            for (kind, row) in v.as_object().unwrap() {
                                if row.is_null() {
                                    i["is"].as_object_mut().unwrap().remove(kind);
                                } else {
                                    i["is"][kind] = row.clone();
                                }
                            }
                        }
                        _ => put(i, k, v),
                    }
                }
            });
        }
    }

    /// What's `unread` goes up by what comes after the last that was counted.
    fn count(&mut self, place: &Value, m: &Value) {
        for v in self.views.values_mut().filter(|v| v.ready) {
            let id = place.as_str().unwrap();
            let Some(row) = v.rows.get_mut(id).filter(|r| r.get("n").is_some()) else { continue };
            if m["pos"].as_i64() <= row["last"].as_i64() {
                continue;
            }
            row["last"] = m["pos"].clone();
            if m["quiet"] != true && m["actor"] != json!(self.me) {
                row["n"] = json!(row["n"].as_i64().unwrap() + 1);
            }
            v.versions.remove(id);
        }
    }

    /// Wherever a thing is shown: as a row, or in one.
    fn each(&mut self, thing: &Value, f: &mut dyn FnMut(&mut Value, bool)) {
        for v in self.views.values_mut().filter(|v| v.ready) {
            for (id, row) in v.rows.iter_mut().filter(|r| r.1.get("item").is_some()) {
                if row["thing"] == *thing {
                    f(&mut row["item"], false);
                    v.versions.remove(id);
                }
                for p in row["item"].get_mut("parts").and_then(Value::as_array_mut).into_iter().flatten() {
                    if p["thing"] == *thing && p.get("item").is_some() {
                        f(&mut p["item"], true);
                        v.versions.remove(id);
                    }
                }
            }
        }
    }
}

fn put(item: &mut Value, k: &str, v: &Value) {
    let empty = k == "removed" && v.is_null() || v.as_array().is_some_and(Vec::is_empty) || v.as_object().is_some_and(|o| o.is_empty());
    if empty {
        item.as_object_mut().unwrap().remove(k);
    } else {
        item[k] = v.clone();
    }
}
