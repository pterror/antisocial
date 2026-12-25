import { module, none } from "../compose.tsx";
import { topic } from "../item.ts";
import { about } from "../modules/about.tsx";
import { rankedHere } from "../parts/ranked.ts";

export default module({
  decode: none,
  about: { label: "About", description: "What the space is for, and how many posts it has.", places: "layout", fields: {} },
  make: (_o, app, of) => {
    const posts = rankedHere(app, of);
    // Nothing on the server counts what's in a place, so it's what the list has come to so far.
    return about({ about: () => topic(app.space.item), posts: () => ({ known: posts.ids().length, all: posts.whole() }) });
  },
});
