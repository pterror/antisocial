/**
 * One person's connection to the world: what they have open, kept as the server has it and as their
 * own acts will leave it; those acts, done at once here and until the server has answered kept past
 * a reload; and what passes by. There is nothing of any screen in it.
 */
import { Connection, type Socket, type Status } from "./connection.ts";
import { EXPECTED_DETAILS } from "./expected-details.ts";
import { EXPECTED_LAYOUT } from "./expected-layout.ts";
import { EXPECTED_LISTS } from "./expected-lists.ts";
import { EXPECTED, MAKES, peopleIn, type Expect } from "./expected.ts";
import { NOBODY, NOT_NOW, type Answer, type Args, type Change, type Hello, type Item, type Json, type Key, type Person, type Refusal, type Row } from "./protocol.ts";
import { memoryStore, type KeptView, type Queued, type Store } from "./store.ts";
import { View, type Expected, type Fields, type State } from "./view.ts";

export interface ClientOptions {
  /** Left out for a visitor, whose `socket` then connects without `as`. */
  person?: Key;
  socket: () => Socket;
  signedIn?: () => Promise<boolean>;
  store?: Store;
}

export type Outcome = { ok: true; thing: Key | null; answer: Json } | ({ ok: false } & Refusal);

/** An act that isn't finished yet: it's shown and written down as it is so far, and only sent once `send` says so. */
export interface Draft {
  /** What it goes by for now; sent, it's another request. */
  readonly request: string;
  change(args: Args): void;
  send(): Act;
}

export interface Act {
  request: string;
  /** Settled once the server has answered, which can be long after when offline. */
  done: Promise<Outcome>;
}

/** How acts that aren't answered yet are written down: `full` where there's no room for one, `failed` where it couldn't be or hasn't been so far. */
export type Unstored = "full" | "failed" | null;

interface Pending extends Queued {
  /** Whether it's written down as it is now; otherwise why it isn't. */
  stored: true | "full" | "failed";
  /** Not finished, so not to be sent. */
  draft: boolean;
  /** Sent on the connection there is now. */
  sent: boolean;
  /** Done, and what it changed is still arriving. */
  settling: boolean;
  settle: (o: Outcome) => void;
}

/** What somebody watching a view is told: the ids whose rows are different, and whether their order is. Null rows: any may be. */
export type Watcher = (rows: ReadonlySet<string> | null, order: boolean) => void;

/** A view somebody has open. Close it when done with. */
export interface Opened {
  readonly name: string;
  readonly args: Args;
  readonly state: State;
  readonly refusal: Refusal | null;
  /** Whether the server has answered since the connection was made; until then these are the rows from before. */
  readonly current: boolean;
  readonly tail: boolean;
  readonly rows: ReadonlyMap<string, Fields>;
  readonly ids: readonly string[];
  /** Settled once what the store has of it is known, however long that takes. */
  readonly stored: Promise<void>;
  /** For a text that can't be read any more: its rows from when it could, while this runs. */
  readonly lastRead: readonly Fields[];
  watch(fn: Watcher): () => void;
  close(): void;
}

interface Held {
  n: number;
  key: string;
  view: View;
  refs: number;
  /** Asked for on this connection. */
  asked: boolean;
  /** Being read from the store, for as long as asking the server waits for that. */
  read: Promise<void> | null;
  watchers: Set<Watcher>;
  /** Told rows that the server no longer follows, as they leave. */
  trimmed: Set<(rows: readonly Row[]) => void>;
  closing: ReturnType<typeof setTimeout> | undefined;
  /** Settled once what the store has of it is known. */
  stored: Promise<void>;
  /** Something of it changed since it was last written to the store. */
  dirty: boolean;
  /** How many views had been written there when it was. */
  writtenAt: number;
}

export interface Said {
  person: Key;
  connection: string;
  value: Json;
}

/** Views whose rows are kept in the store, to be there at once next time. Those that are only true for a moment aren't. */
const KEEP = new Set(["place", "holds", "arranged", "my_places", "members", "mine", "person", "unread", "feed", "notices", "facts", "thing", "layout", "poll", "requests", "text", "ranked", "labels", "events", "may", "pages"]);
/** Only the newest of a list is kept; of `pages` everything, since a notebook is there offline as a whole. */
const keeps = (name: string, args: View["args"]): boolean => KEEP.has(name) && args.before === undefined && (args.after === undefined || name === "pages");
/** How long a view stays open after the last who had it open is done, in ms: moving about closes and opens the same ones. */
const LINGER_MS = 5_000;
/** How many people are asked about at once. */
const MEET = 200;
/** How many closed views' rows stay in memory. */
const CLOSED = 60;
const SAVE_MS = 1_000;
/** After how many others were written to the store one that's open is written again. The store lets those go that were written longest ago, and a list of places seldom changes. */
const REWRITE = 100;
/** How often what's so for a while is said again, and how long what others said holds without that, in ms. */
const AGAIN_MS = 3_000;
const HOLDS_MS = 8_000;
const RETRY_MS = 2_000;
/** How long until what couldn't be written down is tried again, in ms. */
const RESTORE_MS = 5_000;
/** Acts that come to the same however often they're done, so that it doesn't matter whether the server still knows it did one. */
const REPEATABLE = new Set(["merge"]);
/** How long the store may take before a view is asked for without what it has, in ms. What it has is still shown if it comes before the answer. */
const STORE_MS = 60;
/** How long it may take to say what's waiting to be sent before the server is asked and told things without that, in ms: what's shown before is without what they did last. */
const LEFT_MS = 5_000;

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const canonical = (v: Json | undefined): string =>
  v === undefined ? "null" : Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : typeof v === "object" && v !== null ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);

/** A UUID whose order is that of when it was made, as things' keys are. */
export function newKey(): Key {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const ms = Date.now();
  for (let i = 0; i < 6; i++) b[i] = Math.floor(ms / 2 ** (8 * (5 - i))) & 255;
  b[6] = ((b[6] ?? 0) & 15) | 112;
  b[8] = ((b[8] ?? 0) & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function listeners<T extends unknown[]>() {
  const all = new Set<(...a: T) => void>();
  return {
    tell: (...a: T) => { for (const fn of [...all]) fn(...a); },
    watch: (fn: (...a: T) => void) => {
      all.add(fn);
      return () => { all.delete(fn); };
    },
  };
}

export class Client {
  readonly person: Key;
  /** What the server said when it was last reached. */
  hello: Hello | null = null;
  private readonly store: Store;
  private readonly connection: Connection;
  private readonly held = new Map<string, Held>();
  private readonly numbers = new Map<number, Held>();
  private readonly known = new Map<string, Person>();
  private readonly expects = new Map<string, Expect>(Object.entries({ ...EXPECTED, ...EXPECTED_LISTS, ...EXPECTED_DETAILS, ...EXPECTED_LAYOUT }));
  private pending: Pending[] = [];
  private next = 1;
  private lastN = 0;
  /** Settled once everything done so far is written down, or can't be. */
  private writing: Promise<unknown>;
  /** What was still waiting to be sent has been read, or can't be. Nothing held is shown before, as it would be without what they did last. */
  private readonly left: Promise<void>;
  /** Whether the server may be asked and told things: once that's so, or it took too long. */
  private begun = false;
  private readonly beginning: Promise<void>;
  /** Acts the views have in them, to be forgotten when those are next written down. */
  private over: string[] = [];
  private readonly statuses = listeners<[Status]>();
  private readonly names = listeners<[ReadonlySet<Key>]>();
  private readonly refusals = listeners<[Refusal & { act: string; args: Args; kept: boolean }]>();
  private readonly waits = listeners<[]>();
  private restoring: ReturnType<typeof setTimeout> | undefined;
  /** Acts with a note that were refused, oldest first, until they're let go. */
  private turnedDown: readonly Queued[] = [];
  private readonly losses = listeners<[]>();
  private readonly said = new Map<Key, Map<string, Said & { what: string; at: number }>>();
  private readonly passing = listeners<[Key]>();
  private readonly telling = new Map<string, ReturnType<typeof setInterval>>();
  private readonly forgetting: ReturnType<typeof setInterval>;
  /** Those to ask about, together. */
  private readonly met = new Set<Key>();
  private meeting: ReturnType<typeof setTimeout> | undefined;
  private doing = "here";
  private saving: ReturnType<typeof setTimeout> | undefined;
  /** How many views were written to the store so far. */
  private writes = 0;
  /** Texts whose stored rows are still to tell what was refused of what they wrote in them, so they aren't forgotten yet. */
  private readonly untold = new Set<Key>();
  private flushing = false;
  private readonly touched = new Set<Held>();
  /** The groups they're in and whom they don't hear, for counting what's new. */
  private own: { member: Opened; mute: Opened } | null = null;
  private skew = 0;

  constructor(o: ClientOptions) {
    this.person = o.person ?? NOBODY;
    this.store = o.store ?? memoryStore();
    // What was still waiting comes before anything done now.
    this.left = this.store.acts(this.person).then((all) => {
      this.lastN = Math.max(this.lastN, ...all.map((q) => q.n));
      this.turnedDown = [...all.filter((q) => q.refused !== undefined), ...this.turnedDown];
      for (const q of this.turnedDown) if (q.act === "merge") this.untold.add(text(q.args.thing));
      if (this.turnedDown.length > 0) this.losses.tell();
      const left = all.filter((q) => q.refused === undefined);
      this.pending = [...left.map((q) => ({ ...q, stored: true as const, draft: false, sent: false, settling: false, settle: () => undefined })), ...this.pending];
      for (const h of this.held.values()) {
        if (h.refs === 0 || !this.making(h.view.args)) continue;
        h.asked = false;
        h.view.begin();
      }
      this.expectAgain();
      this.flush();
      if (this.begun) this.pump();
    }, (e: unknown) => { console.warn("what was waiting to be sent couldn't be read:", e); });
    this.writing = this.left;
    this.beginning = Promise.race([this.left, new Promise<void>((yes) => { setTimeout(yes, LEFT_MS); })]).then(() => {
      this.begun = true;
      this.pump();
    });
    this.connection = new Connection({
      socket: o.socket,
      signedIn: o.signedIn ?? (() => Promise.resolve(true)),
      hello: (h) => { this.greeted(h); },
      message: (m) => { this.take(m); },
      status: (s) => { this.statuses.tell(s); },
    });
    this.forgetting = setInterval(() => { this.forgetSaid(); }, 1000);
  }

  // --- The connection ---

  get status(): Status {
    return this.connection.status;
  }
  onStatus(fn: (s: Status) => void): () => void {
    return this.statuses.watch(fn);
  }
  /** The server's clock, in microseconds since 1970. */
  now(): number {
    return Date.now() * 1000 + this.skew;
  }
  wake(): void {
    this.connection.wake();
  }
  lost(): void {
    this.connection.lost();
  }
  /** Ends it, writing down what's held first. */
  async close(): Promise<void> {
    clearInterval(this.forgetting);
    clearTimeout(this.meeting);
    clearTimeout(this.restoring);
    for (const t of this.telling.values()) clearInterval(t);
    this.connection.close();
    await this.writing;
    await this.save();
  }
  /** Forgets everything held of this person, on disk too: for signing out. */
  async forget(): Promise<void> {
    clearTimeout(this.saving);
    for (const h of this.held.values()) h.dirty = false;
    this.pending = [];
    this.over = [];
    this.turnedDown = [];
    await this.store.forget(this.person);
  }

  private greeted(h: Hello): void {
    this.hello = h;
    this.skew = h.now - Date.now() * 1000;
    for (const v of this.held.values()) {
      v.asked = false;
      v.view.old();
    }
    for (const p of this.pending) p.sent = false;
    if (this.doing !== "here") this.connection.send({ doing: this.doing });
    // Acts first: what's asked for next then has them in it already, mostly.
    this.pump();
    // What they wrote while away is to be among the text's edits held here, also where nobody looks at it any more.
    for (const p of this.pending) if (p.act === "merge") this.open("text", { thing: p.args.thing ?? null }).close();
    for (const v of this.held.values()) if (v.refs > 0 || v.closing !== undefined) this.ask(v);
    this.settleDone();
  }

  private take(m: Record<string, Json>): void {
    if ("view" in m) {
      const h = this.numbers.get(m.view as number);
      if (h === undefined) return;
      const a = m as unknown as Answer;
      if (a.people !== undefined) this.learn(a.people);
      h.view.answer(a);
      this.touch(h);
      this.settleDone();
      return;
    }
    if ("done" in m || "refused" in m) {
      this.answered(m);
      return;
    }
    if ("shown" in m) {
      // The views it was shown in are those that were answered; one that's still to be, as of what it made, may not have it yet.
      for (const p of this.pending) if (p.request === m.shown) [p.settling, p.sent] = [true, false];
      this.settleDone();
      this.flush();
      return;
    }
    if ("here" in m || "around" in m || "away" in m) {
      this.takeHere(m);
      return;
    }
    if ("now" in m) {
      this.takePassing(m);
      return;
    }
    if ("text" in m) {
      for (const h of this.held.values()) {
        if (h.view.name !== "text" || h.view.args.thing !== m.text || !h.view.answered) continue;
        h.view.put([[JSON.stringify(m.version), { version: m.version ?? 0, edit: m.edit ?? "" }]], [], false);
        this.touch(h);
      }
      return;
    }
    if (Array.isArray(m.people)) this.learn(m.people as unknown as Person[]);
    if ("new" in m) {
      this.count(m as unknown as Extract<Change, { new: Key }>);
      return;
    }
    const change = m as unknown as Change;
    // Whoever gets the thing itself isn't told besides that there's something new.
    if ("in" in change) this.count({ new: change.in, thing: change.thing, pos: change.pos, actor: change.actor ?? null, quiet: change.quiet === true, refers: change.item?.refers });
    for (const h of this.held.values()) {
      if (!h.view.change(change)) continue;
      const out = h.view.trim(Math.max(this.hello?.keep ?? 0, Number(h.view.args.count ?? 0)));
      if (out.length > 0) for (const fn of h.trimmed) fn(out as unknown as Row[]);
      this.touch(h);
    }
  }

  // --- Views ---

  /**
   * Opens a view, or shares the one that's open with the same arguments. What's held of it from
   * before, here or in the store, is there at once, and the server sends only what's different.
   */
  open(name: string, args: Args = {}): Opened {
    const h = this.hold(name, args);
    h.refs++;
    clearTimeout(h.closing);
    h.closing = undefined;
    if (!h.asked) this.ask(h);
    if (this.pending.length > 0) h.view.show(this.expected());
    if (name === "unread") this.own ??= { member: this.open("mine", { of: "member" }), mute: this.open("mine", { of: "mute" }) };
    const mine = new Set<Watcher>();
    let open = true;
    return {
      name,
      args,
      get state() { return h.view.seen.state; },
      get refusal() { return h.view.seen.refusal; },
      get current() { return h.view.seen.current; },
      get tail() { return h.view.tail; },
      get rows() { return h.view.rows; },
      get ids() { return h.view.ids; },
      get stored() { return h.stored; },
      get lastRead() { return h.view.lastRead; },
      watch: (fn) => {
        h.watchers.add(fn);
        mine.add(fn);
        return () => {
          h.watchers.delete(fn);
          mine.delete(fn);
        };
      },
      close: () => {
        if (!open) return;
        open = false;
        for (const fn of mine) h.watchers.delete(fn);
        if (--h.refs > 0) return;
        h.closing = setTimeout(() => { this.shut(h); }, LINGER_MS);
      },
    };
  }

  /** What a view says now, closing it once answered: for what's asked once, as a search. */
  async once(name: string, args: Args = {}): Promise<{ ok: true; rows: Fields[] } | ({ ok: false } & Refusal)> {
    const v = this.open(name, args);
    try {
      if (!v.current && v.state !== "refused") {
        await new Promise<void>((yes) => {
          const stop = v.watch(() => {
            if (!v.current) return;
            stop();
            yes();
          });
        });
      }
      return v.refusal !== null ? { ok: false, ...v.refusal } : { ok: true, rows: v.ids.flatMap((id): Fields[] => { const r = v.rows.get(id); return r === undefined ? [] : [r]; }) };
    } finally {
      v.close();
    }
  }

  /** Told of rows as a view of a place's newest leaves them, when it has more than the server follows. */
  onTrimmed(v: Opened, fn: (rows: readonly Row[]) => void): () => void {
    const h = this.hold(v.name, v.args);
    h.trimmed.add(fn);
    return () => { h.trimmed.delete(fn); };
  }

  private hold(name: string, args: Args): Held {
    const key = `${this.person} ${name} ${canonical(args as Json)}`;
    let h = this.held.get(key);
    if (h !== undefined) {
      // The last used is the last to be let go.
      this.held.delete(key);
      this.held.set(key, h);
      return h;
    }
    h = { n: this.next++, key, view: new View(name, args), refs: 0, asked: false, read: null, watchers: new Set(), trimmed: new Set(), closing: undefined, stored: Promise.resolve(), dirty: false, writtenAt: this.writes };
    const made = h;
    this.held.set(key, h);
    this.numbers.set(h.n, h);
    if (keeps(name, args)) {
      const kept = Promise.all([this.store.view(key).catch(() => undefined), this.left]).then(([v]) => {
        if (v !== undefined && made.view.state === "refused") made.view.lateRead(v);
        if (v === undefined || made.view.state !== "waiting") return;
        this.learn(v.people, true);
        // Asked for without these, the answer has all there is, and doesn't say which of them are gone.
        made.view.fill(made.asked ? { ...v, rows: v.rows.map(([id, , row]) => [id, undefined, row]) } : v);
        this.touch(made);
        this.flush();
      });
      h.stored = kept;
      h.read = Promise.race([kept, new Promise<void>((yes) => { setTimeout(yes, STORE_MS); })]).then(() => { made.read = null; });
    }
    return h;
  }

  private ask(h: Held): void {
    if (h.asked) return;
    if (this.making(h.view.args)) {
      // There's nothing in it yet but what they put there, and the server would say there's no such thing.
      h.view.begin();
      return;
    }
    if (this.connection.status !== "live") return;
    if (!this.begun) {
      void this.beginning.then(() => { if (h.refs > 0) this.ask(h); });
      return;
    }
    if (h.read !== null) {
      void h.read.then(() => { if (h.refs > 0) this.ask(h); });
      return;
    }
    const { name, args } = h.view;
    h.asked = true;
    if (name === "text") {
      this.connection.send({ open: h.n, view: name, args: { ...args, after: h.view.complete } });
      return;
    }
    const have = h.view.have();
    this.connection.send({ open: h.n, view: name, args, ...(Object.keys(have).length === 0 ? {} : { have }) });
  }

  /** Whether a view is of something that an act of theirs is still to make. */
  private making(args: Args): boolean {
    const made = new Set(this.pending.flatMap((p) => (p.settling || typeof p.args.key !== "string" ? [] : [p.args.key])));
    return made.size > 0 && Object.values(args).some((v) => (Array.isArray(v) ? v.some((k) => typeof k === "string" && made.has(k)) : typeof v === "string" && made.has(v)));
  }

  private shut(h: Held): void {
    h.closing = undefined;
    if (h.refs > 0) return;
    if (h.asked) this.connection.send({ close: h.n });
    h.asked = false;
    h.view.old();
    // A new number next time, so nothing still on its way for this opening is taken for that one's.
    this.numbers.delete(h.n);
    h.n = this.next++;
    this.numbers.set(h.n, h);
    const closed = [...this.held.values()].filter((x) => x.refs === 0 && x.closing === undefined);
    for (const x of closed.slice(0, Math.max(0, closed.length - CLOSED))) {
      if (x.dirty) continue;
      this.held.delete(x.key);
      this.numbers.delete(x.n);
    }
  }

  private touch(h: Held): void {
    this.touched.add(h);
    h.dirty = true;
    if (KEEP.has(h.view.name)) this.saving ??= setTimeout(() => { void this.save(); }, SAVE_MS);
    this.flushSoon();
  }

  private flushSoon(): void {
    if (this.flushing) return;
    this.flushing = true;
    // Later, so that messages which came together are drawn together.
    setTimeout(() => { this.flush(); }, 0);
  }

  /** Works out what's shown of every view that something happened to, and tells whoever watches them. */
  private flush(): void {
    this.flushing = false;
    const all = [...this.touched];
    this.touched.clear();
    const expected = this.expected();
    const told: [Held, ReturnType<View["show"]>][] = all.map((h) => [h, h.view.show(expected)]);
    for (const [h, d] of told) {
      for (const fn of [...h.watchers]) fn(d === null ? new Set() : d.rows, d?.order === true);
    }
  }

  /** An act's done and what it changed is in the views, so it goes from the store when they're next written there. */
  private finish(done: readonly Pending[]): void {
    this.over.push(...done.map((p) => p.request));
    this.saving ??= setTimeout(() => { void this.save(); }, SAVE_MS);
  }

  /** Writes down what's held now rather than in a moment: for a page that's closing. */
  async save(): Promise<void> {
    clearTimeout(this.saving);
    this.saving = undefined;
    const at = Date.now();
    const out: [string, KeptView | null][] = [];
    const written: Held[] = [];
    const { over } = this;
    this.over = [];
    for (const h of this.held.values()) {
      const again = h.refs > 0 && h.view.state === "ready" && this.writes - h.writtenAt >= REWRITE;
      if ((!h.dirty && !again) || !keeps(h.view.name, h.view.args)) continue;
      // What they wrote there may be refused yet, or was: what the store has says where that stood.
      if (h.view.state === "refused" && h.view.name === "text" && (this.untold.has(text(h.view.args.thing)) || this.pending.some((p) => p.act === "merge" && p.args.thing === h.view.args.thing))) continue;
      h.dirty = false;
      h.writtenAt = this.writes;
      written.push(h);
      if (h.view.state === "waiting") continue;
      if (h.view.state === "refused") {
        out.push([h.key, null]);
        continue;
      }
      const kept = h.view.kept(at);
      const place = typeof h.view.args.place === "string" ? h.view.args.place : null;
      const people = new Map<string, Person>();
      for (const [, , row] of kept.rows) {
        for (const who of peopleIn(row)) {
          for (const k of [who, `${who} ${place ?? ""}`]) {
            const p = this.known.get(k);
            if (p !== undefined) people.set(k, p);
          }
        }
      }
      out.push([h.key, { ...kept, people: [...people.values()] }]);
    }
    this.writes += out.length;
    if (out.length === 0 && over.length === 0) return;
    await this.store.save(out, over).catch((e: unknown) => {
      console.warn("what's held couldn't be written down:", e);
      this.over.push(...over);
      for (const h of written) h.dirty = true;
    });
  }

  // --- People ---

  /** Who somebody is, as they're called in `place` if they have another name there. */
  who(person: Key, place: Key | null = null): Person | undefined {
    return (place === null ? undefined : this.known.get(`${person} ${place}`)) ?? this.known.get(person);
  }
  onPeople(fn: (changed: ReadonlySet<Key>) => void): () => void {
    return this.names.watch(fn);
  }
  /** Tells it who somebody is, as heard elsewhere: the account's own people. */
  introduce(people: readonly Person[]): void {
    this.learn(people, true);
  }
  /** Asks who somebody is whom nothing has said yet: a list of people by key alone. Told by `onPeople`. */
  meet(person: Key): void {
    if (this.known.has(person) || this.met.has(person)) return;
    this.met.add(person);
    this.meeting ??= setTimeout(() => {
      this.meeting = undefined;
      const things = [...this.met].filter((p) => !this.known.has(p));
      this.met.clear();
      for (let i = 0; i < things.length; i += MEET) {
        void this.once("thing", { things: things.slice(i, i + MEET) }).then((r) => {
          if (!r.ok) return;
          this.learn((r.rows as unknown as Row[]).flatMap((x): Person[] => {
            const { named, pictured } = x.item?.is ?? {};
            if (typeof named?.name !== "string") return [];
            const picture = (pictured as unknown as { use: string; picture: Key }[] | undefined)?.find((p) => p.use === "avatar")?.picture ?? null;
            return [{ person: x.thing, name: named.name, picture }];
          }), true);
        });
      }
    }, 0);
  }
  /** `old`: from the store, which says nothing against what's known already. */
  private learn(people: readonly Person[], old = false): void {
    const changed = new Set<Key>();
    for (const p of people) {
      const k = p.place == null ? p.person : `${p.person} ${p.place}`;
      const was = this.known.get(k);
      if (was !== undefined && (old || (was.name === p.name && was.picture === p.picture && was.profile === p.profile))) continue;
      this.known.set(k, p);
      changed.add(p.person);
    }
    if (changed.size > 0) this.names.tell(changed);
  }

  // --- Acts ---

  /** Says what an act somebody else brought is expected to do. */
  expect(act: string, fn: Expect): void {
    this.expects.set(act, fn);
  }

  /**
   * Does an act: shown at once as it's expected to come out, sent as soon as it can be, and once only
   * however often that takes. The `key` of a new thing that's shown at once is made here if the
   * arguments have none. With a `note` it's kept among `refused` if the server won't.
   */
  act(act: string, args: Args = {}, o: { note?: Json } = {}): Act {
    return this.begin(act, args, false, o.note).send();
  }

  /** The same for one that goes on for a moment, as writing does: each change is written down at once. */
  draft(act: string, args: Args, o: { note?: Json } = {}): Draft {
    return this.begin(act, args, true, o.note);
  }

  private begin(act: string, args: Args, draft: boolean, note?: Json): Draft {
    if (this.person === NOBODY) {
      const r = { code: "AN403", why: "Sign in to do that." };
      this.refusals.tell({ ...r, act, args, kept: false });
      return { request: "", change: () => undefined, send: () => ({ request: "", done: Promise.resolve({ ok: false, ...r }) }) };
    }
    const n = (this.lastN = Math.max(this.lastN + 1, Date.now()));
    const given: Args = MAKES.has(act) ? { key: newKey(), ...args } : args;
    const q: Queued = { request: crypto.randomUUID(), person: this.person, act, args: Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)), at: Date.now(), n, ...(note === undefined ? {} : { note }) };
    let settle: (o: Outcome) => void = () => undefined;
    const done = new Promise<Outcome>((yes) => { settle = yes; });
    const p: Pending = { ...q, stored: "failed", draft, sent: false, settling: false, settle };
    this.pending.push(p);
    const said = (instead?: string) => {
      this.putDown(p, instead);
      this.expectAgain();
      // A draft is changed from within whatever is written in, which can't have what's shown change under it.
      if (draft) this.flushSoon();
      else this.flush();
    };
    if (draft) said();
    return {
      request: q.request,
      change: (now) => {
        p.args = now;
        said();
      },
      send: () => {
        // Another tab may have read the draft from the store and sent it as it was then, so this is another request.
        const was = p.request;
        if (p.draft) p.request = crypto.randomUUID();
        said(p.draft ? was : undefined);
        p.draft = false;
        this.pump();
        return { request: p.request, done };
      },
    };
  }

  private putDown(p: Pending, instead?: string): void {
    const { request, person, act, args, at, n, note } = p;
    // Where the server can't have it at once, it's to outlast more.
    const o = { firmly: this.connection.status !== "live", ...(instead === undefined ? {} : { instead }) };
    if (p.stored === true) p.stored = "failed";
    const is = (stored: Pending["stored"]) => {
      // Of how it was before, if it has changed since.
      if (p.args !== args || p.request !== request) return;
      p.stored = stored;
      this.waits.tell();
    };
    const put = this.store.putAct({ request, person, act, args, at, n, ...(note === undefined ? {} : { note }) }, o).then(() => { is(true); }, (e: unknown) => {
      console.warn("an act couldn't be written down, and is lost if this closes before it's sent:", e);
      is(e instanceof Error && e.name === "QuotaExceededError" ? "full" : "failed");
      this.restoring ??= setTimeout(() => {
        this.restoring = undefined;
        for (const x of this.pending) if (x.stored !== true && !x.settling) this.putDown(x);
      }, RESTORE_MS);
    });
    this.writing = Promise.all([this.writing, put]);
    this.waits.tell();
  }

  /** Whether what waits for the server is written down here, and so outlives this page. */
  get unstored(): Unstored {
    const not = this.pending.filter((p) => p.stored !== true && !p.settling);
    return not.length === 0 ? null : not.some((p) => p.stored === "full") ? "full" : "failed";
  }
  /** Told whenever `waiting` or `unstored` may be different. */
  onWaiting(fn: () => void): () => void {
    return this.waits.watch(fn);
  }

  /** Acts with a note that the server refused, also before a reload, oldest first. */
  get refused(): readonly Queued[] {
    return this.turnedDown;
  }
  onRefusedKept(fn: () => void): () => void {
    return this.losses.watch(fn);
  }
  /** Changes the note of one that was refused. */
  noteAgain(request: string, note: Json): void {
    this.turnedDown = this.turnedDown.map((q) => (q.request === request ? { ...q, note } : q));
    const q = this.turnedDown.find((x) => x.request === request);
    if (q !== undefined) this.keepRefused(q);
    this.told(q);
    this.losses.tell();
  }
  /** Forgets acts that were refused, which nothing brings back. */
  letGo(requests: readonly string[]): void {
    for (const q of this.turnedDown) if (requests.includes(q.request)) this.told(q);
    this.turnedDown = this.turnedDown.filter((q) => !requests.includes(q.request));
    void this.store.save([], requests).catch(() => undefined);
    this.losses.tell();
  }
  private told(q: Queued | undefined): void {
    if (q !== undefined && this.untold.delete(text(q.args.thing))) this.saving ??= setTimeout(() => { void this.save(); }, SAVE_MS);
  }
  private keepRefused(q: Queued): void {
    this.writing = Promise.all([this.writing, this.store.putAct(q, { firmly: true }).catch((e: unknown) => { console.warn("what was refused couldn't be written down:", e); })]);
  }

  /** How many acts the server hasn't answered. */
  get waiting(): number {
    return this.pending.reduce((n, p) => n + (p.settling ? 0 : 1), 0);
  }
  /** Told of every act that was refused, also those done before a reload. `kept`: whether it's among `refused`. */
  onRefused(fn: (r: Refusal & { act: string; args: Args; kept: boolean }) => void): () => void {
    return this.refusals.watch(fn);
  }

  private pump(): void {
    if (this.connection.status !== "live" || !this.begun) return;
    const oldest = Date.now() - (this.hello?.request_days ?? Infinity) * 86_400_000;
    for (const p of [...this.pending]) {
      if (p.sent || p.settling || p.draft) continue;
      if (p.at < oldest && !REPEATABLE.has(p.act)) {
        this.refuse(p, { code: "AN410", why: "This was waiting to be sent for too long, and may not be what you want any more." });
        continue;
      }
      p.sent = this.connection.send({ act: p.act, args: p.args, request: p.request });
    }
  }

  private answered(m: Record<string, Json>): void {
    const p = this.pending.find((x) => x.request === (m.done ?? m.refused));
    if (p === undefined) return;
    if ("refused" in m) {
      if (m.code === NOT_NOW) {
        setTimeout(() => {
          p.sent = false;
          this.pump();
        }, RETRY_MS * (1 + Math.random()));
        return;
      }
      this.refuse(p, { code: text(m.code), why: text(m.why) });
      return;
    }
    p.settling = true;
    this.waits.tell();
    if (typeof p.args.key === "string") for (const h of this.held.values()) if (h.refs > 0 && !h.asked) this.ask(h);
    p.settle({ ok: true, thing: typeof m.thing === "string" ? m.thing : null, answer: m.answer ?? null });
  }

  private refuse(p: Pending, r: Refusal): void {
    this.pending = this.pending.filter((x) => x !== p);
    const { request, person, act, args, at, n, note } = p;
    if (note === undefined) void this.store.save([], [request]).catch(() => undefined);
    else {
      const q: Queued = { request, person, act, args, at, n, note, refused: r };
      this.turnedDown = [...this.turnedDown, q];
      if (act === "merge") this.untold.add(text(args.thing));
      this.keepRefused(q);
    }
    this.waits.tell();
    this.expectAgain();
    this.flush();
    if (typeof p.args.key === "string") for (const h of this.held.values()) if (h.refs > 0 && !h.asked) this.ask(h);
    p.settle({ ok: false, ...r });
    this.refusals.tell({ ...r, act, args, kept: note !== undefined });
    if (note !== undefined) this.losses.tell();
  }

  /** Acts that are done and shown, or were done before the connection was lost, which say no more that they're shown: they are once everything open is answered. */
  private settleDone(): void {
    if (!this.pending.some((p) => p.settling && !p.sent)) return;
    for (const h of this.held.values()) if (h.refs > 0 && !h.view.answered) return;
    this.finish(this.pending.filter((p) => p.settling && !p.sent));
    this.pending = this.pending.filter((p) => !p.settling || p.sent);
    this.expectAgain();
  }

  private expected(): Expected[] {
    const at = { me: this.person, item: (k: Key) => this.item(k), newest: (place: Key) => this.newest(place) };
    return this.pending.flatMap((p, i) => this.expects.get(p.act)?.(p.args, { ...at, at: p.at, request: p.request, nth: i + 1 }) ?? []);
  }

  /** What's expected is different now, so any view may be. */
  private expectAgain(): void {
    for (const h of this.held.values()) if (h.refs > 0) this.touched.add(h);
  }

  /** A thing as any view that's open has it. */
  item(thing: Key): Item | undefined {
    for (const h of this.held.values()) {
      const direct = h.view.rows.get(thing) as unknown as Row | undefined;
      if (direct?.item != null) return direct.item;
    }
    // Where rows aren't by their thing's key: a feed's.
    for (const h of this.held.values()) for (const r of h.view.rows.values()) if (r.thing === thing && r.item != null) return r.item as unknown as Item;
    for (const h of this.held.values()) {
      for (const r of h.view.rows.values()) for (const p of (r as unknown as Row).item?.parts ?? []) if (p.thing === thing && p.item != null) return p.item;
    }
    return undefined;
  }

  private newest(place: Key): number {
    let n = 0;
    for (const h of this.held.values()) {
      if (((h.view.name === "place" && h.view.args.place === place) || h.view.places?.has(place) === true) && h.view.args.before === undefined) n = Math.max(n, h.view.last);
    }
    return n;
  }

  // --- What's new ---

  private count(m: Extract<Change, { new: Key }>): void {
    const muted = m.actor !== null && this.own !== null && [...this.own.mute.rows.values()].some((r) => r.who === m.actor && (typeof r.until !== "string" || Date.parse(r.until) > Date.now()));
    const silent = m.quiet || m.actor === this.person || muted;
    const groups = this.own === null ? [] : [...this.own.member.rows.values()].map((r) => r.of);
    const mentions = m.refers?.some((r) => r.how === "mention" && (r.to === this.person || groups.includes(r.to))) === true;
    for (const h of this.held.values()) {
      if (silent) h.view.pass(m.new, m.pos);
      else if (h.view.count(m.new, m.pos, mentions)) this.touch(h);
    }
  }

  // --- Who is here, and what passes ---

  private takeHere(m: Record<string, Json>): void {
    const here = typeof m.here === "string" ? this.said.get(m.here) : undefined;
    if (here !== undefined) for (const [k, s] of here) if ((m.left as string[] | undefined)?.includes(s.person) === true) here.delete(k);
    for (const h of this.held.values()) {
      const { name, args } = h.view;
      if (name === "here" && m.here === args.place) {
        h.view.put(((m.join ?? []) as unknown as { person: Key }[]).map((p) => [p.person, p as unknown as Fields] as const), (m.left ?? []) as string[], m.whole === true);
        this.touch(h);
      } else if (name === "people" && !("here" in m)) {
        const wanted = new Set((args.people ?? []) as string[]);
        const join = ((m.around ?? []) as unknown as { person: Key }[]).filter((p) => wanted.has(p.person));
        const left = ((m.away ?? []) as string[]).filter((p) => wanted.has(p));
        if (join.length + left.length === 0) continue;
        h.view.put(join.map((p) => [p.person, p as unknown as Fields] as const), left, false);
        this.touch(h);
      }
    }
  }

  /** What this connection is doing, for whoever is told who's around. */
  be(doing: string): void {
    if (this.doing === doing) return;
    this.doing = doing;
    this.connection.send({ doing });
  }

  /**
   * Says something that's so for now in a place whose `here` is open: typing, where a cursor is.
   * It's said again for as long as it's so; `null` says it no longer is. Nothing keeps it.
   */
  tell(place: Key, what: string, value: Json): void {
    const k = `${place} ${what}`;
    const was = this.telling.get(k);
    clearInterval(was);
    this.telling.delete(k);
    if (value === null && was === undefined) return;
    this.connection.send({ now: place, what, value: value ?? false });
    if (value !== null) this.telling.set(k, setInterval(() => { this.connection.send({ now: place, what, value }); }, AGAIN_MS));
  }

  /** What others say is so for now in a place, by what it's about. */
  passes(place: Key, what: string): Said[] {
    return [...(this.said.get(place)?.values() ?? [])].filter((s) => s.what === what);
  }
  onPassing(fn: (place: Key) => void): () => void {
    return this.passing.watch(fn);
  }

  private takePassing(m: Record<string, Json>): void {
    const place = m.now as Key;
    let here = this.said.get(place);
    if (here === undefined) this.said.set(place, (here = new Map<string, Said & { what: string; at: number }>()));
    for (const [person, connection, what, value] of m.says as [Key, string, string, Json][]) {
      if (connection === this.hello?.connection) continue;
      const k = `${connection} ${what}`;
      if (value === false) here.delete(k);
      else here.set(k, { person, connection, what, value, at: Date.now() });
    }
    this.passing.tell(place);
  }

  private forgetSaid(): void {
    for (const [place, here] of this.said) {
      const was = here.size;
      for (const [k, s] of here) if (Date.now() - s.at > HOLDS_MS) here.delete(k);
      if (here.size !== was) this.passing.tell(place);
      if (here.size === 0) this.said.delete(place);
    }
  }
}
