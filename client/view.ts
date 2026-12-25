/**
 * One view: its rows by key as the server gave and changed them, and over those what acts still on
 * their way are expected to do. No connection and no clock; `client.ts` hands it what arrives.
 */
import type { Answer, Args, Change, Item, Json, Key, Mark, Refusal, Row } from "./protocol.ts";
import type { KeptView } from "./store.ts";

export type Fields = Readonly<Record<string, Json>>;

/** Rows being edited: by id, with their order. */
export interface Edit {
  rows: Map<string, Fields>;
  ids: string[];
}

/**
 * One thing an act is expected to do. Each has to come to the same if the server's rows say it
 * already, since those arrive a moment before the act is known to be shown.
 */
export type Expected =
  | ({ in: Key } & Row)
  | { out: Key; thing: Key }
  | { gone: Key }
  | { thing: Key; alter: (item: Item) => Item }
  /** Rows that aren't things in places. A row set under a new id goes last. */
  | { view: string; where?: (args: Args) => boolean; edit: (rows: Pick<Map<string, Fields>, "get" | "set" | "delete" | "keys">, args: Args) => void };

type Order = (a: Row, b: Row) => number;
const text = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const newest: Order = (a, b) => b.pos - a.pos || text(b.thing, a.thing);
const oldest: Order = (a, b) => a.pos - b.pos || text(a.thing, b.thing);
const byRank: Order = (a, b) => (a.rank ?? null) === (b.rank ?? null) ? oldest(a, b) : a.rank == null ? 1 : b.rank == null ? -1 : text(a.rank, b.rank);
/** Views of things in places keep themselves in order; the others are in the order the server says. */
const ORDER: Readonly<Record<string, Order>> = { place: newest, feed: newest, from: oldest, arranged: byRank, holds: byRank, feed_of: newest };
/** Whether a thing is a place, as far as is known of it. */
const isPlace = (row: Row): boolean => Object.keys(row.item?.is ?? {}).some((k) => HOLDS.has(k));
/** Views of a person's presence, whose rows don't come with the answer. */
const LIVE = new Set(["here", "people"]);

const asRow = (f: Fields): Row => f as unknown as Row;
const asFields = (r: object): Fields => r as unknown as Fields;
const isEmpty = (v: unknown): boolean => v === undefined || (Array.isArray(v) ? v.length === 0 : typeof v === "object" && v !== null && Object.keys(v).length === 0);

/** Whether something has all that a view is only for; `"image|video"` is either. */
const hasAll = (item: Item | undefined, wanted: Json | undefined): boolean =>
  !Array.isArray(wanted) || wanted.every((w) => typeof w === "string" && w.split("|").some((k) => item?.has?.includes(k) === true));

function insert(e: Edit, id: string, row: Fields, order: Order | undefined): void {
  const was = e.rows.get(id);
  e.rows.set(id, row);
  if (order === undefined) {
    if (was === undefined) e.ids.push(id);
    return;
  }
  const now = asRow(row);
  if (was !== undefined) {
    if (order(asRow(was), now) === 0) return;
    e.ids.splice(e.ids.indexOf(id), 1);
  }
  let low = 0;
  let high = e.ids.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const at = e.rows.get(e.ids[mid] ?? "");
    if (at !== undefined && order(asRow(at), now) < 0) low = mid + 1;
    else high = mid;
  }
  e.ids.splice(low, 0, id);
}

function remove(e: Edit, id: string): boolean {
  if (!e.rows.delete(id)) return false;
  const i = e.ids.indexOf(id);
  if (i >= 0) e.ids.splice(i, 1);
  return true;
}

/** `item` with what a message says of the thing. `part`: where it's shown in another, which doesn't show what's in it. */
function changed(item: Item, m: object, part: boolean): Item {
  const out = new Map<string, unknown>(Object.entries(item));
  for (const [k, v] of Object.entries(m)) {
    if (k === "thing" || k === "people" || ((k === "parts" || k === "has") && part)) continue;
    if (k === "is") {
      const is = new Map(Object.entries(item.is ?? {}));
      for (const [kind, row] of Object.entries(v as Record<string, Readonly<Record<string, Json>> | null>)) {
        if (row === null) is.delete(kind);
        else is.set(kind, row);
      }
      out.set("is", Object.fromEntries(is));
    } else if (isEmpty(v) || (k === "removed" && v === null)) out.delete(k);
    else out.set(k, v);
  }
  return Object.fromEntries(out) as unknown as Item;
}

export type State = "waiting" | "ready" | "refused";

export class View {
  /** Whether the server has answered since this was last opened; what comes before is of a time before. */
  answered = false;
  state: State = "waiting";
  refusal: Refusal | null = null;
  /** For `place` and `from`: whether it's at the end of the place, and so gets what's new. */
  tail = false;
  /** Where `count` were asked for: whether there were fewer, and so nothing after them. Rows that went since don't say so. */
  ended = false;
  /** The last row of the last answer, also once it's gone: what's asked for next comes after it. */
  reached: Fields | undefined = undefined;
  /** For `text`: every edit up to this version is held, or one that stands for it. The versions between two edits held may be gone. */
  complete = 0;
  /** For `feed` and `feed_of`: whose arrivals belong in it. */
  places: ReadonlySet<Key> | null = null;
  /** What's shown, as of the last `show`: how it stood, and the server's rows with what's expected over them. */
  seen: { state: State; refusal: Refusal | null; current: boolean } = { state: "waiting", refusal: null, current: false };
  rows: ReadonlyMap<string, Fields> = new Map();
  ids: readonly string[] = [];
  /** What a text's rows were when it could no longer be read, for what they wrote there to be told from it. */
  lastRead: readonly Fields[] = [];
  private readonly base: Edit = { rows: new Map(), ids: [] };
  private readonly versions = new Map<string, string>();
  private readonly order: Order | undefined;

  constructor(readonly name: string, readonly args: Args) {
    this.order = ORDER[name];
  }

  get size(): number {
    return this.base.ids.length;
  }

  /** The position of the newest the server has given of a place, or 0. */
  get last(): number {
    const row = this.base.rows.get(this.base.ids[0] ?? "");
    return typeof row?.pos === "number" ? row.pos : 0;
  }

  /** The versions of the rows held, for the server to send only what differs. */
  have(): Record<string, string> {
    return Object.fromEntries(this.versions);
  }

  private rowId(place: Key, thing: Key): string | null {
    if (this.places !== null) return this.places.has(place) ? `${place}/${thing}` : null;
    return this.order !== undefined && this.args.place === place ? thing : null;
  }

  fill(kept: KeptView): void {
    if (this.state !== "waiting" || this.base.ids.length > 0) return;
    for (const [id, version, row] of kept.rows) {
      this.base.rows.set(id, row);
      this.base.ids.push(id);
      if (version !== undefined) this.versions.set(id, version);
    }
    if (kept.places !== undefined) this.places = new Set(kept.places);
    this.tail = kept.tail === true;
    this.complete = kept.complete ?? 0;
    this.goOn();
    this.state = "ready";
  }

  /** What the store had of a text, where that's only known after it was refused. */
  lateRead(kept: KeptView): void {
    if (this.name === "text" && this.lastRead.length === 0) this.lastRead = kept.rows.map(([, , row]) => row);
  }

  /** What's held is of a time before, until it's answered again. */
  old(): void {
    this.answered = false;
    this.seen = { ...this.seen, current: false };
  }

  /** Starts it empty, for a place that is only being made. */
  begin(): void {
    if (this.state === "ready") return;
    this.state = "ready";
    this.refusal = null;
    this.tail = true;
    this.ended = true;
  }

  kept(at: number): Omit<KeptView, "people"> {
    return {
      rows: this.base.ids.map((id) => [id, this.versions.get(id), this.base.rows.get(id) ?? {}] as const),
      tail: this.tail,
      ...(this.places === null ? {} : { places: [...this.places] }),
      ...(this.complete === 0 ? {} : { complete: this.complete }),
      at,
    };
  }

  answer(a: Answer): void {
    /** Whether this is what opening it was answered with, told what was held then. */
    const opened = !this.answered;
    this.answered = true;
    const e = this.base;
    if (a.refused !== undefined) {
      this.state = "refused";
      this.refusal = a.refused;
      if (this.name === "text" && e.rows.size > 0) this.lastRead = [...e.rows.values()];
      e.rows.clear();
      e.ids.length = 0;
      this.versions.clear();
      // Should they see it again, all of it is to come.
      this.complete = 0;
      return;
    }
    const first = this.state !== "ready";
    this.state = "ready";
    this.refusal = null;
    this.tail = a.tail === true;
    if (a.places !== undefined) this.places = new Set(a.places);
    if (LIVE.has(this.name)) {
      if (!first && this.name === "people") {
        e.rows.clear();
        e.ids.length = 0;
      }
      return;
    }
    const rows = a.rows ?? [];
    if (this.name === "text") {
      // Edits only ever add, and only those after `complete` were asked for: these are all there are.
      for (const [, , row] of rows) {
        insert(e, JSON.stringify(row.version), row, undefined);
        this.complete = Math.max(this.complete, Number(row.version));
      }
      return;
    }
    if (a.whole === true) {
      const stay = new Set(rows.map((r) => r[0]));
      for (const id of [...e.rows.keys()]) if (!stay.has(id)) e.rows.delete(id);
      e.ids = e.ids.filter((id) => stay.has(id));
    } else if (opened) {
      // A row held without a version wasn't said to be held, so unless it came again it's gone.
      const came = new Set(rows.map((r) => r[0]));
      for (const id of [...e.ids]) if (!this.versions.has(id) && !came.has(id)) remove(e, id);
    }
    for (const [id, version, row] of rows) {
      // The same version is the same row: what draws it needn't look again.
      if (this.versions.get(id) !== version || !e.rows.has(id)) insert(e, id, row, this.order);
      this.versions.set(id, version);
    }
    for (const id of a.gone ?? []) {
      remove(e, id);
      this.versions.delete(id);
    }
    for (const id of this.versions.keys()) if (!e.rows.has(id)) this.versions.delete(id);
    this.ended = typeof this.args.count === "number" && e.ids.length < this.args.count;
    this.reached = e.rows.get(e.ids.at(-1) ?? "");
    if (this.order === undefined) {
      if (a.order !== undefined) e.ids = a.order.filter((id) => e.rows.has(id));
      else if (a.whole === true) e.ids = rows.map((r) => r[0]);
    }
  }

  /** Takes a change if it's one of this view's; whether it was. */
  change(m: Change): boolean {
    if (!this.answered || this.state !== "ready") return false;
    // What's in a place at any depth the server says again itself.
    if (this.name === "pages" && ("in" in m || "out" in m)) return false;
    return this.apply(this.base, m, (id) => this.versions.delete(id));
  }

  private apply(e: Edit, m: Change | Expected, touched: (id: string) => void): boolean {
    if ("view" in m) {
      if (m.view !== this.name || (m.where !== undefined && !m.where(this.args))) return false;
      const order = this.order;
      m.edit({
        get: (id) => e.rows.get(id),
        keys: () => e.rows.keys(),
        set(id, row) {
          insert(e, id, row, order);
          return e.rows;
        },
        delete: (id) => remove(e, id),
      }, this.args);
      return true;
    }
    if ("alter" in m) return this.each(e, m.thing, m.alter, touched);
    if ("in" in m) {
      // A thing they are only making is known by where they put it; the server says no more of it yet.
      if (this.name === "thing" && !this.answered && !e.rows.has(m.thing) && Array.isArray(this.args.things) && this.args.things.includes(m.thing)) {
        insert(e, m.thing, Object.fromEntries(Object.entries(m).filter(([k]) => k !== "in")), undefined);
        return true;
      }
      if (this.name === "pages") return this.addPage(e, m);
      const id = this.rowId(m.in, m.thing);
      if (id === null) return false;
      // One they made that the server has given is where the server says, not where it was expected.
      if ("waiting" in m && m.waiting !== undefined && e.rows.has(id)) return false;
      const { in: place, ...rest } = m as { in: Key; people?: unknown } & Row;
      delete rest.people;
      const row: Row = this.places === null ? rest : { ...rest, place };
      if (!this.belongs(e, id, row)) return remove(e, id);
      insert(e, id, asFields(row), this.order);
      touched(id);
      return true;
    }
    if ("out" in m && this.name === "pages") return e.rows.get(m.thing)?.place === m.out && remove(e, m.thing);
    if ("out" in m) {
      const id = this.rowId(m.out, m.thing);
      if (id === null || !remove(e, id)) return false;
      touched(id);
      return true;
    }
    if ("gone" in m) {
      let any = false;
      for (const id of [...e.ids]) {
        const row = e.rows.get(id);
        if (row?.thing === m.gone) {
          remove(e, id);
          touched(id);
          any = true;
        }
      }
      return any;
    }
    if ("mine" in m && "marks" in m) return this.each(e, m.mine, (i) => changed(i, { mine: m.marks }, true), touched);
    if ("thing" in m && !("new" in m)) return this.each(e, m.thing, (i, part) => changed(i, m, part), touched);
    if ("new" in m) return false;
    return false;
  }

  /** Puts a place they only just made with those in `args.place` at any depth, if it's to be in one of them. */
  private addPage(e: Edit, m: { in: Key } & Row): boolean {
    const { in: place, ...row } = m;
    if (e.rows.has(m.thing) || (place !== this.args.place && !e.rows.has(place)) || !isPlace(row)) return false;
    const { styles } = this.args;
    if (Array.isArray(styles) && !styles.includes(row.item?.is?.channel?.style ?? null)) return false;
    insert(e, m.thing, asFields({ ...row, place }), undefined);
    return true;
  }

  private belongs(e: Edit, id: string, row: Row): boolean {
    // What was removed and keeps its place is only for views that ask for it.
    if (this.order !== undefined && row.item?.removed !== undefined && this.args.removed !== true) return false;
    if (this.order !== undefined && !hasAll(row.item, this.args.has)) return false;
    switch (this.name) {
      case "place":
      case "from":
      case "feed":
      case "feed_of":
        return this.tail || e.rows.has(id);
      case "arranged":
        return row.rank != null;
      case "holds":
        return e.rows.has(id) || isPlace(row);
      default:
        return true;
    }
  }

  /** Wherever a thing is shown: as a row, or in one. */
  private each(e: Edit, thing: Key, fn: (item: Item, part: boolean) => Item, touched: (id: string) => void): boolean {
    let any = false;
    for (const id of e.ids) {
      const row = asRow(e.rows.get(id) ?? {});
      // Null for what the viewer may not see.
      if (row.item == null) continue;
      let item: Item = row.item;
      if (row.thing === thing) item = fn(item, false);
      if (item.parts?.some((p) => p.thing === thing && p.item != null) === true) {
        const parts = item.parts.map((p) => {
          if (p.thing !== thing || p.item == null) return p;
          const now = fn(p.item, true);
          return now === p.item ? p : { ...p, item: now };
        });
        if (parts.some((p, i) => p !== item.parts?.[i])) item = { ...item, parts };
      }
      if (item === row.item) continue;
      e.rows.set(id, asFields({ ...row, item }));
      touched(id);
      any = true;
    }
    return any;
  }

  /** For `unread`: something new in a place, counted as the server would. `mentions`: whether it calls them. */
  count(place: Key, pos: number, mentions: boolean): boolean {
    if (this.name !== "unread" || !this.answered) return false;
    const row = this.base.rows.get(place);
    if (row === undefined || (typeof row.last === "number" && pos <= row.last)) return false;
    const n = (k: string) => (typeof row[k] === "number" ? row[k] : 0);
    this.base.rows.set(place, { ...row, n: n("n") + 1, mentions: n("mentions") + (mentions ? 1 : 0), first: row.first ?? pos, last: pos });
    this.versions.delete(place);
    return true;
  }

  /** Something new that isn't to be counted, by them or somebody they don't hear: what comes after it still is. */
  pass(place: Key, pos: number): void {
    const row = this.base.rows.get(place);
    if (this.name === "unread" && row !== undefined && !(typeof row.last === "number" && pos <= row.last)) this.base.rows.set(place, { ...row, last: pos });
  }

  /** Sets rows that come beside the answer: who is here, edits to a text. */
  put(rows: readonly (readonly [string, Fields])[], gone: readonly string[], whole: boolean): void {
    const e = this.base;
    if (whole) {
      e.rows.clear();
      e.ids.length = 0;
    }
    for (const [id, row] of rows) insert(e, id, row, undefined);
    if (this.name === "text") this.goOn();
    for (const id of gone) remove(e, id);
    this.state = "ready";
  }

  private goOn(): void {
    while (this.base.rows.has(String(this.complete + 1))) this.complete++;
  }

  /** Takes the rows past the `most` newest away, which the server no longer follows, and gives them. */
  trim(most: number): readonly Fields[] {
    if (!this.tail || this.base.ids.length <= most) return [];
    const extra = this.name === "from" ? this.base.ids.splice(0, this.base.ids.length - most) : this.base.ids.splice(most);
    return extra.flatMap((id) => {
      const row = this.base.rows.get(id);
      this.base.rows.delete(id);
      this.versions.delete(id);
      return row === undefined ? [] : [row];
    });
  }

  /** Works out what's shown again. Gives the ids whose rows are different, or null if nothing is; and whether the order is. */
  show(expected: readonly Expected[]): { rows: Set<string>; order: boolean } | null {
    const was = this.rows;
    const wasIds = this.ids;
    const e: Edit = { rows: new Map(this.base.rows), ids: [...this.base.ids] };
    if (this.state === "ready") for (const x of expected) this.apply(e, x, () => undefined);
    this.rows = e.rows;
    this.ids = e.ids;
    this.seen = { state: this.state, refusal: this.refusal, current: this.answered };
    const rows = new Set<string>();
    for (const [id, r] of e.rows) if (was.get(id) !== r) rows.add(id);
    for (const id of was.keys()) if (!e.rows.has(id)) rows.add(id);
    const order = wasIds.length !== e.ids.length || e.ids.some((id, i) => wasIds[i] !== id);
    return rows.size === 0 && !order ? null : { rows, order };
  }
}

/** Kinds that are places. One that somebody adds is only known to be a place from `holds` itself, since `in` does not say. */
export const HOLDS = new Set(["channel", "community", "between_us", "profile"]);

/** An item's marks with one said or taken back. */
export const marked = (item: Item, what: string, is: (m: Mark) => boolean, next: Mark | null): Item => {
  const rest = (item.mine ?? []).filter((m) => !(m.what === what && is(m)));
  return { ...item, mine: next === null ? rest : [...rest, next] };
};
