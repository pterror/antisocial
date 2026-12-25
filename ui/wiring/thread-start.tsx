import { module } from "../compose.tsx";
import { createThing } from "../live.ts";
import { threadStart, threadStartOptions } from "../modules/thread-start.tsx";
import { createLabels } from "../parts/labels.tsx";
import { mentionedIn, suggestIn } from "../parts/suggest.ts";
import { openFor, opener } from "../parts/surfaces.ts";
import { channelShown, threadOf } from "../parts/threads.ts";

const START = "thread-start";

export default module({
  decode: threadStartOptions.decode,
  about: { label: "Start a thread", description: "Starting a thread from a message or from nothing, or a forum post: a name, labels, a first message.", places: "layout", fields: threadStartOptions.fields },
  lends: {
    startThread: (o, app) => (o.collapsed === null ? () => { opener(app, START)(""); } : null),
    threadOn: (_o, app, of) => (message) => {
      const item = app.client.item(message);
      const has = item === undefined ? null : threadOf(app, of)({ thing: message, pos: 0, item });
      if (has === null) opener(app, START)(message);
      else app.panel.set(has.thing);
    },
  },
  make: (o, app, of) => {
    const channel = channelShown(app, of);
    const labels = o.labels === 0 ? null : createLabels(app.client, channel);
    return threadStart(o, {
      async start(t) {
        const on = t.on ?? channel();
        if (on === null) return { ok: false, reason: "There's no channel here to start it in." };
        const made = await app.act("start_thread", { key: t.key, on, name: t.name, ...(t.idle === 0 ? {} : { idle: `${String(t.idle)} minutes` }) });
        return !made.ok || t.labels.length === 0 ? made : app.act("label_it", { thing: t.key, labels: [...t.labels] });
      },
      say: async (place, text) => app.act("say", { place, text, ...(await mentionedIn(app, of)(text)) }),
      message: (id) => createThing(app.client, () => id).thing,
      editor: app.editor,
      suggest: suggestIn(app, of),
      opened: () => {
        const at = openFor(app, START);
        return at === null ? null : { on: at.id === "" ? null : at.id };
      },
      close: () => { app.open.set(null); },
      open: app.panel.set,
      offered: () => labels?.rows() ?? [],
      drawItem: app.drawItem,
      icon: app.icon,
    });
  },
});
