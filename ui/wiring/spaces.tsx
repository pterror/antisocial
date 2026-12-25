import { createMemo } from "solid-js";
import { module } from "../compose.tsx";
import { spaces, spacesOptions } from "../modules/spaces.tsx";
import { picturedBy } from "../item.ts";
import { channelsOfAll, itemOf, myCommunities, myTalks, type MyPlace } from "../parts/places.ts";
import { pictureOf } from "../people.ts";
import { reading, sumOf } from "../parts/unread.ts";

export default module({
  decode: spacesOptions.decode,
  about: { label: "Space list", description: "The other spaces the viewer is in, to move between: a server rail, a community list.", places: "layout", fields: spacesOptions.fields },
  make: (o, app, of) => {
    const mine = myCommunities(app, of);
    const talks = myTalks(app, of);
    const item = itemOf(app, of);
    const read = reading(app, of);
    const inside = channelsOfAll(app, of);
    const drawn = new WeakMap<MyPlace, { id: string; name: string; picture: string | null }>();
    // The same object for the same place, so its entry stays the same element.
    const entry = (p: MyPlace) => {
      let e = drawn.get(p);
      if (e === undefined) drawn.set(p, (e = { id: p.place, get name() { return p.name ?? ""; }, get picture() { return pictureOf(picturedBy(item(p.place), "icon")); } }));
      return e;
    };
    return spaces(o, {
      spaces: createMemo(() => mine().map(entry)),
      here: () => (app.space.thing === app.me ? null : app.space.thing),
      linkTo: (id) => app.links.space(id),
      home: () => app.links.space(app.me),
      logo: () => app.logo(),
      unread: (id) => sumOf(read, (inside().get(id) ?? []).map((c) => c.thing)),
      homeUnread: () => sumOf(read, talks().map((p) => p.place)).n,
    });
  },
});
