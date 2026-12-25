import { module } from "../compose.tsx";
import { threadsBrowser, threadsBrowserOptions } from "../modules/threads-browser.tsx";
import { whoIn } from "../parts/names.ts";
import { channelShown, createInside, createThreads } from "../parts/threads.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Opens starting a thread about no message; null where that has a button of its own. */
    startThread: (() => void) | null;
  }
}

export default module({
  decode: threadsBrowserOptions.decode,
  about: { label: "Threads list", description: "A button listing the channel's threads, active and archived, with one to start another.", places: "layout", fields: threadsBrowserOptions.fields },
  make: (o, app, of) => threadsBrowser(o, {
    threads: () => createThreads(app.client, channelShown(app, of)).rows,
    inside: (thread) => createInside(app.client, thread),
    nameOf: (person) => whoIn(app)(person).name,
    open: app.panel.set,
    start: of.lent("startThread", app).find((s) => s !== null) ?? null,
    icon: app.icon,
  }),
});
