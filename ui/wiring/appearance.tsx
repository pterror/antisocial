import { module } from "../compose.tsx";
import { AppearancePage, appearanceOptions } from "../modules/appearance.tsx";
import { mayHere } from "../parts/may.ts";
import "../parts/sections.ts";

export default module({
  decode: appearanceOptions.decode,
  about: { label: "Appearance", description: "Changing how the space looks to everyone, or what it's made of, from its settings.", places: "layout", fields: appearanceOptions.fields },
  lends: {
    spaceSection: (o, app, of) => {
      const may = mayHere(app, of);
      const edit = () => { app.open.set(null); if (o.edits === "layout") app.arrange(); else app.style(); };
      return () => (may("style") ? { label: o.title, draw: () => <AppearancePage o={o} edit={edit} /> } : null);
    },
  },
  make: () => ({}),
});
