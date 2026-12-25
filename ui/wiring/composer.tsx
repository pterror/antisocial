import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createThing } from "../live.ts";
import { composer, composerCommands, composerOptions, type ComposerPart } from "../modules/composer.tsx";
import { makeMedia } from "../parts/files.ts";
import { createMayNot } from "../parts/may.ts";
import { signedName, whoIn } from "../parts/names.ts";
import { together } from "../parts/sending.ts";
import { mentionedIn, suggestIn } from "../parts/suggest.ts";
import { openFor } from "../parts/surfaces.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Adds something to what's written (a poll, a recording), made for each composer drawn. */
    composerPart: () => ComposerPart;
    /** Told what's written into a place as it changes, to say the viewer is typing there. */
    typing: (place: Key, text: string) => void;
    /** Answering a message in the composer, for its tools. */
    reply: ((message: Key) => void) | null;
    /** Opens a composer that's a dialog. */
    compose: (() => void) | null;
  }
}

const COMPOSE = "compose";

export default module({
  decode: composerOptions.decode,
  about: { label: "Composer", description: "Writing something new into what's shown, or, inside items, into each item.", places: "either", fields: composerOptions.fields },
  commands: composerCommands,
  lends: {
    reply: (o, app) => (o.replies ? app.replying.set : null),
    compose: (o, app) => (o.surface === "dialog" ? () => { app.open.set({ what: COMPOSE, id: app.me, from: null }); } : null),
  },
  make: (o, app, of) => {
    const answered = createThing(app.client, app.replying.get);
    const typing = of.lent("typing", app)[0] ?? null;
    // A community can be read by people who aren't in it, and written in by those who are.
    const outside = createMayNot(app, () => (o.into === "own" || app.shown?.item?.is?.community === undefined ? null : app.shown.thing), "add");
    const name = () => (app.shown === null ? "" : signedName(app)(app.shown));
    return composer(o, {
      begin: (into, answers) => {
        const to = into === app.me ? null : name();
        const by = together(app, answers ? "Your reply" : to === null || to === "" ? "Your post" : `What you wrote in “${to}”`);
        return { make: (files) => makeMedia(app, by, files), say: (place, what) => by.act("say", { place, ...what }), outcome: by.outcome };
      },
      named: mentionedIn(app, of),
      provide: app.provide,
      editor: app.editor,
      into: () => (o.into === "own" ? app.me : outside() ? null : (app.shown?.thing ?? null)),
      name,
      focused: () => app.focus !== null,
      keyed: true,
      replying: app.replying,
      answered: answered.thing,
      who: whoIn(app),
      me: app.me,
      suggest: suggestIn(app, of),
      isOpen: () => openFor(app, COMPOSE) !== null,
      close: () => { if (openFor(app, COMPOSE) !== null) app.open.set(null); },
      icon: app.icon,
      uploads: {
        sent: (thing) => {
          const f = app.client.file(thing);
          return f === undefined || f.whole || f.failed !== null || app.client.status !== "live" ? null : f.sent;
        },
        watch: (fn) => {
          const stops = [app.client.onWaiting(fn), app.client.onStatus(fn)];
          return () => { for (const s of stops) s(); };
        },
      },
      typing,
      parts: of.lent("composerPart", app),
    });
  },
});
