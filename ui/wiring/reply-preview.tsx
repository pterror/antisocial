import { module, none } from "../compose.tsx";
import { createThing } from "../live.ts";
import { replyPreview } from "../modules/reply-preview.tsx";
import { jumpTo } from "../parts/jump.ts";
import { whoIn } from "../parts/names.ts";

export default module({
  decode: none,
  about: { label: "Replied message", description: "The message an item answers, as one line above it.", places: "item", fields: {} },
  make: (_o, app) => replyPreview({ thing: (id) => createThing(app.client, () => id), reveal: jumpTo(app), who: whoIn(app) }),
});
