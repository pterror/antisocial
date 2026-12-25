import { module } from "../compose.tsx";
import { styleOf } from "../item.ts";
import { publish, publishOptions } from "../modules/publish.tsx";
import { askIn } from "../parts/ask.ts";

export default module({
  decode: publishOptions.decode,
  about: { label: "Publish", description: "In an announcement channel, sends a message on to the channels that follow it.", places: "item", fields: publishOptions.fields },
  make: (o, app, of) => publish(o, { style: () => styleOf(app.shown?.item), me: app.me, publish: (thing) => app.act("publish", { thing }), confirm: askIn(app, of), icon: app.icon }),
});
