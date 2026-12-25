import { module } from "../compose.tsx";
import { userSettings, userSettingsOptions } from "../modules/user-settings.tsx";
import { saveIdentity } from "../parts/identity.ts";
import { pictureFor } from "../parts/pictures.ts";
import { createProfile } from "../parts/profiles.ts";
import "../parts/sections.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const SETTINGS = "user-settings";

export default module({
  decode: userSettingsOptions.decode,
  about: { label: "User settings", description: "The viewer's account, profile, data, and how this site looks to them.", places: "layout", fields: userSettingsOptions.fields },
  lends: { userSettings: (_o, app) => () => { opener(app, SETTINGS)(app.me); } },
  make: (o, app, of) => {
    const isOpen = () => openFor(app, SETTINGS) !== null;
    const sections = of.lent("userSection", app);
    return userSettings(o, {
      me: createProfile(app.client, () => (isOpen() ? app.me : null)),
      save: saveIdentity(app),
      change: (use) => pictureFor(app, () => app.me, use),
      isOpen,
      close: () => { app.open.set(null); },
      density: app.setting(o.density),
      sections: () => sections.flatMap((s) => s() ?? []),
      icon: app.icon,
    });
  },
});
