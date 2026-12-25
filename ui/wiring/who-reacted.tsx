import { createMemo } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module, none } from "../compose.tsx";
import { createView, loadedOf } from "../live.ts";
import { whoReacted } from "../modules/who-reacted.tsx";
import { customEmoji } from "../parts/emoji.ts";
import { whoIn } from "../parts/names.ts";
import { showPerson } from "../parts/person.ts";
import { openFor, opener } from "../parts/surfaces.ts";

const WHO = "who-reacted";
/** How many are listed: the server gives fewer if its own limit is lower. */
const MOST = 1000;

export default module({
  decode: none,
  about: { label: "Who reacted", description: "Who reacted to an item with which emoji.", places: "layout", fields: {} },
  lends: { whoReacted: (_o, app) => (row, from) => { opener(app, WHO)(row.thing, from); } },
  make: (o, app, of) => whoReacted(o, {
    open: () => openFor(app, WHO)?.id ?? null,
    close: () => { app.open.set(null); },
    reacted: (thing) => {
      const all = createView<{ person: Key; said: { emoji?: string } }>(app.client, () => ({ view: "who", args: { thing, fact: "reaction", count: MOST } }));
      const reacted = createMemo(() => all.rows().flatMap((r) => (r.said.emoji === undefined ? [] : [{ person: r.person, emoji: r.said.emoji }])));
      return () => loadedOf(all, () => reacted);
    },
    who: whoIn(app),
    person: (id) => { showPerson(app, of)(id, null); },
    custom: customEmoji(app, of),
    icon: app.icon,
  }),
});
