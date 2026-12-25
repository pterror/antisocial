import { module, none } from "../compose.tsx";
import { called, picturedBy } from "../item.ts";
import { createThing } from "../live.ts";
import { personModal } from "../modules/person-modal.tsx";
import { itemOf } from "../parts/places.ts";
import { createProfile } from "../parts/profiles.ts";
import { opener, openFor } from "../parts/surfaces.ts";
import { pictureOf } from "../people.ts";

const FULL = "person-full";

export default module({
  decode: none,
  about: { label: "Full profile", description: "Everything about a person, and what the viewer has in common with them, over the page.", places: "layout", fields: {} },
  lends: { fullPerson: (_o, app) => (id) => { opener(app, FULL)(id); } },
  make: (_o, app, of) => {
    const item = itemOf(app, of);
    return personModal({
      open: () => openFor(app, FULL)?.id ?? null,
      close: () => { app.open.set(null); },
      about: (id) => {
        const { thing } = createThing(app.client, () => id);
        return {
          profile: createProfile(app.client, () => id),
          since: () => { const at = thing()?.item?.made_at; return at === undefined ? null : Date.parse(at); },
        };
      },
      person: (id) => app.people.who(id),
      space: (id) => ({ id, name: called(item(id)), picture: pictureOf(picturedBy(item(id), "icon")) }),
      linkToSpace: (id) => app.links.space(id),
      icon: app.icon,
    });
  },
});
