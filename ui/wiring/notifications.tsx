import { createMemo, createResource, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { notifications, notificationsOptions, type Notice } from "../modules/notifications.tsx";
import { whoIn } from "../parts/names.ts";
import { linkInPlace } from "../parts/where.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** A list drawn among the notices, under a tab or above them all, by the name their options give it. */
    noticeList: { name: string; draw: () => JSX.Element };
  }
}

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

export default module({
  decode: notificationsOptions.decode,
  about: { label: "Notifications", description: "What concerns the viewer, newest first, under tabs: replies, mentions, reactions, and lists other parts bring.", places: "layout", fields: notificationsOptions.fields },
  make: (o, app, of) => {
    const told = createView<Told>(app.client, () => ({ view: "notices", args: { count: MOST } }));
    /** What's drawn in full, and which groups were mentioned, to say what they are. */
    const wanted = createMemo<readonly Key[]>(() => [...new Set(told.rows().flatMap((r) => [...(r.item === null ? [] : [r.item]), ...(r.why === "mention" && r.about !== app.me ? [r.about] : [])]))].sort(), [], sameKeys);
    const things = createView(app.client, () => (wanted().length === 0 ? null : { view: "thing", args: { things: [...wanted()] } }), { hold: true });
    const why = (r: Told) => (r.why !== "mention" || r.about === app.me ? r.why : things.row(r.about)?.item?.is?.role === undefined ? "mention/everyone" : "mention/role");
    const lists = of.lent("noticeList", app);
    const find = linkInPlace(app, of);
    return notifications(o, {
      notices: createMemo(() => told.rows().map((r): Notice => ({ at: Date.parse(r.at), why: why(r), by: r.actor, about: r.about, item: r.item, text: r.body ?? r.name ?? "" }))),
      ready: () => told.ready() || told.refused() !== null,
      item: (id) => { const r = things.row(id); return r?.item === undefined ? null : r; },
      seen: app.setting("notices.seen"),
      who: whoIn(app),
      drawItem: app.drawItem,
      linkTo: (thing) => { const [link] = createResource(() => find(thing)); return () => link() ?? null; },
      person: (id) => app.links.person(id),
      lists: (name) => lists.find((l) => l.name === name)?.draw ?? null,
      icon: app.icon,
    });
  },
});
