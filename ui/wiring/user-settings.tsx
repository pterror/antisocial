import type { Answered } from "../../public/failure.tsx";
import { module } from "../compose.tsx";
import type { Field } from "../identity.tsx";
import { userSettings, userSettingsOptions } from "../modules/user-settings.tsx";
import { pictureFor } from "../parts/pictures.ts";
import { BANNER_COLOR, createProfile, PRONOUNS } from "../parts/profiles.ts";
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
    const detail = (label: string, value: string) => app.act("set_detail", { thing: app.me, label, value: value === "" ? null : value });
    const SAVE: Record<Field, (value: string) => Promise<Answered>> = {
      name: (name) => app.act("rename", { thing: app.me, name }),
      handle: (name) => app.act("take_handle", { name, thing: app.me }),
      pronouns: (value) => detail(PRONOUNS, value),
      about: (text) => app.act("change", { thing: app.me, text }),
      banner: (value) => detail(BANNER_COLOR, value),
    };
    return userSettings(o, {
      me: createProfile(app.client, () => (isOpen() ? app.me : null)),
      save: (field, value) => SAVE[field](value),
      change: (use) => pictureFor(app, () => app.me, use),
      isOpen,
      close: () => { app.open.set(null); },
      density: app.setting(o.density),
      sections: () => sections.flatMap((s) => s() ?? []),
      icon: app.icon,
    });
  },
});
