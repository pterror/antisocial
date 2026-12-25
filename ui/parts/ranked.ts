/**
 * What's shown, in an order the server keeps: only as much of it is asked for as is looked at, where
 * putting it in order here would take all of it. What's new is among it before the server has scored it.
 */
import { createComputed, createEffect, createMemo, createSignal } from "solid-js";
import { placeLine, rankedLine, type Key, type Row } from "../../client/index.ts";
import { shared, type App } from "../compose.tsx";
import { createTimeline, type PlaceList } from "../live.ts";
import { FIRST } from "./feeds.ts";
import { SCORES } from "./order.ts";

export type Ranking = keyof typeof SCORES;
export type Way = Ranking | "newest";

declare module "../compose.tsx" {
  interface Loans {
    /** The way what's shown is ordered, where the viewer chooses. */
    way: () => Way;
  }
}

/** How many of the newest are looked for among what isn't scored yet. */
const FRESH = 10;

/** What's in a place for others to find it there. A ranking has those too, and doesn't say which of its things came quietly. */
const KEPT = ["label", "role", "channel", "list", "media", "community", "event"] as const;
const said = (r: Row): boolean => {
  const is = r.item?.is;
  return r.quiet !== true && is !== undefined && (is.said !== undefined || is.named !== undefined || (r.item?.parts?.length ?? 0) > 0) && !KEPT.some((k) => is[k] !== undefined);
};

/** What's shown, the way `by` says. The way before stays until there's something to show of the next. */
function createRanked(app: App, by: () => Way): PlaceList {
  const { client } = app;
  const [shown, setShown] = createSignal<Way | null>(null);
  const asked = (way: Way) => by() === way || shown() === way;
  const line = (ranking: Ranking) => createTimeline(client, () => { const p = app.shown?.thing; return p === undefined || !asked(ranking) ? null : rankedLine(p, ranking); }, FIRST);
  const lines = { hot: line("hot"), top: line("top") };
  /** A place whose owner hasn't had it ranked has all of it asked for, and put in order here. */
  const unranked = (way: Way): boolean => way !== "newest" && lines[way].current() && lines[way].ids().length === 0;
  const newest = createTimeline(client, () => { const p = app.shown?.thing; return p === undefined || !(asked("newest") || unranked(by()) || unranked(shown() ?? "newest")) ? null : placeLine(p); }, FIRST);
  const fresh = createTimeline(client, () => { const p = app.shown?.thing; return p === undefined ? null : placeLine(p); }, FRESH);
  const from = (way: Way): PlaceList => (way === "newest" || unranked(way) ? newest : lines[way]);
  createComputed(() => { const way = by(); if (from(way).ready() || from(way).refused() !== null) setShown(way); });
  const now = (): PlaceList => from(shown() ?? by());
  createEffect(() => { if (unranked(by()) && newest.ready() && !newest.whole()) newest.older(200); });

  const held = (id: Key): Row | undefined => lines.hot.row(id) ?? lines.top.row(id) ?? newest.row(id) ?? fresh.row(id);
  /** One object for each, whichever list has it, so it stays drawn as it goes from one to another. */
  const drawn = new Map<Key, Row>();
  const row = (id: Key): Row | undefined => {
    if (held(id) === undefined) return undefined;
    let r = drawn.get(id);
    if (r === undefined) {
      drawn.set(id, (r = {
        thing: id,
        get pos() { return held(id)?.pos ?? 0; },
        get item() { return held(id)?.item; },
        get waiting() { return held(id)?.waiting; },
        get actor() { return held(id)?.actor ?? null; },
      } as Row));
    }
    return r;
  };

  const ids = createMemo((): readonly Key[] => {
    const way = shown();
    if (way === null) return [];
    const list = now();
    const all = list.rows().filter(said);
    if (way === "newest") return all.map((r) => r.thing);
    const score = SCORES[way];
    const has = new Set(all.map((r) => r.thing));
    // What's scored lower than the last that's here has its place further on, which is still to be asked for.
    const least = list.whole() ? -Infinity : (list.rows().at(-1)?.score ?? -Infinity);
    for (const r of fresh.rows()) if (!has.has(r.thing) && said(r) && score(r) >= least) all.push(r);
    return all.map((r) => ({ id: r.thing, score: score(r), at: Date.parse(r.item?.made_at ?? "") })).sort((a, b) => b.score - a.score || b.at - a.at).map((x) => x.id);
  }, [], { equals: (a, b) => a.length === b.length && a.every((x, i) => x === b[i]) });
  createComputed(() => { const has = new Set(ids()); for (const id of drawn.keys()) if (!has.has(id)) drawn.delete(id); });
  return {
    ids,
    row,
    rows: createMemo(() => ids().flatMap((id) => row(id) ?? [])),
    ready: () => now().ready(),
    current: () => now().current(),
    refused: () => now().refused(),
    whole: () => now().whole(),
    older: (n) => { now().older(n); },
  };
}

/** What's shown, the way the viewer chose. */
export const rankedHere = shared((app, of): PlaceList => createRanked(app, () => of.lent("way", app)[0]?.() ?? "newest"));
