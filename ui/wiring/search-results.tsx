import { mediaPath } from "../../client/files.ts";
import { module } from "../compose.tsx";
import { picturedBy } from "../item.ts";
import { searchResults, searchResultsOptions } from "../modules/search-results.tsx";
import { addresses } from "../parts/addresses.ts";
import { latelyFollowed } from "../parts/feeds.ts";
import { findPeople } from "../parts/find.ts";
import { handleOf } from "../parts/handles.ts";
import { createSearch } from "../parts/search.ts";
import { searchAddress } from "../parts/sites.ts";
import { pictureOf } from "../people.ts";

export default module({
  decode: searchResultsOptions.decode,
  about: { label: "Search results", description: "What's found everywhere for the words searched, under tabs of people, posts, places and pictures.", places: "layout", fields: searchResultsOptions.fields },
  make: (o, app, of) => searchResults(o, {
    search: (ask, n) => createSearch(app.client, ask, n, { lately: () => latelyFollowed(app, of), people: (words, count) => findPeople(app, words, count) }),
    asked: () => app.links.asked ?? null,
    linkTo: (words, tab) => app.links.search?.(words, tab) ?? searchAddress(words),
    address: addresses(app),
    drawItem: app.drawItem,
    who: (id) => app.people.who(id),
    handle: handleOf(app, of),
    src: mediaPath,
    pictureOf: (place) => pictureOf(picturedBy(place.item, "icon")),
  }),
});
