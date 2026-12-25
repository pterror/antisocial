/**
 * A place's items as a windowed list: only those in view and a screen either side are drawn, and
 * more are asked for as the end of what's held comes near. Built from interact list's modules:
 * `arrayList` over the ids held, `measuredRows`, `viewport`, `visibleRanks`, `windowing`,
 * `sizer`, and `render` with `flowMount` and the facets `place`, `measure`, `posInSet`, `mark`
 * (selection, grouping) and `reveal`; `move` steps the selection. Rank 0 is the newest item; with
 * `fromEnd` it's drawn at the bottom and the view starts there, as a chat does.
 */
import { arrayCount, arrayKeysAt, arrayList, arrayLocate, arrayStep, bottomIn, cell, flowMount, keepInPlace, mark, measure, measuredRows, move, place, posInSet, render, reveal, sizer, topIn, viewFrom, viewFromBottom, viewport, visibleRanks, windowing } from "@pterror/interact-list";
import { componentItems } from "@pterror/interact-solid";
import { createEffect, on, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import type { Key, Row as Item } from "../client/index.ts";
import { useCommand, type Provide } from "../public/use-command.ts";
import { when } from "./item.ts";
import type { PlaceList } from "./live.ts";

/** How many more are asked for at a time. */
const PAGE = 50;
/** A row's height in px until it's measured. */
const ESTIMATE = 72;
/** Messages by one author this close together, in ms, are drawn as a group. */
const GROUP_MS = 5 * 60 * 1000;

interface Watched<T> {
  get: () => T;
  watch: (listener: () => void) => () => void;
}

/** What an element scrolls in: itself where the stylesheet has it scroll (a chat's column), else the page or whatever of it scrolls. */
function scrollerOf(element: Element): Element {
  for (let at: Element | null = element; at !== null; ) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
    const root: Node = at.getRootNode();
    at = at.assignedSlot ?? at.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  }
  return document.scrollingElement ?? document.documentElement;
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
  list: PlaceList;
  place: Key;
  provide: Provide;
  go: (url: string) => void;
  fromEnd: boolean;
  label: string;
  /** Mark items written by the author of the item above, close in time, with `data-grouped`. */
  group: boolean;
  /** Whether the list's keys (next, previous, like, reply) are bound. */
  keys: boolean;
  like: ((row: Item) => void) | null;
  linkTo: (item: Key) => string;
  drawItem: (row: Item, depth: number) => JSX.Element;
  motion: WindowedMotion;
  reading: {
    /** Told when the newest item is in view while the page is visible: the viewer has read to it. */
    reached: (place: Key, pos: number) => void;
    /** The position the view starts at, if any (the first the viewer hasn't read); undefined while it isn't known, and until it is, nothing is `reached`. */
    first: () => number | null | undefined;
  } | null;
  /** The item the view goes to and marks, as far back as it is; null for none. */
  at: () => Key | null;
  /** Whether the viewer wrote an item: when one of theirs arrives as the newest, the list goes to it, as a chat does after you send. */
  own: (row: Item) => boolean;
  /** Told of each item someone else wrote that arrives as the newest while the list is drawn. */
  arrived: ((row: Item) => void) | null;
  /** Drawn where there's nothing. */
  empty: JSX.Element;
}

/** How near the newest end, in px, the list counts as scrolled to it. */
const AT_END = 8;
/** Room left over the item a list starts at (px), for what's laid over the list's top. */
const START_MARGIN = 36;
/** How long a list waits for the item it starts at to be drawn before it goes on without (ms). */
const START_WAIT = 5000;
/** How many are asked for at a time while looking for an item further back. */
const LOOK = 200;
/** How long an item gone to stays marked (ms). */
const FLASH = 1600;
/** How long the item a list starts at must stay put before the list counts as placed (ms). */
const START_SETTLE = 300;

/**
 * The list for one place, in one direction. Each row is a Solid component made through interact's
 * `componentItems` and placed by `render`'s facets. Made for the place it's first given: draw
 * another one for another place.
 */
export function Windowed(props: WindowedProps) {
  const { list: held, place: here, fromEnd, group, motion } = props;
  let box!: HTMLDivElement;
  let list!: HTMLOListElement;
  const row = (id: string) => held.row(id);
  let live: { by: (n: number) => void; selected: () => Item | undefined } | null = null;

  function Row(p: { key: string }) {
    return <li><Show when={row(p.key)}>{(t) => props.drawItem(t(), 0)}</Show></li>;
  }

  onMount(() => {
    const scroller = scrollerOf(box);
    const keys = arrayList<string>(untrack(held.ids));
    const source = { ...arrayKeysAt(keys), locate: arrayLocate(keys.keys), count: arrayCount(keys), step: arrayStep(keys.keys) };
    const layout = measuredRows<string>(ESTIMATE);
    const visible = viewport(scroller);
    const top = topIn(list, scroller);
    const shown = fromEnd ? viewFromBottom({ visible, bottom: bottomIn(list, scroller) }) : viewFrom({ visible, top });
    const selected = cell<string | undefined>(undefined);
    /** The item kept where it is on the screen. */
    const steady = cell<string | undefined>(undefined);
    const windowed = windowing({
      keep: {
        get: () => [...new Set([selected.get(), steady.get()].filter((k) => k !== undefined))],
        watch: (listener) => { const stops = [selected, steady].map((c) => c.watch(() => { listener(); })); return () => { for (const stop of stops) stop(); }; },
      },
      keysAt: source,
      locate: source.locate,
      ranks: visibleRanks({ count: source.count, layout, visible: shown }),
    });
    const stopSizer = sizer({ count: source.count, element: list, layout });

    /** The item drawn above another: the older one in a chat. */
    const above = (key: string): Item | undefined => {
      const r = windowed.rank(key);
      const k = r === undefined ? undefined : keys.keys()[fromEnd ? r + 1 : r - 1];
      return k === undefined ? undefined : row(k);
    };
    const itemsChanged = listeners<() => void>();
    const watchItems = (listener: () => void) => {
      const stops = [itemsChanged.watch(listener), windowed.watchRanks(listener)];
      return () => {
        for (const stop of stops) stop();
      };
    };
    const grouped = {
      has: (key: string) => {
        if (!group) return false;
        const t = row(key);
        const prev = above(key);
        return t !== undefined && prev !== undefined && prev.item?.author === t.item?.author && Math.abs(when(t.item) - when(prev.item)) < GROUP_MS;
      },
      watch: watchItems,
    };
    // The first item of each day, for a divider: one whose day differs from the item above it, or the oldest.
    const dayStart = {
      has: (key: string) => {
        const t = row(key);
        if (t === undefined) return false;
        const prev = above(key);
        return prev === undefined ? untrack(held.whole) : new Date(when(t.item)).toDateString() !== new Date(when(prev.item)).toDateString();
      },
      watch: watchItems,
    };
    const setSize: Watched<number> = { get: () => (untrack(held.whole) ? source.count.get() : -1), watch: (listener) => source.count.watch(listener) };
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
    let fromEndPx = 0;
    const { reading, own, arrived } = props;
    const newest = () => { const k = keys.keys()[0]; return k === undefined ? undefined : row(k); };
    let started = reading === null && props.at() === null;
    let newestSeen = newest()?.thing;
    /** Stops placing the list at the item it starts at. */
    let stopStart = (): void => undefined;
    /** Goes to the newest item when it's a new one of the viewer's own; tells of it when it's someone else's. */
    const toOwn = () => {
      const t = newest();
      if (t === undefined || t.thing === newestSeen) return;
      const first = newestSeen === undefined;
      newestSeen = t.thing;
      if (first) return;
      if (!own(t)) {
        arrived?.(t);
        return;
      }
      if (!fromEnd) return;
      stopStart();
      started = true;
      scroller.scrollTop = scroller.scrollHeight;
      fromEndPx = 0;
    };
    const seen = () => {
      const t = newest();
      if (reading === null || !started || t === undefined || t.waiting !== undefined || document.visibilityState !== "visible") return;
      if (shown.get().start <= AT_END) reading.reached(here, t.pos);
    };
    /** Asks for more once what's held ends less than two screens from what's in view. */
    const more = () => {
      if (untrack(held.whole) || !untrack(held.ready)) return;
      const { end } = shown.get();
      if (layout.extent(source.count.get()).height - end < 2 * scroller.clientHeight) held.older(PAGE);
    };
    document.addEventListener("visibilitychange", seen);
    const stops = [shown.watch(() => { seen(); more(); }), () => { document.removeEventListener("visibilitychange", seen); }];
    const moves = move({ from: selected.get, step: source.step, to: (k) => { selected.set(k); } });
    live = {
      by: (n) => void moves.by(n),
      selected: () => {
        const k = selected.get();
        return k === undefined ? undefined : row(k);
      },
    };
    // Drawn from its end, the list keeps its distance from the end as rows are measured and arrive, as a chat stays at its newest message.
    const keepEnd = () => { fromEndPx = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight; };
    const resized = new ResizeObserver(() => { if (fromEnd) scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - fromEndPx; });
    if (fromEnd) {
      scroller.scrollTop = scroller.scrollHeight;
      scroller.addEventListener("scroll", keepEnd);
      resized.observe(list);
      resized.observe(scroller);
    }
    // Drawn from the newest down, what's being read stays where it is while others arrive above it or are measured; with the newest in view, what arrives is seen to.
    else {
      // Near the page's end, the scroll that keeps it can stop short until the list has grown to its new height; that isn't the reader scrolling, so the item held stays the same and is put right once it has.
      let ours = false;
      stops.push(keepInPlace({
        visible: { get: shown.get, watch: (listener) => shown.watch(() => { if (ours) ours = false; else listener(); }) },
        scrollBy: (px) => {
          if (shown.get().start <= 0) return;
          const before = scroller.scrollTop;
          shown.scrollBy(px);
          ours = scroller.scrollTop !== before;
        },
        layout,
        drawn: windowed,
        prefer: selected.get,
        hold: (k) => { steady.set(k); },
      }));
    }
    // The rows are drawn after what's placed them, so what they hold is known first.
    createEffect(on([held.ids, held.whole], ([ids]) => {
      keys.set(ids);
      for (const fn of itemsChanged.set) fn();
      toOwn();
      seen();
      more();
    }));
    {
      /** The item to start at, until it's drawn and placed at the top. */
      let pending: string | null = null;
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
      /** Where what's looked for is among those held, and whether that's all there is to look through. */
      interface Goal { find: (all: readonly string[]) => { rank: number; sure: boolean }; more: number; then?: (key: string) => void }
      const firstUnread = (first: number): Goal => ({
        more: PAGE,
        find: (all) => {
          // From the newest back: the last one that isn't before the first unread is it.
          let rank = -1;
          for (let i = 0; i < all.length; i++) if ((row(all[i] ?? "")?.pos ?? 0) >= first) rank = i; else break;
          const oldest = all.at(-1);
          return { rank, sure: oldest !== undefined && (row(oldest)?.pos ?? 0) <= first };
        },
      });
      const oneItem = (id: Key): Goal => ({
        more: LOOK,
        find: (all) => { const rank = all.indexOf(id); return { rank, sure: rank >= 0 }; },
        then: (key) => {
          const el = list.querySelector<HTMLElement>(`article.item[data-id="${CSS.escape(key)}"]`);
          if (el === null) return;
          el.dataset.flash = "";
          setTimeout(() => { delete el.dataset.flash; }, FLASH);
        },
      });
      createEffect(() => {
        const id = props.at();
        if (id === null || !held.ready()) return;
        untrack(() => { stopStart(); started = false; start(oneItem(id)); });
      });
      createEffect(() => {
        const first = reading?.first();
        if (first === undefined || started || untrack(props.at) !== null || !held.ready()) return;
        untrack(() => { if (first === null) begin(); else start(firstUnread(first)); });
      });
      const start = (goal: Goal) => {
        moved = Date.now();
        let until = Date.now() + START_WAIT;
        let had = 0;
        let stopped = false;
        const step = () => {
          if (live === null || started || stopped) return;
          const all = keys.keys();
          if (all.length > had) { had = all.length; until = Date.now() + START_WAIT; }
          const { rank, sure } = goal.find(all);
          const reachedIt = sure || untrack(held.whole);
          if (!reachedIt) held.older(goal.more);
          else if (pending === null && rank >= 0) {
            // Placed where the layout estimates, which draws it, and then exactly.
            pending = all[rank] ?? null;
            scroller.scrollTop = top.get() + (fromEnd ? fromTop(layout, source.count).place(rank).y : layout.place(rank).y);
          }
          if (reachedIt && (rank < 0 || place())) {
            const at = all[rank];
            begin();
            if (at !== undefined) goal.then?.(at);
          }
          else if (Date.now() < until) requestAnimationFrame(step);
          else {
            // It couldn't be found or drawn: start where a list starts without one.
            if (fromEnd) scroller.scrollTop = scroller.scrollHeight;
            begin();
          }
        };
        stopStart = () => { pending = null; started = true; stopped = true; };
        step();
      };
    }
    onCleanup(() => {
      resized.disconnect();
      scroller.removeEventListener("scroll", keepEnd);
      live = null;
      for (const stop of stops) stop();
      rendered.stop();
      stopSizer();
      visible.stop();
      list.replaceChildren();
    });
  });

  const keyed = () => props.keys;
  useCommand(props.provide, "feed.next", () => { live?.by(1); }, keyed);
  useCommand(props.provide, "feed.previous", () => { live?.by(-1); }, keyed);
  useCommand(props.provide, "feed.like", () => {
    const t = live?.selected();
    if (t) props.like?.(t);
  }, () => props.keys && props.like !== null && live?.selected() !== undefined);
  useCommand(props.provide, "feed.reply", () => {
    const t = live?.selected();
    if (t) props.go(props.linkTo(t.thing));
  }, () => props.keys && live?.selected() !== undefined);

  return (
    <div class="items-scroll" data-from={fromEnd ? "end" : "start"} ref={box}>
      <ol class="items" aria-label={props.label} aria-busy={!held.ready()} ref={list} />
      <Show when={held.ready() && held.whole() && held.ids().length === 0}>{props.empty}</Show>
    </div>
  );
}
