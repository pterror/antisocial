import { createMemo } from "solid-js";
import { module } from "../compose.tsx";
import { RolesPage, rolesOptions, type ShownRole } from "../modules/roles.tsx";
import { mayHere } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";
import { createHolders, membersHere, rolesHere, type Role } from "../parts/roles.ts";
import "../parts/sections.ts";

export default module({
  decode: rolesOptions.decode,
  about: { label: "Roles", description: "The space's named roles, made and given in its settings, coloring names and mentions.", places: "layout", fields: rolesOptions.fields },
  lends: {
    spaceSection: (o, app, of) => {
      const may = mayHere(app, of);
      const roles = rolesHere(app, of);
      const members = membersHere(app, of);
      const draw = () => {
        // Someone who manages the space stands over every role; anyone else is as high as their own highest.
        const over = createMemo(() => (may("manage") ? -Infinity : Math.min(Infinity, ...roles.rows().filter((r) => r.mine).map((r) => r.rank))));
        const drawn = new WeakMap<Role, ShownRole>();
        const shown = (r: Role): ShownRole => {
          let s = drawn.get(r);
          if (s === undefined) drawn.set(r, (s = { id: r.role, get name() { return r.name; }, get color() { return r.color; }, get apart() { return r.apart; }, get mentionable() { return r.mentionable; }, get people() { return r.people; }, get below() { return over() < r.rank; } }));
          return s;
        };
        return (
          <RolesPage
            o={o}
            n={{
              roles: createMemo(() => roles.rows().map(shown)),
              holders: (role) => createHolders(app, role),
              members: () => members.rows().map((m) => whoIn(app)(m.person)),
              who: whoIn(app),
              // Lowest, so making a role puts it above nobody.
              create: (name) => app.act("create_role", { place: app.space.thing, name, rank: Math.max(0, ...roles.rows().map((r) => r.rank)) + 1 }),
              change: (role, to) => app.act("change_role", { role, ...to }),
              give: (role, person, yes) => app.act("give_role", { role, person, yes }),
              remove: (role) => app.act("remove", { thing: role }),
              icon: app.icon,
            }}
          />
        );
      };
      return () => (may("roles") ? { label: o.title, draw } : null);
    },
  },
  make: () => ({}),
});
