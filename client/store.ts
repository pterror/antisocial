/** Where a client keeps what has to outlive it: acts not yet answered, and rows to start from next time. */
import type { Args, Item, Json, Key, Person, Refusal } from "./protocol.ts";

/** An act as it was done, until the server has answered it, or for as long as what was refused is wanted. */
export interface Queued {
  request: string;
  person: Key;
  act: string;
  args: Args;
  /** When it was done, in ms. */
  at: number;
  /** Counts up over all of a store's acts, whichever client put them there. */
  n: number;
  /** What whoever did it needs to know of it should it be refused, for words that are to be had again then. The server isn't told. */
  note?: Json;
  /** Why the server wouldn't. It's not sent again. */
  refused?: Refusal;
  /** Things made of files here that the server is to have all of before this is sent, since whoever sees this would see them as broken. */
  whole?: readonly Key[];
  /** Takes back what may never have been done, so it's no matter if there's no such thing. */
  unsure?: true;
}

/** A file that's to be sent, until the server has all of it. */
export interface KeptFile {
  person: Key;
  /** What it's named by to the server. */
  hash: string;
  name: string;
  size: number;
  type: string;
  /** Null where they couldn't be kept: then only the page it was chosen in has them. */
  bytes: Blob | null;
  why: "full" | "big" | "failed" | null;
  /** The things made of it, as they're to come out. */
  made: readonly (readonly [Key, Item])[];
}

/** A file that would take more of the room there is than is sensible. */
export class TooBig extends Error {}

/** What clients of one store tell each other: that somebody let go of acts, `undone` before they were sent. */
export interface Told {
  person: Key;
  requests: readonly string[];
  undone: boolean;
}

export interface KeptView {
  /** Row ids with the version each was given as; without one it has changed since. */
  rows: readonly (readonly [string, string | undefined, Readonly<Record<string, Json>>])[];
  people: readonly Person[];
  places?: readonly Key[];
  /** Whether it was at the end of its place, where what's new goes. */
  tail?: boolean;
  /** Of a text: every edit up to this version is among the rows, or in one that stands for it. */
  complete?: number;
  /** When it was last written, in ms. */
  at: number;
}

export interface Store {
  acts(person: Key): Promise<Queued[]>;
  /** Writes an act down, in place of the one asked as `instead`. `firmly`: also against the machine losing power, which takes longer. */
  putAct(q: Queued, o?: { instead?: string; firmly?: boolean }): Promise<void>;
  view(key: string): Promise<KeptView | undefined>;
  /** Writes views down and forgets acts, both or neither: an act is only forgotten with what it changed written down. */
  save(views: readonly (readonly [string, KeptView | null])[], done: readonly string[]): Promise<void>;
  files(person: Key): Promise<KeptFile[]>;
  /** Writes a file down; throws `TooBig` or a `QuotaExceededError` if it can't keep it. */
  putFile(f: KeptFile): Promise<void>;
  /** Forgets a file, unless an act that's stored needs it, which another tab may have done. What's about the things in `over` doesn't count: those are given up. */
  dropFile(person: Key, hash: string, over?: readonly Key[]): Promise<void>;
  /** Says that this program has the bytes of a file that couldn't be kept, until what it gives is called, or it ends. */
  holdFile(person: Key, hash: string): () => void;
  isHeldElsewhere(person: Key, hash: string): Promise<boolean>;
  /** Tells the other clients of this store. */
  tell(t: Told): void;
  onTold(fn: (t: Told) => void): () => void;
  /** Forgets everything of one person. */
  forget(person: Key): Promise<void>;
}

const needs = (acts: readonly Queued[], f: KeptFile, over: readonly Key[]): boolean => {
  const all = JSON.stringify(acts.filter((a) => a.person === f.person && !(a.act === "add_media" && over.some((k) => k === a.args.key))).map((a) => a.args));
  return [f.hash, ...f.made.map(([thing]) => thing).filter((k) => !over.includes(k))].some((k) => all.includes(k));
};

/** Keeps nothing past the program's end. */
export function memoryStore(): Store {
  const acts = new Map<string, Queued>();
  const views = new Map<string, KeptView>();
  const files = new Map<string, KeptFile>();
  const listening = new Set<(t: Told) => void>();
  return {
    acts: (person) => Promise.resolve([...acts.values()].filter((a) => a.person === person).sort((a, b) => a.n - b.n)),
    putAct: (q, o = {}) => {
      if (o.instead !== undefined) acts.delete(o.instead);
      acts.set(q.request, q);
      return Promise.resolve();
    },
    view: (key) => Promise.resolve(views.get(key)),
    save: (list, done) => {
      for (const r of done) acts.delete(r);
      for (const [k, v] of list) {
        if (v === null) views.delete(k);
        else views.set(k, v);
      }
      return Promise.resolve();
    },
    files: (person) => Promise.resolve([...files.values()].filter((f) => f.person === person)),
    putFile: (f) => {
      files.set(`${f.person} ${f.hash}`, f);
      return Promise.resolve();
    },
    dropFile: (person, hash, over = []) => {
      const f = files.get(`${person} ${hash}`);
      if (f !== undefined && !needs([...acts.values()], f, over)) files.delete(`${person} ${hash}`);
      return Promise.resolve();
    },
    holdFile: () => () => undefined,
    isHeldElsewhere: () => Promise.resolve(false),
    tell: (t) => { for (const fn of [...listening]) fn(t); },
    onTold: (fn) => {
      listening.add(fn);
      return () => { listening.delete(fn); };
    },
    forget: (person) => {
      for (const [k, f] of files) if (f.person === person) files.delete(k);
      for (const [k, a] of acts) if (a.person === person) acts.delete(k);
      for (const k of views.keys()) if (k.startsWith(`${person} `)) views.delete(k);
      return Promise.resolve();
    },
  };
}

const asked = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((yes, no) => {
    r.onsuccess = () => { yes(r.result); };
    r.onerror = () => { no(r.error ?? new Error("the browser's database failed")); };
  });
const finished = (t: IDBTransaction): Promise<void> =>
  new Promise((yes, no) => {
    t.oncomplete = () => { yes(); };
    t.onabort = t.onerror = () => { no(t.error ?? new Error("the browser's database failed")); };
  });

const isFull = (e: unknown): boolean => e instanceof DOMException && e.name === "QuotaExceededError";

/** How many views are kept, the last written ones. */
const VIEWS = 300;

/** How often a page whose database doesn't open tells those before it, in ms. */
const TELL_MS = 250;

/**
 * Lets the database open where a page before this one was still opening it when it was left. The
 * browser freezes such a page to come back to it, and everybody else waits for the database as long
 * as it's frozen (Chromium 157). It drops a frozen page that's sent a message, so each listens while
 * it's opening and tells those before it. Gives what to call once it's open.
 */
function freeing(name: string): () => void {
  const channel = new BroadcastChannel(`opening ${name}`);
  channel.onmessage = () => undefined;
  const tell = () => { channel.postMessage(null); };
  tell();
  const telling = setInterval(tell, TELL_MS);
  return () => {
    clearInterval(telling);
    channel.close();
  };
}

/**
 * In the browser's IndexedDB, shared by its tabs. It's there at once, and whatever is asked of it
 * waits for the database to open.
 */
export function browserStore(name = "world"): Store {
  let opened: Promise<IDBDatabase> | null = null;
  /** Opens it again if it was closed: by the browser, when what it keeps is cleared, or for another tab. */
  const database = (): Promise<IDBDatabase> => {
    if (opened !== null) return opened;
    const free = freeing(name);
    const open = indexedDB.open(name, 2);
    open.onupgradeneeded = (e) => {
      const db = open.result;
      if (e.oldVersion < 1) {
        db.createObjectStore("acts", { keyPath: "request" }).createIndex("person", "person");
        db.createObjectStore("views").createIndex("at", "at");
      }
      if (e.oldVersion < 2) db.createObjectStore("files", { keyPath: ["person", "hash"] }).createIndex("person", "person");
    };
    const mine = asked(open).then((db) => {
      const closed = () => { if (opened === mine) opened = null; };
      db.onclose = closed;
      // Another tab may bring a newer shape of it; holding on would keep that tab waiting.
      db.onversionchange = () => { db.close(); closed(); };
      return db;
    });
    opened = mine;
    mine.catch(() => { if (opened === mine) opened = null; }).finally(free);
    return mine;
  };
  const read = async <T>(store: string, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => asked(fn((await database()).transaction(store).objectStore(store)));
  const write = async (stores: string | string[], fn: (s: (name: string) => IDBObjectStore) => void, durability: IDBTransactionDurability = "relaxed"): Promise<void> => {
    const t = (await database()).transaction(stores, "readwrite", { durability });
    const over = finished(t);
    fn((s) => t.objectStore(s));
    // Said now rather than found out once the requests have answered, which a page that's closing doesn't hear.
    t.commit();
    return over;
  };
  /** The texts that something they wrote is waiting for or was refused in: only these say where that stood. */
  const needed = async (): Promise<Set<IDBValidKey>> => {
    const acts = (await read("acts", (s) => s.getAll())) as Queued[];
    return new Set(acts.flatMap((q) => (q.act === "merge" ? [`${q.person} text ${JSON.stringify({ thing: q.args.thing })}`] : [])));
  };
  const prune = async (most = VIEWS) => {
    const extra = (await read("views", (s) => s.count())) - most;
    if (extra <= 0) return;
    const stay = await needed();
    const keys = await read("views", (s) => s.index("at").getAllKeys(null, extra));
    await write("views", (s) => { for (const k of keys) if (!stay.has(k)) s("views").delete(k); });
  };
  void prune().catch(() => undefined);
  const others = new BroadcastChannel(name);
  // It would keep a program without pages from ending.
  (others as { unref?: () => void }).unref?.();
  const lock = (person: Key, hash: string) => `${name} ${person} ${hash}`;
  /** Locks this page has, which `query` gives with everybody's. */
  const held = new Set<string>();
  const { locks, storage } = navigator as { locks?: LockManager; storage?: StorageManager };
  return {
    acts: async (person) => ((await read("acts", (s) => s.index("person").getAll(person))) as Queued[]).sort((a, b) => a.n - b.n),
    putAct: async (q, o = {}) => {
      const put = () => write("acts", (s) => {
        if (o.instead !== undefined) s("acts").delete(o.instead);
        s("acts").put(q);
      }, o.firmly === true ? "strict" : "relaxed");
      try {
        await put();
      } catch (e) {
        if (!isFull(e)) throw e;
        // What the server has too makes room for what it hasn't.
        await prune(0);
        await put();
      }
    },
    view: (key) => read("views", (s) => s.get(key) as IDBRequest<KeptView | undefined>),
    save: async (list, done) => {
      const save = (all: typeof list) => write(["acts", "views"], (s) => {
        for (const [k, v] of all) {
          if (v === null) s("views").delete(k);
          else s("views").put(v, k);
        }
        for (const r of done) s("acts").delete(r);
      });
      try {
        await save(list);
      } catch (e) {
        if (!isFull(e)) throw e;
        // An older one would be without what the acts did that go now, but for a text that's still needed that's better than none.
        const stay = await needed();
        await save(list.flatMap(([k, v]) => (v !== null && stay.has(k) ? [] : [[k, null] as const])));
      }
    },
    files: (person) => read("files", (s) => s.index("person").getAll(person)) as Promise<KeptFile[]>,
    putFile: async (f) => {
      const room = async () => {
        const { quota, usage } = (await storage?.estimate().catch(() => null)) ?? {};
        return quota === undefined || usage === undefined ? Infinity : quota - usage;
      };
      // One that takes most of what's left would leave none for words, which matter more and take next to nothing.
      if (f.bytes !== null && f.size > (await room()) / 2) throw new TooBig("the file is too big to keep");
      const put = () => write("files", (s) => { s("files").put(f); });
      try {
        await put();
      } catch (e) {
        if (!isFull(e)) throw e;
        await prune(0);
        await put();
      }
    },
    dropFile: async (person, hash, over = []) => {
      const t = (await database()).transaction(["acts", "files"], "readwrite");
      const done = finished(t);
      const files = t.objectStore("files");
      const file = files.get([person, hash]) as IDBRequest<KeptFile | undefined>;
      const acts = t.objectStore("acts").index("person").getAll(person) as IDBRequest<Queued[]>;
      acts.onsuccess = () => { if (file.result !== undefined && !needs(acts.result, file.result, over)) files.delete([person, hash]); };
      return done;
    },
    holdFile: (person, hash) => {
      const l = lock(person, hash);
      let release: () => void = () => undefined;
      const until = new Promise<void>((yes) => { release = yes; });
      held.add(l);
      // Shared, since each page that has them may say so.
      void locks?.request(l, { mode: "shared" }, () => until).catch(() => undefined);
      return () => {
        held.delete(l);
        release();
      };
    },
    isHeldElsewhere: async (person, hash) => {
      const l = lock(person, hash);
      const all = ((await locks?.query())?.held ?? []).filter((h) => h.name === l).length;
      return all > (held.has(l) ? 1 : 0);
    },
    tell: (t) => { others.postMessage(t); },
    onTold: (fn) => {
      const heard = (e: MessageEvent) => { fn(e.data as Told); };
      others.addEventListener("message", heard);
      return () => { others.removeEventListener("message", heard); };
    },
    forget: async (person) => {
      const files = await read("files", (s) => s.index("person").getAllKeys(person));
      await write("files", (s) => { for (const k of files) s("files").delete(k); });
      await write("views", (s) => { s("views").delete(IDBKeyRange.bound(`${person} `, `${person} \uffff`)); });
      const mine = await read("acts", (s) => s.index("person").getAllKeys(person));
      await write("acts", (s) => { for (const k of mine) s("acts").delete(k); });
    },
  };
}
