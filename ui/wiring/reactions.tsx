import type { Row } from "../../client/index.ts";
import type { CustomEmoji } from "../../public/emoji/emoji.ts";
import type { From } from "../../public/space/surface.tsx";
import { module } from "../compose.tsx";
import { reacting, reactions, reactionsOptions } from "../modules/reactions.tsx";
import { customEmoji } from "../parts/emoji.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Shows who said something about an item. */
    whoReacted: (row: Row, from: From | null) => void;
    /** Reacting to an item as the composition offers it, for its tools and keys. */
    reacting: ReturnType<typeof reacting>;
  }
}

export default module({
  decode: reactionsOptions.decode,
  about: { label: "Reactions", description: "Likes, emoji or votes on an item, counted.", places: "item", fields: reactionsOptions.fields },
  lends: { reacting: (o, app) => reacting(o, { act: app.act }) },
  make: (o, app, of) => reactions(o, { act: app.act, who: of.lent("whoReacted", app)[0] ?? null, icon: app.icon, custom: customEmoji(app, of) }),
});
