/**
 * What's shown as a grid of pictures, as a photo profile shows its posts: each tile the item's first
 * picture, cropped to the options' shape, with how many liked and commented on it over the tile on
 * hover, opening the item over the page. Items with no picture show their words.
 */
import { For, Show, type JSX } from "solid-js";
import { marked, textOf, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { ClosedHere } from "../../common.tsx";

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
});

export type GalleryOptions = ReturnType<typeof galleryOptions.decode>;
export const decodeGallery = (o: Obj): GalleryOptions => galleryOptions.decode(o);

export interface GalleryNeeds {
  changes: (listener: () => void) => () => void;
  items: (scope: string, depth: number) => Promise<Thing[]>;
  shown: () => Thing | null;
  /** Where an item's picture is served from, if it has one. */
  picture: (item: Thing) => string | null;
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

function Gallery(props: { o: GalleryOptions; n: GalleryNeeds }) {
  const { o, n } = props;
  const read = createRead(n.changes, n.items, () => {
    const s = n.shown();
    return s === null ? null : [s.id, 1];
  });
  const list = () => galleryItems(readyValue(read()) ?? []);
  return (
    <Show when={n.shown()?.held !== false} fallback={<ClosedHere text={o.closed} note={o.closedNote} />}>
    <Show when={list().length > 0} fallback={<Show when={read().state !== "loading"}><p class="empty gallery-empty">{o.empty}</p></Show>}>
      <ul class="gallery" style={{ "--gallery-columns": String(o.columns), "--tile-shape": o.shape }}>
        <For each={list()}>
          {(t) => (
            <li class="gallery-tile" data-id={t.id}>
              <button type="button" class="gallery-open" data-morph={`item:${t.id}`} aria-label={textOf(t) === "" ? "Open post" : textOf(t)} onClick={() => { n.open(t.id); }}>
                <Show when={n.picture(t)} fallback={<span class="gallery-words">{textOf(t)}</span>}>
                  {(src) => <img class="gallery-image" src={src()} alt="" loading="lazy" />}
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
          )}
        </For>
      </ul>
    </Show>
    </Show>
  );
}
