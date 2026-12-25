import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { itemTools, itemToolsOptions } from "../modules/item-tools.tsx";
import { customEmoji } from "../parts/emoji.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Starts a thread from an item, or opens the one it has. */
    threadOn: (item: Key) => void;
  }
}

export default module({
  decode: itemToolsOptions.decode,
  about: { label: "Message tools", description: "React, reply and start a thread, on the message under the pointer.", places: "item", fields: itemToolsOptions.fields },
  make: (o, app, of) => {
    const reacting = of.lent("reacting", app)[0];
    return itemTools(o, {
      // One value has a button of its own on the item.
      reacting: reacting === undefined || reacting.values.length < 2 ? null : reacting,
      custom: customEmoji(app, of),
      reply: of.lent("reply", app).find((r) => r !== null) ?? null,
      thread: of.lent("threadOn", app)[0] ?? null,
      icon: app.icon,
    });
  },
});
