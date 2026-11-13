/**
 * A container's items as a windowed list: only those in view and a screen either side are fetched
 * and drawn, whatever the container's size. Built from interact list's modules: `cursorPages` over
 * the server's `page` projection, `measuredRows`, `viewport`, `visibleRanks`, `windowing`, `sizer`.
 * Rank 0 is the newest item; with `fromEnd` it's drawn at the bottom and the view starts there, as a
 * chat does.
 */
import { cursorPages, measuredRows, sizer, viewport, visibleRanks, windowing } from "@pterror/interact-list";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { paths, useVersion, type Thing } from "../api.ts";
import type { Ctx } from "./ctx.ts";

const PAGE = 50;
/** A row's height in px until it's measured. */
const ESTIMATE = 72;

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

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${String(res.status)}`);
  return (await res.json()) as T;
}

export function Windowed(props: { ctx: Ctx; container: string; fromEnd: boolean; label: string }) {
  const { ctx, container, fromEnd } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const version = useVersion();
  const changed = useRef(new Set<() => void>());
  const [drawn, setDrawn] = useState<{ keys: readonly string[]; rank: (k: string) => number | undefined; place: (rank: number) => number }>({ keys: [], rank: () => undefined, place: () => 0 });
  const [count, setCount] = useState(0);
  const things = useRef(new Map<string, Thing>());
  const [, setLoaded] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    for (const fn of changed.current) fn();
  }, [version]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const listElement = listRef.current;
    if (!scroller || !listElement) return;
    const listen = (fn: () => void) => {
      changed.current.add(fn);
      return () => changed.current.delete(fn);
    };
    const source = cursorPages<string, string>({
      async read(from, pages) {
        const out: { cursor: string | undefined; keys: readonly string[]; next: string | undefined }[] = [];
        let cursor = from;
        for (let i = 0; i < pages; i++) {
          const args: Record<string, string | number> = { scope: container, n: PAGE };
          if (cursor !== undefined) args.after = cursor;
          const p = await getJson<{ ids: string[]; next?: string | null }>(paths.project(ctx.s, "page", args, 0));
          const next = p.next ?? undefined;
          out.push({ cursor, keys: p.ids, next });
          if (next === undefined) break;
          cursor = next;
        }
        return out;
      },
      watch: listen,
    });
    const layout = measuredRows<string>(ESTIMATE);
    const shown = fromEnd ? fromBottom(scroller) : viewport(scroller);
    const windowed = windowing({ keep: { get: () => [], watch: () => () => undefined }, keysAt: source, locate: source.locate, ranks: visibleRanks({ count: source.count, layout, visible: shown }) });
    const stopSizer = sizer({ count: source.count, element: listElement, layout });
    const publish = () => {
      setDrawn({ keys: windowed.keys(), rank: windowed.rank, place: (rank) => layout.place(rank).y });
      setCount(source.count.get());
    };
    const stops = [windowed.watch(publish), layout.watch(publish), source.count.watch(publish)];
    // Heights are handed on in the next frame: changing the layout inside the observer's callback would make it observe again in the same frame.
    let frame: number | undefined;
    const sizes = new ResizeObserver((entries) => {
      const seen = entries.map((e) => e.target).filter((el): el is HTMLElement => el instanceof HTMLElement);
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = undefined;
        for (const el of seen) {
          const key = el.dataset.key;
          const rank = key === undefined ? undefined : windowed.rank(key);
          if (key !== undefined && rank !== undefined && el.isConnected) layout.measure(key, rank, el.offsetHeight);
        }
      });
    });
    observer.current = sizes;
    for (const el of scroller.querySelectorAll("li[data-key]")) sizes.observe(el);
    if (fromEnd) scroller.scrollTop = scroller.scrollHeight;
    return () => {
      for (const stop of stops) stop();
      stopSizer();
      shown.stop();
      sizes.disconnect();
      observer.current = null;
    };
  }, [container, fromEnd, ctx.s.device, ctx.s.as]);

  useEffect(() => {
    const missing = drawn.keys.filter((k) => !things.current.has(k));
    const want = missing.length > 0 ? missing : drawn.keys;
    if (want.length === 0) return;
    let live = true;
    const q = new URLSearchParams({ device: ctx.s.device, as: ctx.s.as, depth: "2", ids: want.join(",") });
    void getJson<Thing[]>(`/api/things?${q.toString()}`).then((got) => {
      if (!live) return;
      for (const t of got) things.current.set(t.id, t);
      setLoaded((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [drawn, version]);

  return (
    <div class="items-scroll" data-from={fromEnd ? "end" : "start"} ref={scrollerRef}>
      <ol class="items" role="feed" aria-label={props.label} aria-busy={drawn.keys.length === 0 && count > 0} ref={listRef}>
        {drawn.keys.map((key) => {
          const rank = drawn.rank(key) ?? 0;
          const t = things.current.get(key);
          const at = drawn.place(rank);
          return (
            <li
              key={key}
              data-key={key}
              ref={(el) => {
                if (el) observer.current?.observe(el);
              }}
              style={fromEnd ? { position: "absolute", insetInline: 0, bottom: `${String(at)}px` } : { position: "absolute", insetInline: 0, top: `${String(at)}px` }}
              aria-setsize={-1}
              aria-posinset={rank + 1}
            >
              {t?.held ? <ctx.Item item={t} depth={0} /> : <div class="loading">…</div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
