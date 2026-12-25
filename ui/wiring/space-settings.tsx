import { module } from "../compose.tsx";
import { called, picturedBy, topic } from "../item.ts";
import { spaceSettings, spaceSettingsOptions } from "../modules/space-settings.tsx";
import { mayHere } from "../parts/may.ts";
import { pictureFor } from "../parts/pictures.ts";
import "../parts/sections.ts";
import { opener, openFor } from "../parts/surfaces.ts";
import { pictureOf } from "../people.ts";

const SETTINGS = "space-settings";

export default module({
  decode: spaceSettingsOptions.decode,
  about: { label: "Space settings", description: "The space's name, pictures and description, and the pages other parts bring, for those who may change them.", places: "layout", fields: spaceSettingsOptions.fields },
  lends: {
    spaceSettings: (_o, app, of) => {
      const may = mayHere(app, of);
      return () => (may("edit") || may("roles") || may("moderate") || may("style") ? () => { opener(app, SETTINGS)(app.space.thing); } : null);
    },
  },
  make: (o, app, of) => {
    const may = mayHere(app, of);
    const sections = of.lent("spaceSection", app);
    const place = () => app.space.thing;
    return spaceSettings(o, {
      space: () => ({ id: place(), name: called(app.space.item), about: topic(app.space.item) }),
      picture: (use) => pictureOf(picturedBy(app.space.item, use)),
      mayEdit: () => may("edit"),
      rename: (name) => app.act("rename", { thing: place(), name }),
      describe: (about) => app.act("describe", { place: place(), about }),
      change: (use) => pictureFor(app, place, use),
      isOpen: () => openFor(app, SETTINGS) !== null,
      close: () => { app.open.set(null); },
      sections: () => sections.flatMap((s) => s() ?? []),
      icon: app.icon,
    });
  },
});
