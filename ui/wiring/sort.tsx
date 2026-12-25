import { sort, sortOptions, type SortOptions } from "../../public/space/modules/sort.tsx";
import { module, type App } from "../compose.tsx";
import { sorted } from "../parts/order.ts";
import { lastActive } from "../parts/threads.ts";

const chosen = (o: SortOptions, app: App) => o.choices.find((c) => c === app.order.get()) ?? o.choices[0] ?? "newest";

export default module({
  decode: sortOptions.decode,
  about: { label: "Sort", description: "Choosing the order the items are shown in.", places: "layout", fields: sortOptions.fields },
  lends: {
    arrange: (o, app, of) => () => {
      const by = chosen(o, app);
      return by === "newest" ? null : (rows) => sorted(rows, by, by === "active" ? lastActive(app, of) : () => 0, Date.now());
    },
  },
  make: (o, app) => sort(o, { order: { get: () => chosen(o, app), set: app.order.set }, focused: () => app.focus !== null }),
});
