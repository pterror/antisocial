import { module, shared } from "../compose.tsx";
import { createView } from "../live.ts";
import { pinning, pins, pinsOptions, type Pin } from "../modules/pins.tsx";
import { jumpTo } from "../parts/jump.ts";
import { createMay } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";

/** The pins of the place shown, and pinning there. */
const here = shared((app) => {
  const place = () => app.shown?.thing ?? null;
  const view = createView<Pin>(app.client, () => { const p = place(); return p === null ? null : { view: "pins", args: { place: p } }; });
  const may = createMay(app, place, ["arrange"]);
  return {
    pins: view.rows,
    mayPin: () => may("arrange"),
    pin: (thing: string, yes: boolean) => app.act("pin", { place: place(), thing, yes }),
  };
});

export default module({
  decode: pinsOptions.decode,
  about: { label: "Pins", description: "The items a place pins: a mark on each, or the button opening the list of them.", places: "either", fields: pinsOptions.fields },
  lends: {
    itemActions: (o, app, of) => {
      const entry = pinning(o, here(app, of));
      return (row) => { const e = entry(row); return e === null ? [] : [e]; };
    },
  },
  make: (o, app, of) => pins(o, { ...here(app, of), who: whoIn(app), jump: jumpTo(app), icon: app.icon }),
});
