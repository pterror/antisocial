/** The lists the viewer keeps: of people, and of what they saved. A list is a thing of theirs that others are put on. */
import type { Accessor } from "solid-js";
import { createMemo } from "solid-js";
import { NOBODY, type Client, type Key } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { createView, type Live } from "../live.ts";

export interface List {
  list: Key;
  name: string;
  about: string | null;
  style: string | null;
  since: string;
  /** Whether anyone may see it. */
  open: boolean;
  things: number;
  /** Whether it has the thing asked about. */
  has: boolean;
}

/** What tells the lists here from others the viewer keeps. */
export const PEOPLE = "people";
export const BOOKMARKS = "bookmarks";

/** The viewer's lists, and whether each has `thing` on it. */
export const createLists = (client: Client, thing: () => Key | null = () => null): Live<List> =>
  createView<List>(client, () => { const t = thing(); return client.person === NOBODY ? null : { view: "lists", args: { person: client.person, ...(t === null ? {} : { thing: t }) } }; }, { hold: true });

/** Where the viewer's bookmarks are, the first made first: two devices may each have made one before knowing of the other's. */
export const bookmarks = shared((app): { lists: Accessor<readonly Key[]>; ready: Accessor<boolean> } => {
  const all = createLists(app.client);
  return { ready: all.ready, lists: createMemo(() => all.rows().filter((l) => l.style === BOOKMARKS).sort((a, b) => a.since.localeCompare(b.since)).map((l) => l.list), [], { equals: (a, b) => a.join() === b.join() }) };
});
