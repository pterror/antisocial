/**
 * A container's items as a windowed list: only those in view and a screen either side are fetched
 * and drawn, whatever the container's size. Built from interact list's modules: `cursorPages` over
 * the server's `page` projection, `measuredRows`, `viewport`, `visibleRanks`, `windowing`, `sizer`,
 * and `render` with `flowMount` and the facets `place`, `measure`, `posInSet`, `mark`
 * (selection, grouping) and `reveal`; `move` steps the selection. Rank 0 is the newest item; with
 * `fromEnd` it's drawn at the bottom and the view starts there, as a chat does.
 */
import { cell, cursorPages, flowMount, mark, measure, measuredRows, move, place, posInSet, render, reveal, sizer, viewport, visibleRanks, windowing } from "@pterror/interact-list";
import { createEffect, on, onCleanup, onMount, Show, type JSX } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { componentItems } from "@pterror/interact-solid";
import { when, type Thing } from "../things.ts";
import { useCommand, type Provide } from "../use-command.ts";
import { createChanges } from "./read.ts";
import { owner } from "../common.tsx";

const PAGE = 50;
/** A row's height in px until it's measured. */
const ESTIMATE = 72;
/** Messages by one author this close together, in ms, are drawn as a group. */
const GROUP_MS = 5 * 60 * 1000;

interface Watched<T> {
  get: () => T;
  watch: (listener: () => void) => () => void;
}

/** What a scroll container shows, measured from its bottom: the shape `viewport` gives, for lists drawn bottom up. */
function fromBottom(element: HTMLElement): Watched<{ start: number; end: number }> & { scrollBy: (px: number) => void; stop: () => void } {
  const inner = viewport(element);
  return {
    get: () => {
      const start = element.scrollHeight - element.scrollTop - element.clientHeight;
      return { start, end: start + element.clientHeight };
    },
    watch: inner.watch,
    scrollBy: (px) => {
      element.scrollTop -= px;
    },
    stop: inner.stop,
  };
}

/** A layout counted from the list's bottom, placed from its top: where `place` puts a row of a list drawn bottom up. */
function fromTop(layout: { place: (rank: number) => { y: number }; extent: (count: number) => { height: number }; watch: (listener: () => void) => () => void }, count: Watched<number>) {
  return {
    place: (rank: number) => ({ x: 0, y: layout.extent(count.get()).height - layout.place(rank + 1).y }),
    watch: (listener: () => void) => {
      const stops = [layout.watch(listener), count.watch(listener)];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
}

function listeners<L>() {
  const set = new Set<L>();
  return {
    set,
    watch(listener: L) {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
  };
}

/** Motion for the rows, as facets and a mount for interact list's `render`. */
export interface WindowedMotion {
  enter: <K>(ranks: Ranks<K>, from: "below" | "above") => Facet<K>;
  move: <K>(ranks: Ranks<K>, scroller: Element) => Facet<K>;
  exit: <K>(inner: Mount<K>, list: HTMLElement, scroller: Element) => Mount<K>;
}

interface Ranks<K> {
  rank: (key: K) => number | undefined;
  watchRanks: (listener: () => void) => () => void;
}

interface Facet<K> {
  apply: (key: K, element: Element) => void;
  watch: (listener: (keys?: readonly K[]) => void) => () => void;
}

interface Mount<K> {
  put: (key: K, element: Element, before: Element | undefined) => void;
  remove: (element: Element) => void;
}

export interface WindowedProps {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Up to `n` item ids in `container` after the cursor `after` (from the newest when none), and the cursor of the page after. */
  page: (container: string, after: string | undefined, n: number) => Promise<{ ids: readonly string[]; next: string | undefined }>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  provide: Provide;
  go: (url: string) => void;
  container: string;
  fromEnd: boolean;
  label: string;
  /** Mark items written by the author of the item above, close in time, with `data-grouped`. */
  group: boolean;
  /** Whether the list's keys (next, previous, like, reply) are bound. */
  keys: boolean;
  like: ((item: Thing) => void) | null;
  linkTo: (item: string) => string;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  motion: WindowedMotion;
  /** Told when the newest item is in view while the page is visible: the viewer has read to it. */
  reached: ((container: string, to: { item: string; at: number }) => void) | null;
  /** The item the view starts at, if any (the first the viewer hasn't read), asked once; until it answers, nothing is `reached`. */
  startAt: ((container: string) => Promise<string | null>) | null;
  /** Whether the viewer wrote an item: when one of theirs arrives as the newest, the list goes to it, as a chat does after you send. */
  own: (item: Thing) => boolean;
  /** Told of each item someone else wrote that arrives as the newest while the list is drawn. */
  arrived: ((item: Thing) => void) | null;
}

/** How near the newest end, in px, the list counts as scrolled to it. */
const AT_END = 8;
/** Room left over the item a list starts at (px), for what's laid over the list's top. */
const START_MARGIN = 36;
/** How long a list waits for the item it starts at to be drawn before it goes on without (ms). */
const START_WAIT = 5000;
/** How long the item a list starts at must stay put before the list counts as placed (ms). */
const START_SETTLE = 300;

/**
 * The list for one container, in one direction. Each row is a Solid component made through
 * interact's `componentItems` and placed by `render`'s facets; its item is drawn as soon as it has
 * loaded and follows it as it changes. Made for the container it's first given: draw another one
 * for another container.
 */
export function Windowed(props: WindowedProps) {
  const { container, fromEnd, group, page, things: readThings, motion } = props;
  let scroller!: HTMLDivElement;
  let list!: HTMLOListElement;
  const version = createChanges(props.changes);
  const [things, setThings] = createStore<Record<string, Thing>>({});
  let live: { refresh: () => void; by: (n: number) => void; selected: () => Thing | undefined } | null = null;

  function Row(p: { key: string }) {
    const held = () => {
      const t = things[p.key];
      return t?.held === true ? t : undefined;
    };
    return (
      <li>
        <Show when={held()} keyed fallback={<div class="loading" data-row aria-hidden="true" style={{ "block-size": `${String(ESTIMATE)}px` }} />}>
          {(t) => props.drawItem(t, 0)}
        </Show>
      </li>
    );
  }

  onMount(() => {
    const listChanged = listeners<() => void>();
    const source = cursorPages<string, string>({
      async read(from, pages) {
        const out: { cursor: string | undefined; keys: readonly string[]; next: string | undefined }[] = [];
        let cursor = from;
        for (let i = 0; i < pages; i++) {
          const p = await page(container, cursor, PAGE);
          const next = p.next;
          out.push({ cursor, keys: p.ids, next });
          if (next === undefined) break;
          cursor = next;
        }
        return out;
      },
      watch: (listener) => listChanged.watch(listener),
    });
    const layout = measuredRows<string>(ESTIMATE);
    const shown = fromEnd ? fromBottom(scroller) : viewport(scroller);
    const selected = cell<string | undefined>(undefined);
    const windowed = windowing({
      keep: { get: () => { const k = selected.get(); return k === undefined ? [] : [k]; }, watch: (listener) => selected.watch(() => { listener(); }) },
      keysAt: source,
      locate: source.locate,
      ranks: visibleRanks({ count: source.count, layout, visible: shown }),
    });
    const stopSizer = sizer({ count: source.count, element: list, layout });

    const thingsChanged = listeners<(keys?: readonly string[]) => void>();
    let asked = 0;
    let stale = false;
    const ask = () => {
      const drawn = windowed.keys();
      const want = stale ? drawn : drawn.filter((k) => !(k in things));
      if (want.length === 0) return;
      const question = ++asked;
      void readThings(want, 2).then((got) => {
        if (question !== asked) return;
        stale = false;
        for (const t of got) setThings(t.id, reconcile(structuredClone(t), { key: "id", merge: true }));
        for (const fn of thingsChanged.set) fn(got.map((t) => t.id));
      });
    };

    const byRank = () => {
      const out = new Map<number, string>();
      for (const k of windowed.keys()) {
        const r = windowed.rank(k);
        if (r !== undefined) out.set(r, k);
      }
      return out;
    };
    const grouped = {
      has: (key: string) => {
        if (!group) return false;
        const r = windowed.rank(key);
        const above = r === undefined ? undefined : byRank().get(fromEnd ? r + 1 : r - 1);
        const t = things[key];
        const prev = above === undefined ? undefined : things[above];
        return t !== undefined && prev !== undefined && prev.kind === t.kind && owner(prev).id === owner(t).id && Math.abs(when(t) - when(prev)) < GROUP_MS;
      },
      watch: (listener: (keys?: readonly string[]) => void) => {
        const stops = [thingsChanged.watch(() => { listener(); }), windowed.watchRanks(() => { listener(); })];
        return () => {
          for (const stop of stops) stop();
        };
      },
    };
    // The first item of each day, for a divider: one whose day differs from the item above it, or the oldest.
    const dayStart = {
      has: (key: string) => {
        const r = windowed.rank(key);
        const above = r === undefined ? undefined : byRank().get(fromEnd ? r + 1 : r - 1);
        const t = things[key];
        if (t === undefined) return false;
        const prev = above === undefined ? undefined : things[above];
        return prev === undefined ? source.ended.get() : new Date(when(t)).toDateString() !== new Date(when(prev)).toDateString();
      },
      watch: grouped.watch,
    };
    const setSize: Watched<number> = { get: () => (source.ended.get() ? source.count.get() : -1), watch: (listener) => source.count.watch(listener) };
    const rows = componentItems(Row);
    const rendered = render<string>({
      drawn: windowed,
      create: rows.create,
      drop: rows.drop,
      mount: motion.exit(flowMount(list), list, scroller),
      facets: [
        place({ rank: windowed, layout: fromEnd ? fromTop(layout, source.count) : layout }),
        motion.move(windowed, scroller),
        motion.enter(windowed, fromEnd ? "below" : "above"),
        measure({ rank: windowed, measure: layout.measure }),
        posInSet({ position: windowed, count: setSize }),
        mark({ test: { has: (k: string) => selected.has(k), watch: (listener) => selected.watch((keys) => { listener(keys); }) }, attribute: "data-state", on: "selected" }),
        mark({ test: grouped, attribute: "data-grouped", on: "" }),
        mark({ test: dayStart, attribute: "data-day-start", on: "" }),
        reveal(selected),
      ],
    });
    const busy = () => {
      list.setAttribute("aria-busy", String(windowed.keys().length === 0 && source.count.get() > 0));
    };
    const { reached, startAt, own, arrived } = props;
    let started = startAt === null;
    let newestSeen: string | undefined;
    /** Stops placing the list at the item it starts at. */
    let stopStart = (): void => undefined;
    /** Goes to the newest item when it's a new one of the viewer's own; tells of it when it's someone else's. */
    const toOwn = () => {
      const newest = byRank().get(0);
      const t = newest === undefined ? undefined : things[newest];
      if (t === undefined || newest === newestSeen) return;
      const first = newestSeen === undefined;
      newestSeen = newest;
      if (first) return;
      if (!own(t)) {
        arrived?.(t);
        return;
      }
      stopStart();
      started = true;
      scroller.scrollTop = fromEnd ? scroller.scrollHeight : 0;
    };
    const seen = () => {
      if (reached === null || !started || document.visibilityState !== "visible") return;
      const newest = byRank().get(0);
      const t = newest === undefined ? undefined : things[newest];
      if (t?.held !== true) return;
      const gap = fromEnd ? scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight : scroller.scrollTop;
      if (gap <= AT_END) reached(container, { item: t.id, at: t.at ?? 0 });
    };
    document.addEventListener("visibilitychange", seen);
    const stops = [windowed.watch(ask), windowed.watch(busy), source.count.watch(busy), shown.watch(seen), thingsChanged.watch(() => { toOwn(); seen(); }), () => { document.removeEventListener("visibilitychange", seen); }];
    const moves = move({ from: selected.get, step: source.step, to: (k) => { selected.set(k); } });
    live = {
      refresh: () => {
        stale = true;
        for (const fn of listChanged.set) fn();
        ask();
      },
      by: (n) => void moves.by(n),
      selected: () => {
        const k = selected.get();
        return k === undefined ? undefined : things[k];
      },
    };
    ask();
    busy();
    // Drawn from its end, the list keeps its distance from the end as rows are measured and arrive, as a chat stays at its newest message.
    let fromEndPx = 0;
    const keepEnd = () => { fromEndPx = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight; };
    const resized = new ResizeObserver(() => { if (fromEnd) scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - fromEndPx; });
    if (fromEnd) {
      scroller.scrollTop = scroller.scrollHeight;
      scroller.addEventListener("scroll", keepEnd);
      resized.observe(list);
      resized.observe(scroller);
    }
    if (startAt !== null) {
      /** The item to start at, until it's drawn and placed at the top. */
      let pending: string | null = null;
      stopStart = () => { pending = null; };
      const begin = () => {
        pending = null;
        started = true;
        seen();
      };
      /**
       * Keeps `pending` at the top, frame by frame, while the rows around it are drawn and measured;
       * true once nothing has moved for `START_SETTLE` ms (it's at the top, or as near as the list can scroll).
       */
      let moved = Date.now();
      const place = (): boolean => {
        if (pending === null || live === null) return true;
        const row = list.querySelector(`article.item[data-id="${CSS.escape(pending)}"]`);
        if (row === null) return false;
        const before = scroller.scrollTop;
        scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - START_MARGIN;
        if (Math.abs(scroller.scrollTop - before) >= 1) moved = Date.now();
        return Date.now() - moved >= START_SETTLE;
      };
      void startAt(container).then((key) => {
        if (key === null || live === null) {
          begin();
          return;
        }
        pending = key;
        moved = Date.now();
        const until = Date.now() + START_WAIT;
        // Its rank is known once the pages up to it are; then it's placed where the layout estimates, which draws it, and then exactly.
        let rank: number | undefined;
        let locating = false;
        const step = () => {
          if (live === null || pending === null) return;
          if (rank === undefined && !locating) {
            locating = true;
            void source.locate(key).then((r) => {
              locating = false;
              rank = r;
              if (r !== undefined && live !== null) scroller.scrollTop = fromEnd ? fromTop(layout, source.count).place(r).y : layout.place(r).y;
            });
          }
          if (rank !== undefined && place()) begin();
          else if (Date.now() < until) requestAnimationFrame(step);
          else {
            // It couldn't be found or drawn: start where a list starts without one.
            if (fromEnd) scroller.scrollTop = scroller.scrollHeight;
            begin();
          }
        };
        step();
      }, begin);
    }
    onCleanup(() => {
      resized.disconnect();
      scroller.removeEventListener("scroll", keepEnd);
      live = null;
      for (const stop of stops) stop();
      rendered.stop();
      stopSizer();
      shown.stop();
      list.replaceChildren();
    });
  });

  createEffect(on(version, () => { live?.refresh(); }, { defer: true }));

  const keyed = () => props.keys;
  useCommand(props.provide, "feed.next", () => { live?.by(1); }, keyed);
  useCommand(props.provide, "feed.previous", () => { live?.by(-1); }, keyed);
  useCommand(props.provide, "feed.like", () => {
    const t = live?.selected();
    if (t) props.like?.(t);
  }, () => props.keys && props.like !== null && live?.selected() !== undefined);
  useCommand(props.provide, "feed.reply", () => {
    const t = live?.selected();
    if (t) props.go(props.linkTo(t.id));
  }, () => props.keys && live?.selected() !== undefined);

  return (
    <div class="items-scroll" data-from={fromEnd ? "end" : "start"} ref={scroller}>
      <ol class="items" aria-label={props.label} ref={list} />
    </div>
  );
}
