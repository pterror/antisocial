import { placeLine } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createThing, createTimeline } from "../live.ts";
import { threadView, threadViewCommands, threadViewOptions } from "../modules/thread-view.tsx";
import { mentionedIn, suggestIn } from "../parts/suggest.ts";
import { channelShown, COUNTED, threadsHere } from "../parts/threads.ts";

export default module({
  decode: threadViewOptions.decode,
  about: { label: "Thread panel", description: "The thread open beside the list: the message it's about, what was said, and writing in it.", places: "layout", fields: threadViewOptions.fields },
  commands: threadViewCommands,
  make: (o, app, of) => {
    const threads = threadsHere(app, of);
    const channel = channelShown(app, of);
    return threadView(o, {
      panel: app.panel,
      open: (id) => {
        const { thing, live } = createThing(app.client, () => id);
        const about = createThing(app.client, () => { const on = threads.row(id)?.on ?? null; return on === channel() ? null : on; });
        return { thread: thing, refused: () => live.refused() !== null || (live.current() && thing() === null), closed: () => threads.row(id)?.closed === true, about: about.thing, said: createTimeline(app.client, () => placeLine(id), COUNTED) };
      },
      say: async (place, text) => app.act("say", { place, text, ...(await mentionedIn(app, of)(text)) }),
      provide: app.provide,
      editor: app.editor,
      linkTo: (id) => app.links.sub(id),
      suggest: suggestIn(app, of),
      drawItem: app.drawItem,
      icon: app.icon,
    });
  },
});
