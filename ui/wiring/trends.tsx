import { createMemo } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module, shared } from "../compose.tsx";
import { when, words } from "../item.ts";
import { trends, trendsOptions } from "../modules/trends.tsx";
import { latelyFollowed } from "../parts/feeds.ts";
import { searchAddress } from "../parts/sites.ts";
import { trending } from "../parts/topics.ts";

/** What the viewer lately sees of those they follow. The server counts tags in one place, not words over what somebody sees. */
const written = shared((app, of) => {
  const lately = latelyFollowed(app, of);
  return createMemo(
    () => [...new Map(lately.rows().flatMap((r): [Key, { by: Key; text: string; at: number }][] => (r.item?.author == null ? [] : [[r.thing, { by: r.item.author, text: words(r.item), at: when(r.item) }]]))).values()],
    [],
    // It's counted again only when something else is there to count, not for each like.
    { equals: (a, b) => a.length === b.length && a.every((x, i) => x.by === b[i]?.by && x.text === b[i].text) },
  );
});

export default module({
  decode: trendsOptions.decode,
  about: { label: "Trends", description: "What people the viewer follows are writing about lately.", places: "layout", fields: trendsOptions.fields },
  make: (o, app, of) => {
    const all = createMemo(() => { const since = Date.now() - o.days * 86_400_000; return trending(written(app, of)().filter((p) => p.at >= since)); });
    return trends(o, { trends: all, linkTo: searchAddress });
  },
});
