import { NOBODY } from "../../client/index.ts";
import { module, none } from "../compose.tsx";
import { photosFollowed } from "../parts/photos.ts";

export default module({
  decode: none,
  about: { label: "Photos followed", description: "Lets a list of items show the photos of whom the viewer follows (its source `photos`).", places: "layout", fields: {} },
  lends: { source: (_o, app, of) => ({ name: "photos", open: () => ({ list: photosFollowed(app, of), of: () => (app.me === NOBODY ? null : app.me) }) }) },
  make: () => ({}),
});
