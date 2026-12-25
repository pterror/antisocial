/** What's said under the item opened on its own: in answer to it, and to those answers. */
import { createEffect, createMemo, createSignal } from "solid-js";
import { placeLine, type Key, type Row } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { shared } from "../compose.tsx";
import { refers } from "../item.ts";
import { createThing, createTimeline, type PlaceList } from "../live.ts";
import { chainOf } from "./chain.ts";

/** How many are asked for at first. */
const FIRST = 200;

export interface Under {
  opened: () => boolean;
  all: PlaceList;
  /** Those that answer something, newest first. */
  to: (item: Key) => readonly Row[];
  reply: (to: Key, args: { text: string }) => Promise<Answered>;
}

/** Everything said under a post is in the post, so an answer opened on its own is looked up there. */
export const underOpened = shared((app): Under => {
  const opened = createThing(app.client, () => app.focus);
  const [found, setFound] = createSignal<{ of: Key; root: Key } | null>(null);
  const root = createMemo((): Key | null => {
    const at = app.focus;
    const row = opened.thing();
    if (at === null || row?.item === undefined) return null;
    if (refers(row.item, "reply").length === 0) return at;
    const f = found();
    return f?.of === at ? f.root : null;
  });
  createEffect(() => {
    const at = app.focus;
    if (at === null || root() !== null || refers(opened.thing()?.item, "reply").length === 0) return;
    void chainOf(app.client, at).then((chain) => { setFound({ of: at, root: chain[1]?.thing ?? at }); });
  });
  const all = createTimeline(app.client, () => { const r = root(); return r === null ? null : placeLine(r); }, FIRST);
  const answers = createMemo(() => {
    const by = new Map<Key, Row[]>();
    for (const r of all.rows()) {
      if (r.quiet === true) continue;
      const to = refers(r.item, "reply")[0] ?? root();
      if (to === null) continue;
      const others = by.get(to);
      if (others === undefined) by.set(to, [r]);
      else others.push(r);
    }
    return by;
  });
  return {
    opened: () => app.focus !== null,
    all,
    to: (item) => answers().get(item) ?? [],
    reply: async (to, args) => { const place = root(); return place === null ? { ok: false, reason: "What this answers isn't here." } : app.act("say", { place, reply_to: to, ...args }); },
  };
});
