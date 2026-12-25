import { NOBODY, type Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { called, picturedBy } from "../item.ts";
import { createView } from "../live.ts";
import { communityHeader, communityHeaderOptions } from "../modules/community-header.tsx";
import { createMay } from "../parts/may.ts";
import { pictureOf } from "../people.ts";
import "./space-menu.tsx";

export default module({
  decode: communityHeaderOptions.decode,
  about: { label: "Community header", description: "The community's banner, icon and name, joining it, and its mod tools for those who run it.", places: "layout", fields: communityHeaderOptions.fields },
  make: (o, app, of) => {
    const place = () => app.space.thing;
    const groups = createView<{ of: Key }>(app.client, () => ({ view: "mine", args: { of: "member" } }));
    const may = createMay(app, place, ["join"]);
    const [settings, invite] = [of.lent("spaceSettings", app)[0], of.lent("invitePeople", app)[0]];
    return communityHeader(o, {
      community: () => ({ id: place(), name: called(app.space.item), icon: pictureOf(picturedBy(app.space.item, "icon")), banner: pictureOf(picturedBy(app.space.item, "banner")) }),
      joined: () => groups.rows().some((g) => g.of === place()),
      // A visitor who presses it is told to sign in.
      join: () => (may("join") || app.me === NOBODY ? () => app.act("join_in", { place: place() }) : null),
      settings: () => settings?.() ?? null,
      invite: () => invite?.() ?? null,
      icon: app.icon,
    });
  },
});
