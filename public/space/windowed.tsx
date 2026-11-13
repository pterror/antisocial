/**
 * A container's items as a windowed list: only those in view and a screen either side are fetched
 * and drawn, whatever the container's size. Built from interact list's modules: `cursorPages` over
 * the server's `page` projection, `measuredRows`, `viewport`, `visibleRanks`, `windowing`, `sizer`,
 * and `render` with `flowMount` and the facets `content`, `place`, `measure`, `posInSet`, `mark`
 * (selection, grouping) and `reveal`; `move` steps the selection. Rank 0 is the newest item; with
 * `fromEnd` it's drawn at the bottom and the view starts there, as a chat does.
 */
import { cell, content, cursorPages, flowMount, mark, measure, measuredRows, move, place, posInSet, render, reveal, sizer, viewport, visibleRanks, windowing } from "@pterror/interact-list";
import { render as draw, type JSX } from "preact";
import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { paths, useVersion, when, type Session, type Thing } from "../api.ts";
import { useCommand } from "../commands.ts";
import { owner } from "../common.tsx";
import { go } from "../urls.ts";

const PAGE = 50;
/** A row's height in px until it's measured. */
const ESTIMATE = 72;
/** Messages by one author this close together, in ms, are drawn as a group. */
const GROUP_MS = 5 * 60 * 1000;

interface Watched<T> {
  get: () => T;
  watch: (listener: () => void) => () => void;
}

interface Changes {
  watch: (listener: (keys?: readonly string[]) => void) => () => void;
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

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${String(res.status)}`);
  return (await res.json()) as T;
}

export interface WindowedProps {
  s: Session;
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
}

interface Live {
  redraw: () => void;
  refresh: () => void;
  by: (n: number) => void;
  selected: () => Thing | undefined;
}

export function Windowed(props: WindowedProps) {
  const { s, container, fromEnd, group } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const live = useRef<Live | null>(null);
  const version = useVersion();

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const list = listRef.current;
    if (!scroller || !list) return;
    const listChanged = listeners<() => void>();
    const source = cursorPages<string, string>({
      async read(from, pages) {
        const out: { cursor: string | undefined; keys: readonly string[]; next: string | undefined }[] = [];
        let cursor = from;
        for (let i = 0; i < pages; i++) {
          const args: Record<string, string | number> = { scope: container, n: PAGE };
          if (cursor !== undefined) args.after = cursor;
          const p = await getJson<{ ids: string[]; next?: string | null }>(paths.project(s, "page", args, 0));
          const next = p.next ?? undefined;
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

    const things = new Map<string, Thing>();
    const thingsChanged = listeners<(keys?: readonly string[]) => void>();
    const redraws = listeners<(keys?: readonly string[]) => void>();
    let asked = 0;
    let stale = false;
    const ask = () => {
      const drawn = windowed.keys();
      const want = stale ? drawn : drawn.filter((k) => !things.has(k));
      if (want.length === 0) return;
      const question = ++asked;
      const q = new URLSearchParams({ device: s.device, as: s.as, depth: "2", ids: want.join(",") });
      void getJson<Thing[]>(`/api/things?${q.toString()}`).then((got) => {
        if (question !== asked) return;
        stale = false;
        for (const t of got) things.set(t.id, t);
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
        const t = things.get(key);
        const prev = above === undefined ? undefined : things.get(above);
        return t !== undefined && prev !== undefined && owner(prev).id === owner(t).id && Math.abs(when(t) - when(prev)) < GROUP_MS;
      },
      watch: (listener: (keys?: readonly string[]) => void) => {
        const stops = [thingsChanged.watch(() => { listener(); }), windowed.watchRanks(() => { listener(); })];
        return () => {
          for (const stop of stops) stop();
        };
      },
    };
    const setSize: Watched<number> = { get: () => (source.ended.get() ? source.count.get() : -1), watch: (listener) => source.count.watch(listener) };
    const changes: Changes = {
      watch: (listener) => {
        const stops = [thingsChanged.watch(listener), redraws.watch(listener)];
        return () => {
          for (const stop of stops) stop();
        };
      },
    };
    const row = (key: string) => {
      const t = things.get(key);
      return t?.held ? latest.current.drawItem(t, 0) : <div class="loading">…</div>;
    };
    const rendered = render<string>({
      drawn: windowed,
      create: () => document.createElement("li"),
      drop: (_key, element) => { draw(null, element); },
      mount: flowMount(list),
      facets: [
        content({ show: (key: string, element: Element) => { draw(row(key), element); }, changes }),
        place({ rank: windowed, layout: fromEnd ? fromTop(layout, source.count) : layout }),
        measure({ rank: windowed, measure: layout.measure }),
        posInSet({ position: windowed, count: setSize }),
        mark({ test: { has: (k: string) => selected.has(k), watch: (listener) => selected.watch((keys) => { listener(keys); }) }, attribute: "data-state", on: "selected" }),
        mark({ test: grouped, attribute: "data-grouped", on: "" }),
        reveal(selected),
      ],
    });
    const busy = () => {
      list.setAttribute("aria-busy", String(windowed.keys().length === 0 && source.count.get() > 0));
    };
    const stops = [windowed.watch(ask), windowed.watch(busy), source.count.watch(busy)];
    const moves = move({ from: selected.get, step: source.step, to: (k) => { selected.set(k); } });
    live.current = {
      redraw: () => {
        for (const fn of redraws.set) fn();
      },
      refresh: () => {
        stale = true;
        for (const fn of listChanged.set) fn();
        ask();
      },
      by: (n) => void moves.by(n),
      selected: () => {
        const k = selected.get();
        return k === undefined ? undefined : things.get(k);
      },
    };
    ask();
    busy();
    if (fromEnd) scroller.scrollTop = scroller.scrollHeight;
    return () => {
      live.current = null;
      for (const stop of stops) stop();
      rendered.stop();
      stopSizer();
      shown.stop();
      list.replaceChildren();
    };
  }, [container, fromEnd, group, s.device, s.as]);

  useEffect(() => {
    live.current?.refresh();
  }, [version]);
  useEffect(() => {
    live.current?.redraw();
  });

  const keyed = () => latest.current.keys;
  useCommand("feed.next", () => { live.current?.by(1); }, keyed);
  useCommand("feed.previous", () => { live.current?.by(-1); }, keyed);
  useCommand("feed.like", () => {
    const t = live.current?.selected();
    if (t) latest.current.like?.(t);
  }, () => latest.current.keys && latest.current.like !== null && live.current?.selected() !== undefined);
  useCommand("feed.reply", () => {
    const t = live.current?.selected();
    if (t) go(latest.current.linkTo(t.id));
  }, () => latest.current.keys && live.current?.selected() !== undefined);

  return (
    <div class="items-scroll" data-from={fromEnd ? "end" : "start"} ref={scrollerRef}>
      <ol class="items" role="feed" aria-label={props.label} ref={listRef} />
    </div>
  );
}
