/** What the viewer was told of, for the list of it and for whoever counts what's new. */
import { createEffect, createMemo, createSignal, type Accessor } from "solid-js";
import { createStore } from "solid-js/store";
import type { Key, Row } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { createView } from "../live.ts";
import type { Notice } from "../modules/notifications.tsx";
import { chainOf, onPage } from "./chain.ts";

/** As `notices` has it. */
interface Told {
  at: string;
  why: string;
  actor: Key | null;
  about: Key;
  item: Key | null;
  body: string | null;
  name: string | null;
}

/** How many are asked for. */
const MOST = 60;

const sameKeys = { equals: (a: readonly Key[], b: readonly Key[]) => a.join() === b.join() };

export interface Notices {
  /** Newest first. */
  all: Accessor<readonly Notice[]>;
  /** Only those of posts and people, not of what's said in places people share. Where each is gets asked for once somebody takes this. */
  ofPosts: () => Accessor<readonly Notice[]>;
  ready: () => boolean;
  /** What was said, for those of something said. */
  item: (id: Key) => Row | null;
}

export const noticesOf = shared((app): Notices => {
  const told = createView<Told>(app.client, () => ({ view: "notices", args: { count: MOST } }));
  /** What's drawn in full, and which groups were mentioned, to say what they are. */
  const wanted = createMemo<readonly Key[]>(() => [...new Set(told.rows().flatMap((r) => [...(r.item === null ? [] : [r.item]), ...(r.why === "mention" && r.about !== app.me ? [r.about] : [])]))].sort(), [], sameKeys);
  const things = createView(app.client, () => (wanted().length === 0 ? null : { view: "thing", args: { things: [...wanted()] } }), { hold: true });
  const why = (r: Told) => (r.why !== "mention" || r.about === app.me ? r.why : things.row(r.about)?.item?.is?.role === undefined ? "mention/everyone" : "mention/role");
  const all = createMemo(() => told.rows().map((r): Notice => ({ at: Date.parse(r.at), why: why(r), by: r.actor, about: r.about, item: r.item, text: r.body ?? r.name ?? "" })));

  /** Whether each thing told of is on somebody's page, once found; asked for only when somebody wants to know. */
  const [posted, setPosted] = createStore<Record<Key, boolean>>({});
  const [asked, setAsked] = createSignal(false);
  const subject = (x: Notice): Key | null => (x.item ?? (x.about === app.me ? null : x.about));
  createEffect(() => {
    if (!asked()) return;
    for (const x of all()) {
      const of = subject(x);
      if (of !== null && posted[of] === undefined) void chainOf(app.client, of).then((chain) => { setPosted(of, onPage(chain)); });
    }
  });
  const ofPosts = createMemo(() => all().filter((x) => { const of = subject(x); return of === null || posted[of] === true; }));
  return {
    all,
    ofPosts: () => { setAsked(true); return ofPosts; },
    ready: () => told.ready() || told.refused() !== null,
    item: (id) => { const r = things.row(id); return r?.item === undefined ? null : r; },
  };
});
