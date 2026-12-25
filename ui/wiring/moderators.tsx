import { createMemo, mapArray } from "solid-js";
import { newKey, type Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { module, shared } from "../compose.tsx";
import { moderators, ModeratorsPage, moderatorsOptions } from "../modules/moderators.tsx";
import { mayHere } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";
import { createHolders, membersHere, rolesHere } from "../parts/roles.ts";
import "../parts/sections.ts";

const MODERATE = "moderate";

/** The roles that let somebody moderate, with who has each, and everyone who moderates: whoever made the space first. */
const moderating = shared((app, of) => {
  const roles = rolesHere(app, of);
  const each = mapArray(createMemo(() => roles.rows().filter((r) => r.acts.includes(MODERATE) || r.acts.includes("manage")).map((r) => r.role), [], { equals: (a, b) => a.join() === b.join() }), (role) => {
    const holders = createHolders(app, () => role);
    return { role, holders };
  });
  const maker = () => app.space.item?.author ?? null;
  const all = createMemo((): readonly Key[] => { const m = maker(); return [...new Set([...(m === null ? [] : [m]), ...each().flatMap((r) => r.holders())])]; });
  return { roles, each, maker, all };
});

export default module({
  decode: moderatorsOptions.decode,
  about: { label: "Moderators", description: "Who keeps order in the space, and, in its settings, making members moderators.", places: "layout", fields: moderatorsOptions.fields },
  lends: {
    spaceSection: (o, app, of) => {
      const may = mayHere(app, of);
      const draw = () => {
        const members = membersHere(app, of);
        const { roles, each, maker, all } = moderating(app, of);
        const set = async (person: Key, yes: boolean): Promise<Answered> => {
          if (!yes) return (await Promise.all(each().filter((r) => r.holders().includes(person)).map((r) => app.act("give_role", { role: r.role, person, yes })))).find((out) => !out.ok) ?? { ok: true };
          let role = each().at(-1)?.role;
          if (role === undefined) {
            role = newKey();
            const made = await app.act("create_role", { place: app.space.thing, name: o.role, rank: Math.max(0, ...roles.rows().map((r) => r.rank)) + 1, acts: [MODERATE], key: role });
            if (!made.ok) return made;
          }
          return app.act("give_role", { role, person, yes });
        };
        return <ModeratorsPage o={o} n={{ members: () => members.rows().map((m) => whoIn(app)(m.person)), is: (id) => all().includes(id), fixed: (id) => id === maker(), set }} />;
      };
      return () => (may("roles") ? { label: o.title, draw } : null);
    },
  },
  make: (o, app, of) => moderators(o, { moderators: () => moderating(app, of).all().map(whoIn(app)), page: (id) => app.links.person(id) }),
});
