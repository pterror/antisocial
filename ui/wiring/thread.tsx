import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { thread, threadOptions, type Discussion } from "../modules/thread.tsx";
import { underOpened } from "../parts/discussion.ts";
import { sorted } from "../parts/order.ts";
import { mentionedIn, suggestIn } from "../parts/suggest.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Opens an item on its own over the page, instead of going to its address. */
    openItem: (item: Key) => void;
  }
}

export default module({
  decode: threadOptions.decode,
  about: { label: "Replies", description: "How many replied to an item, and, where it's opened on its own, the replies.", places: "item", fields: threadOptions.fields },
  make: (o, app, of) => {
    const under = underOpened(app, of);
    const named = mentionedIn(app, of);
    const talk: Discussion = {
      all: under.all,
      to: (item) => sorted(under.to(item), o.order, () => 0, Date.now()),
      reply: async (to, text) => under.reply(to, { text, ...(await named(text)) }),
    };
    return thread(o, {
      discussion: () => (under.opened() ? talk : null),
      linkTo: (id) => app.links.focus(id),
      open: of.lent("openItem", app)[0] ?? null,
      editor: app.editor,
      suggest: suggestIn(app, of),
      drawItem: app.drawItem,
      icon: app.icon,
    });
  },
});
