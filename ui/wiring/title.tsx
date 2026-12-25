import { module } from "../compose.tsx";
import { title, titleOptions } from "../modules/title.tsx";
import { markOf } from "../parts/marks.ts";
import { createMay } from "../parts/may.ts";
import { nameOf } from "../parts/names.ts";

export default module({
  decode: titleOptions.decode,
  about: { label: "Title", description: "The shown place's name and topic, or a fixed heading.", places: "layout", fields: titleOptions.fields },
  make: (o, app, of) => {
    const may = o.rename ? createMay(app, () => app.shown?.thing ?? null, ["write"]) : () => false;
    return title(o, { shown: () => app.shown, nameOf: nameOf(app), mayRename: () => may("write"), rename: (place, name) => app.act("rename", { thing: place.thing, name }), mark: markOf(app, of), icon: app.icon });
  },
});
