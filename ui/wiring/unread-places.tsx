import { createMemo } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module, type App, type Of } from "../compose.tsx";
import { kindOf } from "../item.ts";
import { createView } from "../live.ts";
import { UnreadPlaces, unreadPlacesOptions, type UnreadPlace, type UnreadPlacesNeeds } from "../modules/unread-places.tsx";
import { nameInSpace, nameOf } from "../parts/names.ts";
import { channelsOfAll, itemOf, myCommunities, myTalks } from "../parts/places.ts";
import { reading } from "../parts/unread.ts";

/** What comes quietly into a place isn't counted, so a few more are asked for than are shown. */
const SPARE = 10;

function needs(app: App, of: Of): UnreadPlacesNeeds {
  const read = reading(app, of);
  const channels = channelsOfAll(app, of);
  const spaces = myCommunities(app, of);
  const talks = myTalks(app, of);
  const item = itemOf(app, of);
  const drawn = new Map<Key, UnreadPlace>();
  // The same object for the same place, so what's drawn of it stays.
  const entry = (id: Key, make: () => UnreadPlace): UnreadPlace => {
    let e = drawn.get(id);
    if (e === undefined) drawn.set(id, (e = make()));
    return e;
  };
  const all = () => [
    ...[...channels()].flatMap(([space, inside]) => inside.map((c) => entry(c.thing, () => ({ id: c.thing, get name() { return nameInSpace(app)(c, spaces().find((s) => s.place === space)?.name ?? ""); }, get kind() { return kindOf(c.item); }, get link() { return app.links.at(space, c.thing); } })))),
    ...talks().map((t) => entry(t.place, () => ({ id: t.place, get name() { return nameOf(app)({ thing: t.place, pos: 0, item: item(t.place) }); }, kind: "place.chat", get link() { return app.links.at(app.me, t.place); } }))),
  ];
  return {
    places: createMemo(() => {
      const known = all();
      if (known.length > 0 && known.every((p) => read.of(p.id) === undefined)) return null;
      return known.filter((p) => (read.of(p.id)?.n ?? 0) > 0).sort((a, b) => (read.of(b.id)?.last ?? 0) - (read.of(a.id)?.last ?? 0));
    }),
    newest: (place, count) => {
      const v = createView(app.client, () => ({ view: "place", args: { place, count: count + SPARE } }));
      return createMemo(() => {
        const first = read.of(place)?.first ?? 0;
        return v.rows().filter((r) => r.quiet !== true && r.pos >= first).slice(0, count).toReversed();
      });
    },
    markRead: (place) => read.markRead([place]),
    drawItem: app.drawItem,
    icon: app.icon,
  };
}

export default module({
  decode: unreadPlacesOptions.decode,
  about: { label: "Unread places", description: "In the inbox, every place with something unread, with its newest messages and Mark As Read.", places: "layout", fields: unreadPlacesOptions.fields },
  lends: { noticeList: (o, app, of) => ({ name: "unreads", draw: () => <UnreadPlaces o={o} n={needs(app, of)} /> }) },
  make: () => ({}),
});
