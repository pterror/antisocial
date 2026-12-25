/**
 * What's shown as a grid of pictures, as a photo profile shows its posts: each tile the item's first
 * picture (a video's frame for a video), cropped to the options' shape, marked where the item holds
 * several pictures or is a video, with how many liked and commented on it over the tile on hover,
 * opening the item over the page. More are asked for as the grid's end comes near. A tab the options
 * name tiles only the items whose first picture is of its types, or those the person is tagged in.
 */
import { createEffect, createMemo, createSignal, For, Show, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { ClosedHere } from "../../public/common.tsx";
import { whenPlaced } from "../../public/placed.ts";
import { opt, options } from "../../public/space/options.ts";
import { count, words } from "../item.ts";

/** A tab's tiles: whether they're what the person is tagged in, the media types an item's first picture must start with, and the tiles' shape and columns where they differ. */
export interface GalleryTab {
  tagged: boolean;
  types: string[];
  shape: string | null;
  columns: number | null;
}

const isObj = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

const tabsOf = (v: Json | undefined): Record<string, GalleryTab> =>
  isObj(v)
    ? Object.fromEntries(Object.entries(v).flatMap(([k, t]) => (isObj(t) ? [[k, {
        tagged: t.tagged === true,
        types: Array.isArray(t.types) ? t.types.filter((x): x is string => typeof x === "string") : [],
        shape: typeof t.shape === "string" ? t.shape : null,
        columns: typeof t.columns === "number" && Number.isInteger(t.columns) && t.columns > 0 ? t.columns : null,
      }]] : [])))
    : {};

export const galleryOptions = options({
  columns: opt.int(3),
  /** A tile's width over its height, as `w/h` ("1/1", "3/4"). */
  shape: opt.text("3/4"),
  empty: opt.text("No posts yet."),
  /** Said in place of the grid where the viewer may not read the place shown, and under it. */
  closed: opt.text("This account is private"),
  closedNote: opt.text(""),
  /** By the key of the tab shown (a profile's), what that tab tiles: `{ "reels": { "types": ["video/"], "shape": "9/16" }, "tagged": { "tagged": true } }`. A tab not named here tiles everything. */
  tabs: opt.json<Record<string, GalleryTab>>({}, tabsOf),
  /** What each tab says when it has nothing, by key. */
  emptyTabs: opt.json<Record<string, string>>({}, (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {})),
});

export type GalleryOptions = ReturnType<typeof galleryOptions.decode>;

/** What an item holds to be tiled: where a still of its first picture is served, that picture's type, and how many pictures and videos it holds. */
export interface Tiled {
  src: string | null;
  type: string | null;
  count: number;
}

/** Rows newest first, and more of them. */
export interface Tiles {
  rows: () => readonly Row[];
  ready: () => boolean;
  whole: () => boolean;
  /** Told apart whenever more was looked through, also where none of it is tiled. */
  through: () => number;
  older: (count: number) => void;
}

export interface GalleryNeeds {
  /** Whether the viewer may not see what's on the page shown. */
  closed: () => boolean;
  all: Tiles;
  /** What the person is tagged in, asked for once that's drawn. */
  tagged: () => Tiles;
  tiled: (item: Row) => Tiled;
  /** The tab shown over the grid, by key, if any. */
  tab: () => string | null;
  /** Opens one, among those drawn with it. */
  open: (item: Key, among: () => readonly Key[]) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function gallery(o: GalleryOptions, n: GalleryNeeds) {
  return {
    draw: () => (
      <Show when={!n.closed()} fallback={<ClosedHere text={o.closed} note={o.closedNote} />}>
        <Show when={n.tab() ?? "all"} keyed>{(k) => <Grid o={o} n={n} tab={Object.hasOwn(o.tabs, k) ? o.tabs[k] : undefined} name={n.tab()} />}</Show>
      </Show>
    ),
  };
}

/** Those of `items` a tab tiles. */
export function inTab(items: readonly Row[], tab: GalleryTab | undefined, tiled: (item: Row) => Tiled): Row[] {
  if (tab === undefined || tab.types.length === 0) return [...items];
  return items.filter((t) => {
    const { type } = tiled(t);
    return type !== null && tab.types.some((p) => type.startsWith(p));
  });
}

/** How far under the window's end, in px, the grid's may come before more is asked for. */
const NEAR = 800;
/** How many more are asked for at a time. */
const MORE = 48;

function Grid(props: { o: GalleryOptions; n: GalleryNeeds; tab: GalleryTab | undefined; name: string | null }) {
  const { o, n } = props;
  const { tab, name } = props;
  const from = tab?.tagged === true ? n.tagged() : n.all;
  const list = createMemo(() => inTab(from.rows(), tab, n.tiled));
  const ids = createMemo(() => list().map((r) => r.thing), [], { equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) });
  const byId = createMemo(() => new Map(list().map((r) => [r.thing, r])));
  const [near, setNear] = createSignal(false);
  const watch = (end: Element) => {
    if (typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver((entries) => { setNear(entries.at(-1)?.isIntersecting === true); }, { rootMargin: `${String(NEAR)}px` });
    whenPlaced(end, () => {
      seen.observe(end);
      return () => { seen.disconnect(); };
    });
  };
  createEffect(() => {
    from.through();
    if (near() && from.ready() && !from.whole()) from.older(MORE);
  });
  return (
    <>
      <Show when={ids().length > 0} fallback={<Show when={from.ready() && from.whole()}><p class="empty gallery-empty">{(name === null ? undefined : o.emptyTabs[name]) ?? o.empty}</p></Show>}>
        <ul class="gallery" data-tab={name ?? undefined} style={{ "--gallery-columns": String(tab?.columns ?? o.columns), "--tile-shape": tab?.shape ?? o.shape }}>
          <For each={ids()}>{(id) => <Show when={byId().get(id)}>{(row) => <Tile n={n} row={row()} open={() => { n.open(id, ids); }} />}</Show>}</For>
        </ul>
      </Show>
      <div class="gallery-end" ref={watch} />
    </>
  );
}

function Tile(props: { n: GalleryNeeds; row: Row; open: () => void }) {
  const { n } = props;
  const tiled = createMemo(() => n.tiled(props.row), undefined, { equals: (a, b) => a.src === b.src && a.type === b.type && a.count === b.count });
  const mark = () => (tiled().type?.startsWith("video/") === true ? "video" : tiled().count > 1 ? "album" : null);
  const says = () => words(props.row.item);
  return (
    <li class="gallery-tile" data-id={props.row.thing}>
      <button type="button" class="gallery-open" data-morph={`item:${props.row.thing}`} aria-label={says() === "" ? "Open post" : says()} onClick={() => { props.open(); }}>
        <Show when={tiled().src} fallback={<span class="gallery-words">{says()}</span>}>
          {(src) => <img class="gallery-image" src={src()} alt="" loading="lazy" />}
        </Show>
        <Show when={mark()}>
          {(m) => (
            <span class="gallery-mark" data-mark={m()}>
              {m() === "video" ? n.icon("reel", "Clip") : n.icon("album", "Carousel")}
            </span>
          )}
        </Show>
        <span class="gallery-counts">
          <span class="gallery-count" data-count="likes">
            {n.icon("liked")} {count(props.row.item, "liked")}
          </span>
          <span class="gallery-count" data-count="comments">
            {n.icon("comment")} {count(props.row.item, "refers reply")}
          </span>
        </span>
      </button>
    </li>
  );
}
