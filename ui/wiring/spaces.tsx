import { createMemo } from "solid-js";
import { module } from "../compose.tsx";
import { spaces, spacesOptions } from "../modules/spaces.tsx";
import { channelsOfAll, isCommunity, isTalk, myPlaces, type MyPlace } from "../parts/places.ts";
import { reading, sumOf } from "../parts/unread.ts";

export default module({
  decode: spacesOptions.decode,
  about: { label: "Space list", description: "The other spaces the viewer is in, to move between: a server rail, a community list.", places: "layout", fields: spacesOptions.fields },
  make: (o, app, of) => {
    const mine = myPlaces(app, of);
    const read = reading(app, of);
    const inside = channelsOfAll(app, of);
    const drawn = new WeakMap<MyPlace, { id: string; name: string; picture: null }>();
    // The same object for the same place, so its entry stays the same element.
    const entry = (p: MyPlace) => {
      let e = drawn.get(p);
      if (e === undefined) drawn.set(p, (e = { id: p.place, get name() { return p.name ?? ""; }, picture: null }));
      return e;
    };
    return spaces(o, {
      spaces: createMemo(() => mine.rows().filter(isCommunity).map(entry)),
      here: () => (app.space.thing === app.me ? null : app.space.thing),
      linkTo: (id) => app.links.space(id),
      home: () => app.links.space(app.me),
      logo: () => app.logo(),
      unread: (id) => sumOf(read, (inside().get(id) ?? []).map((c) => c.thing)),
      homeUnread: () => sumOf(read, mine.rows().filter(isTalk).map((p) => p.place)).n,
    });
  },
});
