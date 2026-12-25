import { module } from "../compose.tsx";
import { unreads, unreadsCommands, unreadsOptions } from "../modules/unreads.tsx";
import { channelsHere } from "../parts/places.ts";
import { MANY, reading } from "../parts/unread.ts";

export default module({
  decode: unreadsOptions.decode,
  about: { label: "Unread", description: "In the layout, a bar saying how many came since when, with Mark As Read; in an item, a line before the first unread one.", places: "either", fields: unreadsOptions.fields },
  commands: unreadsCommands,
  lends: { reading: (_o, app, of) => reading(app, of) },
  make: (o, app, of) => {
    const read = reading(app, of);
    const inside = channelsHere(app, of);
    return unreads(o, {
      opened: read.opened,
      now: () => (app.shown === null ? undefined : read.of(app.shown.thing)),
      more: (u) => u.n >= MANY,
      markRead: read.markRead,
      shown: () => app.shown?.thing ?? null,
      places: () => inside.rows().map((c) => c.thing),
      busy: () => app.open.get() !== null || app.replying.get() !== null || app.panel.get() !== null || app.editing.get() !== null,
      provide: app.provide,
      icon: app.icon,
    });
  },
});
