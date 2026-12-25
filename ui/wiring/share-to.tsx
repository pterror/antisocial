import { createMemo } from "solid-js";
import { module } from "../compose.tsx";
import { called, picturedBy } from "../item.ts";
import { createThing } from "../live.ts";
import { shareTo, shareToOptions, type Target } from "../modules/share-to.tsx";
import { nameOf, pictureIn } from "../parts/names.ts";
import { channelsOfAll, itemOf, myCommunities, myTalks } from "../parts/places.ts";
import { opener, openFor } from "../parts/surfaces.ts";
import { pictureOf } from "../people.ts";

const SHARE = "share-to";

export default module({
  decode: shareToOptions.decode,
  about: { label: "Forward", description: "Putting an item into other places: the button on each, or the dialog it opens.", places: "either", fields: shareToOptions.fields },
  make: (o, app, of) => {
    const communities = myCommunities(app, of);
    const channels = channelsOfAll(app, of);
    const talks = myTalks(app, of);
    const item = itemOf(app, of);
    return shareTo(o, {
      places: createMemo((): Target[] => (o.crosspost ? communities().map((c) => ({ id: c.place, name: c.name ?? "", picture: pictureOf(picturedBy(item(c.place), "icon")), within: null })) : [
        ...communities().flatMap((c) => {
          const within = { id: c.place, name: c.name ?? "", picture: pictureOf(picturedBy(item(c.place), "icon")) };
          return (channels().get(c.place) ?? []).map((x) => ({ id: x.thing, name: called(x.item), picture: null, within }));
        }),
        ...talks().map((t) => {
          const row = { thing: t.place, pos: 0, item: item(t.place) };
          return { id: t.place, name: nameOf(app)(row), picture: pictureOf(picturedBy(row.item, "icon")) ?? pictureIn(app)(row), within: null };
        }),
      ])),
      sharing: () => openFor(app, SHARE)?.id ?? null,
      thing: (id) => createThing(app.client, () => id).thing,
      open: opener(app, SHARE),
      close: () => { app.open.set(null); },
      forward: (thing, place) => app.act("forward", { thing, place }),
      say: (place, text) => app.act("say", { place, text }),
      crosspost: (quotes, place, name) => app.act("say", { place, name, quotes }),
      icon: app.icon,
    });
  },
});
