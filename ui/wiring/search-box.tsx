import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { searchBox, searchBoxOptions } from "../modules/search-box.tsx";
import { findPeople } from "../parts/find.ts";
import { handleOf } from "../parts/handles.ts";
import { addressOf, searchAddress } from "../parts/sites.ts";

/** How many people are suggested. */
const OFFERED = 5;

export default module({
  decode: searchBoxOptions.decode,
  about: { label: "Search field", description: "A field that leads to what's found everywhere for some words, and suggests people while typing.", places: "layout", fields: searchBoxOptions.fields },
  make: (o, app, of) => searchBox(o, {
    people: async (typed) => (await findPeople(app, typed, OFFERED)).map((p) => ({ id: p.id, name: p.name, get handle() { return p.handle || handleOf(app, of)(p.id); }, get picture() { return app.people.who(p.id).picture; } })),
    initial: () => app.links.asked?.words ?? "",
    linkTo: (words) => app.links.search?.(words, null) ?? searchAddress(words),
    person: (id: Key) => app.links.person(id) ?? addressOf([{ thing: id, pos: 0, item: { author: null, made_at: "", is: { named: {} } } }]),
    go: app.go,
  }),
});
