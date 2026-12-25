import { module } from "../compose.tsx";
import { called } from "../item.ts";
import { moderation, moderationOptions } from "../modules/moderation.tsx";
import { askIn } from "../parts/ask.ts";
import { mayHere } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";
import { membersHere } from "../parts/roles.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const MODERATION = "moderation";

export default module({
  decode: moderationOptions.decode,
  about: { label: "Moderation", description: "Removing and banning the space's members, as this site calls it.", places: "layout", fields: moderationOptions.fields },
  lends: {
    removePeople: (_o, app, of) => {
      const may = mayHere(app, of);
      return () => (may("expel") ? () => { opener(app, MODERATION)(app.space.thing); } : null);
    },
  },
  make: (o, app, of) => {
    const members = membersHere(app, of);
    return moderation(o, {
      members: () => members.rows().filter((m) => m.person !== app.me).map((m) => whoIn(app)(m.person)),
      sendAway: (person, ban) => app.act("send_away", { place: app.space.thing, person, ban }),
      confirm: askIn(app, of),
      name: () => called(app.space.item),
      isOpen: () => openFor(app, MODERATION) !== null,
      close: () => { app.open.set(null); },
      icon: app.icon,
    });
  },
});
