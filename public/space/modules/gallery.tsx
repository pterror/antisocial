/**
 * What's shown as a grid of pictures, as a photo profile shows its posts: each tile the item's first
 * picture (a video's frame for a video), cropped to the options' shape, marked where the item holds
 * several pictures or is a video, with how many liked and commented on it over the tile on hover,
 * opening the item over the page. Items with no picture show their words. Under a tab the options
 * name, only the items whose first picture is of the tab's types are tiled, at the tab's shape.
 */
import { For, Show, type JSX } from "solid-js";
import { marked, textOf, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { ClosedHere } from "../../common.tsx";

/** A tab's tiles: the media types an item's first picture must start with, and the tiles' shape and columns where they differ. */
export interface GalleryTab {
  types: string[];
  shape: string | null;
  columns: number | null;
}

const tabsOf = (v: unknown): Record<string, GalleryTab> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, GalleryTab> = {};
  for (const [k, t] of Object.entries(v as Record<string, unknown>)) {
    if (typeof t !== "object" || t === null || Array.isArray(t)) continue;
    const r = t as Record<string, unknown>;
    out[k] = {
      types: Array.isArray(r.types) ? r.types.filter((x): x is string => typeof x === "string") : [],
      shape: typeof r.shape === "string" ? r.shape : null,
      columns: typeof r.columns === "number" && Number.isInteger(r.columns) && r.columns > 0 ? r.columns : null,
    };
  }
  return out;
};

export const galleryOptions = options({
  columns: opt.int(3),
  /** A tile's width over its height, as `w/h` ("1/1", "3/4"). */
  shape: opt.text("3/4"),
  /** The prop whose marks are counted on a tile (likes). */
  prop: opt.text("like"),
  empty: opt.text("No posts yet."),
  /** Said in place of the grid where the viewer may not read the place shown, and under it. */
  closed: opt.text("This account is private"),
  closedNote: opt.text(""),
  /** By the key of the tab shown (a profile's), what that tab tiles: `{ "reels": { "types": ["video/"], "shape": "9/16" } }`. A tab not named here tiles everything. */
  tabs: opt.json({}, tabsOf),
  /** What each tab tiles when it has nothing, by key. */
  emptyTabs: opt.json({}, (v) => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {})),
});

export type GalleryOptions = ReturnType<typeof galleryOptions.decode>;
export const decodeGallery = (o: Obj): GalleryOptions => galleryOptions.decode(o);

/** What an item holds to be tiled: where its first picture is served, that picture's type, and how many pictures and videos it holds. */
export interface Tiled {
  src: string | null;
  type: string | null;
  count: number;
}

export interface GalleryNeeds {
  changes: (listener: () => void) => () => void;
  items: (scope: string, depth: number) => Promise<Thing[]>;
  shown: () => Thing | null;
  tiled: (item: Thing) => Tiled;
  /** The tab shown over the grid, by key, if any. */
  tab: () => string | null;
  open: (item: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function gallery(o: GalleryOptions, n: GalleryNeeds) {
  return { draw: () => <Gallery o={o} n={n} /> };
}

/** The shown place's items, newest first, the gallery's order. */
export function galleryItems(items: readonly Thing[]): Thing[] {
  return items.filter((t) => t.held && t.kind === "message").reverse();
}

/** Those of `items` a tab tiles. */
export function inTab(items: readonly Thing[], tab: GalleryTab | undefined, tiled: (item: Thing) => Tiled): Thing[] {
  if (tab === undefined) return [...items];
  return items.filter((t) => {
    const type = tiled(t).type;
    return type !== null && tab.types.some((p) => type.startsWith(p));
  });
}

function Gallery(props: { o: GalleryOptions; n: GalleryNeeds }) {
  const { o, n } = props;
  const read = createRead(n.changes, n.items, () => {
    const s = n.shown();
    return s === null ? null : [s.id, 1];
  });
  const tab = () => {
    const k = n.tab();
    return k === null ? undefined : o.tabs[k];
  };
  const list = () => inTab(galleryItems(readyValue(read()) ?? []), tab(), n.tiled);
  const empty = () => {
    const k = n.tab();
    return (k === null ? undefined : o.emptyTabs[k]) ?? o.empty;
  };
  return (
    <Show when={n.shown()?.held !== false} fallback={<ClosedHere text={o.closed} note={o.closedNote} />}>
    <Show when={list().length > 0} fallback={<Show when={read().state !== "loading"}><p class="empty gallery-empty">{empty()}</p></Show>}>
      <ul class="gallery" data-tab={n.tab() ?? undefined} style={{ "--gallery-columns": String(tab()?.columns ?? o.columns), "--tile-shape": tab()?.shape ?? o.shape }}>
        <For each={list()}>
          {(t) => {
            const tiled = () => n.tiled(t);
            const mark = () => (tiled().type?.startsWith("video/") === true ? "video" : tiled().count > 1 ? "album" : null);
            return (
              <li class="gallery-tile" data-id={t.id}>
                <button type="button" class="gallery-open" data-morph={`item:${t.id}`} aria-label={textOf(t) === "" ? "Open post" : textOf(t)} onClick={() => { n.open(t.id); }}>
                  <Show when={tiled().src} fallback={<span class="gallery-words">{textOf(t)}</span>}>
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
                      {n.icon("liked")} {marked(t, o.prop).count}
                    </span>
                    <span class="gallery-count" data-count="comments">
                      {n.icon("comment")} {(t.contains ?? []).filter((c) => c.kind === "message").length}
                    </span>
                  </span>
                </button>
              </li>
            );
          }}
        </For>
      </ul>
    </Show>
    </Show>
  );
}
