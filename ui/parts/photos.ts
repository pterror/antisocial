/** Pages as a photo site shows them: only the posts with a picture or a video that a page's owner put there. */
import { createMemo, type Accessor } from "solid-js";
import { mediaPath } from "../../client/files.ts";
import { NOBODY, placeLine, type Key, type Row } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { createTimeline, createView, type PlaceList } from "../live.ts";
import { filesOf, type File } from "../modules/attachments.tsx";
import { isPerson } from "./chain.ts";
import { FIRST } from "./feeds.ts";

/** The most the server gives at a time. */
const MOST = 200;

export const visualsOf = (row: Row): File[] => filesOf(row).filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));

/** Where something still that stands for a file is served, or null where there's nothing yet. */
export const stillOf = (f: File | undefined): string | null => {
  if (f?.ready !== true) return null;
  if (f.type.startsWith("image/")) return mediaPath(f.id);
  return f.poster === null ? null : mediaPath(f.poster);
};

/** What's put there quietly is a story, or is there for others to find; what doesn't share is somebody else's, passed on. */
const isPhoto = (r: Row): boolean => {
  const by = r.item?.author ?? null;
  return r.quiet !== true && r.shares !== false && by !== null && r.actor === by && visualsOf(r).length > 0;
};

export interface Photos extends PlaceList {
  /** How many of whatever there is were looked through for these, so whoever wants more knows when more came. */
  through: Accessor<number>;
}

/**
 * The photos among a list. The server can't leave the others out of these views, so they're left out
 * here, and the fewer of what came are photos, the more is asked for at a time.
 */
export function photosIn(list: PlaceList): Photos {
  const ids = createMemo(() => list.ids().filter((id) => { const r = list.row(id); return r !== undefined && isPhoto(r); }));
  const through = () => list.ids().length;
  return {
    ...list, ids, through,
    rows: createMemo(() => ids().flatMap((id) => list.row(id) ?? [])),
    older: (n) => { list.older(Math.min(MOST, Math.ceil((n * through()) / Math.max(1, ids().length)))); },
  };
}

/** Those of the person whose page is shown. */
export const photosShown = shared((app): Photos => photosIn(createTimeline(app.client, () => (app.shown !== null && isPerson(app.shown.item) ? placeLine(app.shown.thing) : null), FIRST)));

/** Those of whom the viewer follows, and their own. */
export const photosFollowed = shared((app): Photos => photosIn(createTimeline(app.client, () => (app.me === NOBODY ? null : { view: "feed", args: {} }), FIRST)));

/** What's found everywhere says all the places it's in. */
const onOwnPage = (r: Row): boolean => {
  const places: unknown = (r as unknown as { places?: unknown }).places;
  return r.item?.author != null && Array.isArray(places) && places.includes(r.item.author);
};

/** What others posted on their own pages with a person mentioned in it, as far back as the server gives at once. */
export function createTagged(app: Parameters<typeof photosShown>[0], of: () => Key | null): { rows: Accessor<readonly Row[]>; ready: () => boolean } {
  // Asking for both would find only what has both.
  const having = (what: string) => createView(app.client, () => { const mentions = of(); return mentions === null ? null : { view: "search", args: { mentions, has: [what], count: MOST } }; });
  const found = [having("image"), having("video")];
  return {
    rows: createMemo(() => {
      const by = new Map(found.flatMap((v) => v.rows()).filter((r) => onOwnPage(r) && visualsOf(r).length > 0).map((r) => [r.thing, r]));
      return [...by.values()].sort((a, b) => b.pos - a.pos);
    }),
    ready: () => found.every((v) => v.ready() || v.refused() !== null),
  };
}
