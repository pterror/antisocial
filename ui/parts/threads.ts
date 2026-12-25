/** Threads: side conversations about something said, or beside it. Each is a place of its own. */
import { createMemo, mapArray, type Accessor } from "solid-js";
import type { Client, Key, Row } from "../../client/index.ts";
import { shared, type App, type Of } from "../compose.tsx";
import { called, isThread, parts, when } from "../item.ts";
import { createView, type Live } from "../live.ts";
import { channelsHere } from "./places.ts";

/** As `threads` has it: the one something last happened in first. */
export interface Thread {
  thing: Key;
  name: string | null;
  last: string;
  /** Closed by hand, or quiet for longer than it was made to stay open. */
  closed: boolean;
  /** Who started it. */
  actor: Key | null;
  /** The message it's about, or the channel it's in when it's about none. */
  on: Key | null;
  people: number;
  /** Whether the viewer is one of its people. */
  mine: boolean;
}

/** How many of a channel's threads are asked for, and how many of a thread's messages are counted. */
const THREADS = 200;
export const COUNTED = 50;

/** A channel's threads, closed ones too. Those who ask for the same channel's share one view. */
export const createThreads = (client: Client, channel: () => Key | null): Live<Thread> =>
  createView<Thread>(client, () => { const c = channel(); return c === null ? null : { view: "threads", args: { place: c, count: THREADS } }; });

/** The threads of each of the space's channels, by the channel. */
const threadsOfAll = shared((app, of): Accessor<ReadonlyMap<Key, Live<Thread>>> => {
  const channels = channelsHere(app, of);
  const each = mapArray(createMemo(() => channels.rows().map((c) => c.thing), [], { equals: (a, b) => a.join() === b.join() }), (channel) => [channel, createThreads(app.client, () => channel)] as const);
  return createMemo(() => new Map(each()));
});

/** The threads of one of the space's channels. */
export const threadsUnder = (app: App, of: Of) => {
  const all = threadsOfAll(app, of);
  return (channel: Key): readonly Thread[] => all().get(channel)?.rows() ?? [];
};

/** The channel whose threads are at hand: what's shown, or where that's a thread, the channel it belongs to. Null where nothing says which. */
export const channelShown = shared((app, of): Accessor<Key | null> => createMemo(() => {
  const s = app.shown;
  if (s === null || !isThread(s.item)) return s?.thing ?? null;
  const under = s.item?.is?.channel?.under;
  if (typeof under === "string") return under;
  // One that's about no message doesn't say what it's in.
  for (const [channel, threads] of threadsOfAll(app, of)()) if (threads.rows().some((t) => t.thing === s.thing)) return channel;
  return null;
}));

/** The threads of the channel at hand. */
export const threadsHere = shared((app, of): Live<Thread> => createThreads(app.client, channelShown(app, of)));

/** What an item says of the thread it stands for. */
export interface Started {
  thing: Key;
  name: string;
  /** Who started it. */
  by: Key | null;
  /** When, in ms. For one somebody else started, when something last happened in it, which is the same while nothing was said. */
  at: number;
}

/**
 * The thread an item is drawn for: the item itself where it's one, else the first started from it.
 * An item only has its own author's things in it, so a thread somebody else started from it is
 * found among the channel's.
 */
export const threadOf = shared((app, of): ((row: Row) => Started | null) => {
  const threads = threadsHere(app, of);
  const on = createMemo(() => new Map(threads.rows().toReversed().map((t) => [t.on, t])));
  return (row) => {
    const own = isThread(row.item) ? row : parts(row.item).find((p) => isThread(p.item));
    if (own !== undefined) return { thing: own.thing, name: called(own.item), by: own.item?.author ?? null, at: when(own.item) };
    const t = on().get(row.thing);
    return t === undefined ? null : { thing: t.thing, name: t.name ?? "", by: t.actor, at: Date.parse(t.last) };
  };
});

/** What a part acts on: the thread open beside the list, or the one shown in full. */
export const threadFor = (app: App, of: "open" | "shown"): Accessor<Key | null> => (of === "open" ? app.panel.get : () => (app.shown !== null && isThread(app.shown.item) ? app.shown.thing : null));

/** What was said in a thread, as far as a summary of it goes. */
export interface Inside {
  ready: () => boolean;
  /** Its newest messages, oldest first. */
  messages: () => readonly Row[];
  /** Whether there are more before those. */
  more: () => boolean;
}

export function createInside(client: Client, thread: () => Key): Inside {
  const v = createView(client, () => ({ view: "place", args: { place: thread(), count: COUNTED } }));
  const messages = createMemo(() => v.rows().filter((r) => r.quiet !== true).toReversed());
  return { ready: v.ready, messages, more: () => v.ids().length >= COUNTED };
}

/** When something was last said in it, as whoever said it dates it, or when it was started. */
export const lastSaid = (started: number, i: Inside): number => {
  const m = i.messages();
  return m.length === 0 ? started : Math.max(...m.map((r) => when(r.item)));
};

/** When something was last said in what's listed here, in ms: a thread's newest message, or the item itself. */
export const lastActive = shared((app, of) => {
  const threads = threadsHere(app, of);
  const each = mapArray(createMemo(() => threads.rows().map((t) => t.thing).sort(), [], { equals: (a, b) => a.join() === b.join() }), (t) => [t, createInside(app.client, () => t)] as const);
  const insides = createMemo(() => new Map(each()));
  return (row: Row): number => {
    const inside = insides().get(row.thing);
    return inside === undefined ? when(row.item) : lastSaid(when(row.item), inside);
  };
});
