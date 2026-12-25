import { module, none } from "../compose.tsx";
import { createThing } from "../live.ts";
import { quote } from "../modules/quote.tsx";

export default module({
  decode: none,
  about: { label: "Quote", description: "What an item quotes, drawn inside it.", places: "item", fields: {} },
  make: (_o, app) => quote({ thing: (id) => createThing(app.client, () => id), drawItem: app.drawItem }),
});
