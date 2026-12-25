/**
 * The client's views as Solid sees them: rows that stay the same object while they're the same row,
 * so what draws one stays and only what's different in it is drawn again.
 */
import { batch, createComputed, createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor } from "solid-js";
import { createStore, reconcile, type SetStoreFunction } from "solid-js/store";
import { Timeline, type Args, type Client, type Fields, type Key, type Line, type Refusal, type Row } from "../client/index.ts";
import type { Loaded } from "../public/space/read.ts";

export interface Live<T> {
  rows: Accessor<readonly T[]>;
  ids: Accessor<readonly string[]>;
  row: (id: string) => T | undefined;
  /** Whether there's something to show, from before or as it is. */
  ready: Accessor<boolean>;
  /** Whether the server has said how it is now. */
  current: Accessor<boolean>;
  refused: Accessor<Refusal | null>;
}

/** What a view asks: its name and arguments. */
export interface Ask {
  view: string;
  args?: Args;
}

/** Stores write into what they hold, and the client's rows are everyone's. */
const copy = <T>(v: T): T => (Array.isArray(v) ? (v.map(copy) as T) : typeof v === "object" && v !== null ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x as unknown)])) as T) : v);

type Held = Record<string, Fields>;
const put = (set: SetStoreFunction<Held>, held: Held, id: string, row: Fields | undefined): void => {
  if (row === undefined) set(id, undefined as never);
  else if (held[id] === undefined) set(id, copy(row));
  else set(id, reconcile(copy(row), { key: "thing", merge: true }));
};

/**
 * Keeps the view that `ask` says open for as long as it says so; null opens none. With `hold`, what
 * the last question gave stays until the next one is answered, for a question that grows.
 */
export function createView<T = Row>(client: Client, ask: () => Ask | null, o: { hold?: boolean } = {}): Live<T> {
  const [held, setHeld] = createStore<Held>({});
  const [ids, setIds] = createSignal<readonly string[]>([]);
  const question = createMemo(ask, null, { equals: (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b) });
  /** How the view of the question `of` stands. */
  const [state, setState] = createSignal<{ of: Ask | null; ready: boolean; current: boolean; refused: Refusal | null }>({ of: null, ready: false, current: false, refused: null }, { equals: (a, b) => a.of === b.of && a.ready === b.ready && a.current === b.current && a.refused === b.refused });
  // Whoever looks between a question's change and its view's opening is told of no view yet, not of the last one.
  const now = () => { const s = state(); return o.hold === true || s.of === question() ? s : null; };
  createComputed(() => {
    const q = question();
    const view = q === null ? null : client.open(q.view, q.args);
    /** Whether what's held is still the last question's. */
    let holding = o.hold === true && view?.state === "waiting";
    const how = () => { setState(view === null ? { of: q, ready: false, current: false, refused: null } : { of: q, ready: view.state === "ready", current: view.current, refused: view.refusal }); };
    const all = () => {
      batch(() => {
        for (const id of Object.keys(held)) if (view?.rows.has(id) !== true) put(setHeld, held, id, undefined);
        if (view !== null) for (const [id, row] of view.rows) put(setHeld, held, id, row);
        setIds(view?.ids.slice() ?? []);
        how();
      });
    };
    if (!holding) untrack(all);
    if (view === null) return;
    view.watch((rows, order) => {
      if (holding) {
        if (view.state === "waiting") return;
        holding = false;
        all();
        return;
      }
      batch(() => {
        for (const id of rows ?? view.rows.keys()) put(setHeld, held, id, view.rows.get(id));
        if (order) setIds(view.ids.slice());
        how();
      });
    });
    onCleanup(() => { view.close(); });
  });
  return {
    rows: createMemo(() => ids().flatMap((id) => (held[id] === undefined ? [] : [held[id] as T]))),
    ids,
    row: (id) => held[id] as T | undefined,
    ready: () => now()?.ready === true,
    current: () => now()?.current === true,
    refused: () => now()?.refused ?? null,
  };
}

/** One thing as the viewer sees it. */
export function createThing(client: Client, id: () => Key | null): { thing: Accessor<Row | null>; live: Live<Row> } {
  const live = createView(client, () => {
    const k = id();
    return k === null ? null : { view: "thing", args: { things: [k] } };
  });
  return { live, thing: () => { const k = id(); return k === null ? null : (live.row(k) ?? null); } };
}

/** The one row of a view that has one. */
export const createOne = <T>(client: Client, ask: () => Ask | null): Accessor<T | null> => {
  const v = createView<T>(client, ask);
  return () => v.rows()[0] ?? null;
};

export interface PlaceList extends Live<Row> {
  /** Asks for more, further back. */
  older: (count: number) => void;
  /** Whether the oldest there is is among them. */
  whole: Accessor<boolean>;
}

/** What's in a line from its newest back, as far as somebody has gone; `count` at first. */
export function createTimeline(client: Client, of: () => Line | null, count: number): PlaceList {
  const [held, setHeld] = createStore<Held>({});
  const [ids, setIds] = createSignal<readonly string[]>([]);
  const [state, setState] = createSignal<{ ready: boolean; current: boolean; whole: boolean; refused: Refusal | null }>({ ready: false, current: false, whole: false, refused: null }, { equals: (a, b) => a.ready === b.ready && a.current === b.current && a.whole === b.whole && a.refused === b.refused });
  let line: Timeline | null = null;
  const at = createMemo(of, null, { equals: (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b) });
  createComputed(() => {
    const p = at();
    const t = p === null ? null : new Timeline(client, p, count);
    line = t;
    const all = () => {
      const rows: ReadonlyMap<string, Row> = t?.rows() ?? new Map<string, Row>();
      batch(() => {
        for (const id of Object.keys(held)) if (!rows.has(id)) put(setHeld, held, id, undefined);
        for (const [id, r] of rows) if (held[id] === undefined) put(setHeld, held, id, r as unknown as Fields);
        setIds([...rows.keys()]);
        setState(t === null ? { ready: false, current: false, whole: false, refused: null } : { ready: t.state === "ready", current: t.current, whole: t.whole, refused: t.refusal });
      });
    };
    untrack(all);
    if (t === null) return;
    t.watch((rows, order) => {
      batch(() => {
        for (const id of rows ?? []) if (held[id] !== undefined) { const r = t.rows().get(id); if (r !== undefined) put(setHeld, held, id, r as unknown as Fields); }
        if (order || state().current !== t.current || state().refused !== t.refusal || state().whole !== t.whole || !state().ready) all();
      });
    });
    onCleanup(() => {
      if (line === t) line = null;
      t.close();
    });
  });
  return {
    rows: createMemo(() => ids().flatMap((id) => (held[id] === undefined ? [] : [held[id] as unknown as Row]))),
    ids,
    row: (id) => held[id] as unknown as Row | undefined,
    ready: () => state().ready,
    current: () => state().current,
    refused: () => state().refused,
    whole: () => state().whole,
    older: (n) => { line?.older(n); },
  };
}

/** Asks for all of a list while it's drawn, a page after another, for what's drawn whole or put in order here. */
export function takeAll(list: PlaceList, wanted: () => boolean = () => true): void {
  createEffect(() => {
    // Nothing more is given while a page is on its way or the newest isn't sure, so each change is looked at again.
    list.ids();
    if (wanted() && list.ready() && list.current() && !list.whole()) list.older(200);
  });
}

/** A view as the parts that draw a load, a refusal or a value take it. */
export const loadedOf = <T>(live: Live<unknown>, value: () => T): Loaded<T> => {
  const no = live.refused();
  return no !== null ? { state: "error", message: no.why } : live.ready() ? { state: "ready", value: value() } : { state: "loading" };
};
