import { module } from "../compose.tsx";
import { mine } from "../item.ts";
import { repost, repostOptions } from "../modules/repost.tsx";
import { mentionedIn, suggestIn } from "../parts/suggest.ts";

export default module({
  decode: repostOptions.decode,
  about: { label: "Repost", description: "Passing an item on to the viewer's followers, or quoting it.", places: "item", fields: repostOptions.fields },
  make: (o, app, of) => {
    const named = mentionedIn(app, of);
    return repost(o, {
      on: (row) => mine(row.item, "kept").some((m) => m.place === app.me),
      repost: (row, yes) => (yes ? app.act("put", { thing: row.thing, place: app.me, shares: false }) : app.act("take_out", { thing: row.thing, place: app.me })),
      quote: async (row, text) => app.act("say", { place: app.me, quotes: row.thing, text, ...(await named(text)) }),
      editor: app.editor,
      suggest: suggestIn(app, of),
      icon: app.icon,
    });
  },
});
