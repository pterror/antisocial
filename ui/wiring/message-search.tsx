import { module } from "../compose.tsx";
import { called } from "../item.ts";
import { messageSearch, messageSearchCommands, messageSearchOptions } from "../modules/message-search.tsx";
import { channelsHere } from "../parts/places.ts";

export default module({
  decode: messageSearchOptions.decode,
  about: { label: "Message search", description: "A box to search what was said, by whom and in which channel; the results are the search results panel's.", places: "layout", fields: messageSearchOptions.fields },
  commands: messageSearchCommands,
  make: (o, app, of) => {
    const channels = channelsHere(app, of);
    return messageSearch(o, {
      query: app.query,
      person: async (handle) => {
        const r = await app.client.once("find", { start: handle, count: 1 });
        const found = r.ok ? r.rows[0] : undefined;
        return typeof found?.thing === "string" && typeof found.handle === "string" && found.handle.toLowerCase() === handle ? found.thing : null;
      },
      channels: () => channels.rows().map((c) => ({ id: c.thing, name: called(c.item) })),
      provide: app.provide,
    });
  },
});
