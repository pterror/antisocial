import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { called } from "../item.ts";
import { createView } from "../live.ts";
import { spaceProfile, spaceProfileOptions } from "../modules/space-profile.tsx";
import { knownHere, setFlair } from "../parts/flair.ts";
import { whoIn } from "../parts/names.ts";
import { sendPicture } from "../parts/pictures.ts";
import { myCommunities } from "../parts/places.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const PROFILE = "space-profile";

interface Known {
  place: Key;
  name: string | null;
  picture: Key | null;
  about: string | null;
}

export default module({
  decode: spaceProfileOptions.decode,
  about: { label: "Profile here", description: "The viewer's own name and picture for this space.", places: "layout", fields: spaceProfileOptions.fields },
  lends: {
    spaceProfile: (_o, app, of) => {
      const mine = myCommunities(app, of);
      return () => (mine().some((p) => p.place === app.space.thing) ? () => { opener(app, PROFILE)(app.me); } : null);
    },
  },
  make: (o, app, of) => {
    const flair = () => knownHere(app, of)(app.me).flair;
    const known = createView<Known>(app.client, () => ({ view: "mine", args: { of: "known_as" } }));
    const here = () => known.rows().find((k) => k.place === app.space.thing);
    // The act says the whole of it, so what isn't being changed goes along.
    const now = () => {
      const { name = null, picture = null, about = null } = here() ?? {};
      return { place: app.space.thing, name, picture, about };
    };
    const change = (to: Partial<Pick<Known, "name" | "picture">>) => app.act("be_known_as", { ...now(), ...to });
    const mine = myCommunities(app, of);
    return spaceProfile(o, {
      member: () => mine().some((p) => p.place === app.space.thing),
      space: () => called(app.space.item),
      me: () => whoIn(app)(app.me),
      here: () => ({ name: here()?.name ?? "", pictured: here()?.picture != null }),
      rename: (name) => change({ name: name === "" ? null : name }),
      picture: {
        save: (file, progress) => sendPicture(app, "The picture you chose", file, (by, picture) => by.act("be_known_as", { ...now(), picture }, { whole: [picture] }), progress),
        remove: () => change({ picture: null }),
      },
      flair: { now: flair, set: setFlair(app, flair) },
      isOpen: () => openFor(app, PROFILE) !== null,
      open: () => { opener(app, PROFILE)(app.me); },
      close: () => { app.open.set(null); },
      icon: app.icon,
    });
  },
});
