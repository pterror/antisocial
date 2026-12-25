import type { Key } from "../../client/index.ts";
import { module, none } from "../compose.tsx";
import { createThing } from "../live.ts";
import { personCard } from "../modules/person-card.tsx";
import { createAround } from "../parts/around.ts";
import { createMay } from "../parts/may.ts";
import "../parts/person.ts";
import { createProfile } from "../parts/profiles.ts";
import { createRolesOf } from "../parts/roles.ts";
import { opener, openFor } from "../parts/surfaces.ts";
import { talkTo } from "../parts/talk.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Shows somebody's profile whole. */
    fullPerson: (id: Key) => void;
  }
}

const PERSON = "person";

export default module({
  decode: none,
  about: { label: "Person card", description: "Who somebody is, beside where their name or picture was pressed.", places: "layout", fields: {} },
  lends: { person: (_o, app) => opener(app, PERSON) },
  make: (_o, app, of) => {
    const open = () => openFor(app, PERSON);
    return personCard({
      open,
      close: () => { app.open.set(null); },
      about: (id) => {
        const { thing } = createThing(app.client, () => id);
        const may = createMay(app, () => id, ["reach"]);
        return {
          profile: createProfile(app.client, () => id, () => app.space.thing),
          since: () => { const at = thing()?.item?.made_at; return at === undefined ? null : Date.parse(at); },
          roles: (() => { const roles = createRolesOf(app, of, () => id); return () => roles().map((r) => ({ id: r.role, name: r.name, color: r.color })); })(),
          mayWrite: () => may("reach"),
        };
      },
      me: () => app.me,
      presence: createAround(app, of, () => { const o = open(); return o === null ? [] : [o.id]; }),
      full: of.lent("fullPerson", app)[0] ?? null,
      write: talkTo(app),
    });
  },
});
