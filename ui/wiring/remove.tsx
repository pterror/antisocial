import { go } from "../../public/urls.ts";
import { module } from "../compose.tsx";
import { removeOptions, removing } from "../modules/remove.ts";
import { askIn } from "../parts/ask.ts";
import { POST } from "../parts/discussion.ts";
import { createMay } from "../parts/may.ts";
import { openFor } from "../parts/surfaces.ts";
import { threadOf } from "../parts/threads.ts";

export default module({
  decode: removeOptions.decode,
  about: { label: "Removing", description: "Taking an item away for everybody, from its menu, for its author and those who keep order there.", places: "layout", fields: removeOptions.fields },
  lends: {
    itemActions: (o, app, of) => {
      const started = o.thread === null ? null : threadOf(app, of);
      const entry = removing(o, {
        me: app.me,
        may: (thing) => { const may = createMay(app, () => thing, ["delete"]); return () => may("delete"); },
        hasThread: (row) => started !== null && started(row) !== null,
        ask: askIn(app, of),
        remove: async (thing) => {
          const done = await app.act("remove", { thing });
          // Whoever had it open on its own goes back to where it was.
          if (done.ok && openFor(app, POST)?.id === thing) app.open.set(null);
          else if (done.ok && app.focus === thing) go(app.links.up());
          return done;
        },
      });
      return (row) => { const e = entry(row); return e === null ? [] : [e]; };
    },
  },
  make: () => ({}),
});
