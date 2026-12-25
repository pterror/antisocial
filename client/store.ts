/** Where a client keeps what has to outlive it: acts not yet answered, and rows to start from next time. */
import type { Args, Json, Key, Person, Refusal } from "./protocol.ts";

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
  /** Forgets everything of one person. */
  forget(person: Key): Promise<void>;
}

/** Keeps nothing past the program's end. */
export function memoryStore(): Store {
  const acts = new Map<string, Queued>();
  const views = new Map<string, KeptView>();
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
    forget: (person) => {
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
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("acts", { keyPath: "request" }).createIndex("person", "person");
      open.result.createObjectStore("views").createIndex("at", "at");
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
  const prune = async (most = VIEWS) => {
    const extra = (await read("views", (s) => s.count())) - most;
    if (extra <= 0) return;
    const keys = await read("views", (s) => s.index("at").getAllKeys(null, extra));
    await write("views", (s) => { for (const k of keys) s("views").delete(k); });
  };
  void prune().catch(() => undefined);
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
        await save(list.map(([k]) => [k, null]));
      }
    },
    forget: async (person) => {
      await write("views", (s) => { s("views").delete(IDBKeyRange.bound(`${person} `, `${person} \uffff`)); });
      const mine = await read("acts", (s) => s.index("person").getAllKeys(person));
      await write("acts", (s) => { for (const k of mine) s("acts").delete(k); });
    },
  };
}
