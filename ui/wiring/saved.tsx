import { newKey, placeLine, type Row } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { mine } from "../item.ts";
import { createTimeline } from "../live.ts";
import { saved, savedOptions } from "../modules/saved.tsx";
import { FIRST } from "../parts/feeds.ts";
import { BOOKMARKS, bookmarks } from "../parts/lists.ts";

export default module({
  decode: savedOptions.decode,
  about: { label: "Saved", description: "Saving an item for later, for nobody else to see, and the heading over what's saved.", places: "either", fields: savedOptions.fields },
  lends: {
    source: (_o, app, of) => ({
      name: "saved",
      open: () => {
        const list = () => bookmarks(app, of).lists()[0] ?? null;
        const items = createTimeline(app.client, () => { const l = list(); return l === null ? null : placeLine(l); }, FIRST);
        // Nothing was ever saved: an empty list, not one that's still to come.
        const none = () => bookmarks(app, of).ready() && list() === null;
        return { list: { ...items, ready: () => none() || items.ready(), current: () => none() || items.current(), whole: () => none() || items.whole() }, of: () => app.me };
      },
    }),
  },
  make: (o, app, of) => {
    const { lists } = bookmarks(app, of);
    const on = (row: Row) => lists().filter((l) => mine(row.item, "kept").some((m) => m.place === l));
    return saved(o, {
      has: (row) => on(row).length > 0,
      save: async (row, yes) => {
        const { thing } = row;
        if (!yes) {
          const done = await Promise.all(on(row).map((place) => app.act("take_out", { thing, place })));
          return done.find((d) => !d.ok) ?? { ok: true };
        }
        const [first] = lists();
        if (first !== undefined) return app.act("put", { thing, place: first, shares: false });
        const place = newKey();
        const made = app.act("create_list", { key: place, name: o.title, style: BOOKMARKS, open: false });
        const put = await app.act("put", { thing, place, shares: false });
        const did = await made;
        return did.ok ? put : did;
      },
      icon: app.icon,
    });
  },
});
