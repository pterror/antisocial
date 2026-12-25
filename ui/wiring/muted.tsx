import { module } from "../compose.tsx";
import { muted, mutedOptions } from "../modules/muted.tsx";
import { unheard } from "../parts/unheard.ts";

export default module({
  decode: mutedOptions.decode,
  about: { label: "Muted fold", description: "Folds an item by someone the viewer muted to one line they can open; without it such items aren't drawn.", places: "item", fields: mutedOptions.fields },
  make: (o, app, of) => { const who = unheard(app, of); return muted(o, { muted: (id) => who().has(id) }); },
});
