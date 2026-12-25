import type { Key } from "../../client/index.ts";
import { module, type App, type Of } from "../compose.tsx";
import { called } from "../item.ts";
import { moderation, ModerationPage, moderationOptions } from "../modules/moderation.tsx";
import { askIn } from "../parts/ask.ts";
import { mayHere } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";
import { membersHere } from "../parts/roles.ts";
import "../parts/sections.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const MODERATION = "moderation";

const about = (app: App, of: Of) => {
  const members = membersHere(app, of);
  return {
    members: () => members.rows().filter((m) => m.person !== app.me).map((m) => whoIn(app)(m.person)),
    sendAway: (person: Key, ban: boolean) => app.act("send_away", { place: app.space.thing, person, ban }),
    confirm: askIn(app, of),
  };
};

export default module({
  decode: moderationOptions.decode,
  about: { label: "Moderation", description: "Removing and banning the space's members, as this site calls it.", places: "layout", fields: moderationOptions.fields },
  lends: {
    removePeople: (_o, app, of) => {
      const may = mayHere(app, of);
      return () => (may("expel") ? () => { opener(app, MODERATION)(app.space.thing); } : null);
    },
    spaceSection: (o, app, of) => {
      const { page } = o;
      const may = mayHere(app, of);
      return () => (page !== null && may("expel") ? { label: page, draw: () => <ModerationPage o={o} n={about(app, of)} /> } : null);
    },
  },
  make: (o, app, of) => moderation(o, {
    ...about(app, of),
    name: () => called(app.space.item),
    isOpen: () => openFor(app, MODERATION) !== null,
    close: () => { app.open.set(null); },
    icon: app.icon,
  }),
});
