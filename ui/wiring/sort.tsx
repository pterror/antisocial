import { sort, sortOptions, type SortOptions } from "../../public/space/modules/sort.tsx";
import { module, type App, type Of } from "../compose.tsx";
import { sorted } from "../parts/order.ts";
import { rankedHere } from "../parts/ranked.ts";
import { lastActive } from "../parts/threads.ts";
import feed from "./feed.tsx";

/** What a feed says it's of (`source`) to have what's shown in the order chosen here, from the server. */
const RANKED = "ranked";

const chosen = (o: SortOptions, app: App) => o.choices.find((c) => c === app.order.get()) ?? o.choices[0] ?? "newest";
const isRanked = (of: Of) => of(feed)?.source === RANKED;

export default module({
  decode: sortOptions.decode,
  about: { label: "Sort", description: "Choosing the order the items are shown in.", places: "layout", fields: sortOptions.fields },
  lends: {
    arrange: (o, app, of) => () => {
      const by = chosen(o, app);
      return by === "newest" || isRanked(of) ? null : (rows) => sorted(rows, by, by === "active" ? lastActive(app, of) : () => 0);
    },
    way: (o, app) => () => { const by = chosen(o, app); return by === "hot" || by === "top" ? by : "newest"; },
    source: (_o, app, of) => ({ name: RANKED, open: () => ({ list: rankedHere(app, of), of: () => app.shown?.thing ?? null }) }),
  },
  make: (o, app) => sort(o, { order: { get: () => chosen(o, app), set: app.order.set }, focused: () => app.focus !== null }),
});
