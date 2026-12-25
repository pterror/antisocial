/**
 * What the viewer hasn't read in the places they're in, and moving where they've read to. The server
 * counts; the client counts on from there as things arrive.
 */
import { createComputed, createEffect, createMemo, createSignal, on, untrack, type Accessor } from "solid-js";
import type { Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { shared } from "../compose.tsx";
import { createView } from "../live.ts";
import { channelsOfAll, isTalk, myPlaces } from "./places.ts";

/** As `unread` has it. Positions are microseconds since 1970. */
export interface Unread {
  place: Key;
  n: number;
  mentions: number;
  first: number | null;
  last: number | null;
}

/** Past this many the server stops counting. */
export const MANY = 100;

export interface Reading {
  /** What's unread in a place; undefined while nobody has said, or for one that isn't followed. */
  of: (place: Key) => Unread | undefined;
  /** What was unread in what's shown when it was opened, while reading moves on underneath. */
  opened: Accessor<Unread | null>;
  /** The viewer has seen everything up to `pos` there. */
  reached: (place: Key, pos: number) => void;
  markRead: (places: readonly Key[]) => Promise<Answered>;
}

/** What's unread in a community's channels together. */
export const sumOf = (r: Reading, places: readonly Key[]): { n: number; mentions: number } => {
  let n = 0;
  let mentions = 0;
  for (const p of places) {
    const u = r.of(p);
    n += u?.n ?? 0;
    mentions += u?.mentions ?? 0;
  }
  return { n, mentions };
};

export const reading = shared((app, of): Reading => {
  const mine = myPlaces(app, of);
  const channels = channelsOfAll(app, of);
  const places = createMemo(() => [...new Set([...[...channels().values()].flatMap((c) => c.map((x) => x.thing)), ...mine.rows().filter(isTalk).map((p) => p.place), ...(app.shown === null ? [] : [app.shown.thing])])].sort(), [], { equals: (a, b) => a.join() === b.join() });
  const view = createView<Unread>(app.client, () => (places().length === 0 ? null : { view: "unread", args: { places: places(), stop: MANY } }), { hold: true });
  const at = () => app.shown?.thing ?? null;
  const [opened, setOpened] = createSignal<Unread | null>(null);
  /** How far was seen before what was unread is known. */
  let seen: { place: Key; pos: number } | null = null;
  const move = (place: Key, pos: number) => {
    const u = view.row(place);
    if (u !== undefined && u.n > 0) void app.client.act("read_to", { place, pos });
  };
  createComputed(on(at, () => { setOpened(null); seen = null; }));
  createEffect(() => {
    const place = at();
    if (place === null || opened()?.place === place) return;
    const u = view.row(place);
    // One from before may say that nothing's new when something is, so the server's is waited for if it's there to give it.
    if (u === undefined || (!view.current() && app.client.status === "live")) return;
    untrack(() => {
      setOpened({ ...u });
      if (seen?.place === place) move(place, seen.pos);
    });
  });
  return {
    of: (place) => view.row(place),
    opened,
    reached: (place, pos) => {
      if (place === at() && opened() === null) seen = { place, pos };
      else move(place, pos);
    },
    markRead: async (which) => {
      const all = which.flatMap((p) => {
        const u = view.row(p);
        return u === undefined || u.n === 0 || u.last === null ? [] : [app.act("read_to", { place: p, pos: u.last })];
      });
      return (await Promise.all(all)).find((o) => !o.ok) ?? { ok: true };
    },
  };
});
