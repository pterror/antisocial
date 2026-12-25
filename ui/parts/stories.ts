/**
 * Stories and highlights. A story is said in a list of its author's that nobody else sees, which keeps
 * it, and put quietly on their page for a day, which is what others see. A highlight is another list,
 * on their page for its readers to find; a story put in it is seen by those readers for as long as it's there.
 */
import { createMemo, type Accessor } from "solid-js";
import { newKey, NOBODY, type Key, type Row } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { shared, type App } from "../compose.tsx";
import { mine } from "../item.ts";
import { createView, type Live } from "../live.ts";
import { createLists, type List } from "./lists.ts";
import { stillOf, visualsOf } from "./photos.ts";
import { sendPicture } from "./pictures.ts";

const ARCHIVE = "stories";
const HIGHLIGHT = "highlight";
const LASTS_MS = 24 * 60 * 60_000;
/** The most the server gives at a time. */
const MOST = 200;

export const pictureOfStory = (row: Row): string | null => stillOf(visualsOf(row)[0]);
export const isSeen = (row: Row): boolean => mine(row.item, "viewed").length > 0;

/** The person's stories that are up now, oldest first, and none that ended while this is open. */
export function createStories(app: App, person: Key): Live<Row> {
  // A story is up for no longer than a day, so it can't have come before this. To the day, so what's asked for later that day is what was, and is there offline.
  const from = Math.floor(Date.now() / LASTS_MS - 1) * LASTS_MS * 1000;
  const live = createView(app.client, () => (person === NOBODY ? null : { view: "from", args: { place: person, from, count: MOST } }));
  const ids = createMemo(() => live.ids().filter((id) => { const r = live.row(id); return r?.quiet === true && r.until != null && Date.parse(r.until) > Date.now() && visualsOf(r).length > 0; }));
  return { ...live, ids, rows: createMemo(() => ids().flatMap((id) => live.row(id) ?? [])) };
}

/** Everybody's the viewer follows who has some up, as the server has it. */
export const storiesFollowed = shared((app): Live<{ person: Key; unseen: number }> => createView(app.client, () => (app.me === NOBODY ? null : { view: "stories" })));

/** The list that keeps the viewer's own, the first made first, as two devices may each have made one; null where there's none yet, undefined while that isn't known. */
const archive = shared((app): Accessor<Key | null | undefined> => {
  const lists = createLists(app.client);
  return createMemo(() => (lists.ready() ? (lists.rows().filter((l) => l.style === ARCHIVE).toSorted((a, b) => a.since.localeCompare(b.since))[0]?.list ?? null) : undefined));
});

/** All the viewer's own, newest first, also those that have ended. */
export const createArchive = (app: App, of: Parameters<typeof archive>[1]): Live<Row> => {
  const kept = archive(app, of);
  return createView(app.client, () => { const place = kept(); return place == null ? null : { view: "place", args: { place, count: MOST } }; });
};

export const addStory = (app: App, of: Parameters<typeof archive>[1]) => {
  const kept = archive(app, of);
  return async (picture: Blob, text: string): Promise<Answered> => {
    const place = kept();
    if (place === undefined) return { ok: false, reason: "Your stories aren't here yet. Try again in a moment." };
    return sendPicture(app, "Your story", picture, (by, sent) => {
      const into = place ?? newKey();
      if (place === null) void app.act("create_list", { key: into, name: "Stories", style: ARCHIVE, open: false });
      const thing = newKey();
      void by.act("say", { key: thing, place: into, with: [sent], ...(text === "" ? {} : { text }) }, { whole: [sent] });
      return by.act("put", { thing, place: app.me, quiet: true, until: new Date(Date.now() + LASTS_MS).toISOString() }, { whole: [sent] });
    });
  };
};

/** Answers a story in the conversation with whoever's it is, without going there. */
export const replyToStory = (app: App) => async (person: Key, story: Row, text: string): Promise<Answered> => {
  const talk = await app.act("converse", { with: [person] });
  if (!talk.ok) return talk;
  return talk.thing == null ? { ok: false, reason: "The server didn't say where that is." } : app.act("say", { place: talk.thing, text, quotes: story.thing });
};

/** Somebody's highlights, the oldest first. */
export const createHighlights = (app: App, person: () => Key | null): Accessor<readonly List[]> => {
  const lists = createView<List>(app.client, () => { const p = person(); return p === null ? null : { view: "lists", args: { person: p } }; });
  return createMemo(() => lists.rows().filter((l) => l.style === HIGHLIGHT).toSorted((a, b) => a.since.localeCompare(b.since)));
};

export const highlighted = (app: App, list: Key): Live<Row> => {
  const live = createView(app.client, () => ({ view: "place", args: { place: list, count: MOST } }));
  return { ...live, rows: createMemo(() => live.rows().filter((r) => visualsOf(r).length > 0).toReversed()) };
};

export const makeHighlight = (app: App) => async (name: string, stories: readonly Key[]): Promise<Answered> => {
  const list = newKey();
  const made = await app.act("create_list", { key: list, name, style: HIGHLIGHT, open: false, place: app.me });
  if (!made.ok) return made;
  // One after another, for them to be there in the order they were chosen.
  for (const thing of stories) {
    const put = await app.act("put", { thing, place: list });
    if (!put.ok) return put;
  }
  return { ok: true };
};
