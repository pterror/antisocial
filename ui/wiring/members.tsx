import { createMemo } from "solid-js";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { members, membersOptions, type Listed } from "../modules/members.tsx";
import { createAround } from "../parts/around.ts";
import { showPerson } from "../parts/person.ts";
import { membersHere, rolesHere, type Member } from "../parts/roles.ts";

export default module({
  decode: membersOptions.decode,
  about: { label: "Members", description: "Who is in the space, by their roles, or in the conversation shown.", places: "layout", fields: membersOptions.fields },
  make: (o, app, of) => {
    const live = o.of === "space" ? membersHere(app, of) : createView<Member>(app.client, () => (app.shown === null ? null : { view: "members", args: { place: app.shown.thing } }));
    const roles = o.of === "space" ? rolesHere(app, of) : null;
    const place = () => (o.of === "space" ? app.space.thing : (app.shown?.thing ?? null));
    const drawn = new WeakMap<Member, Listed>();
    // The same object for the same member, so their entry stays the same element.
    const listed = (m: Member) => {
      let l = drawn.get(m);
      if (l === undefined) drawn.set(m, (l = { id: m.person, get name() { return m.name; }, get picture() { return app.people.who(m.person, place()).picture; }, get role() { return m.role; }, get color() { return m.color; } }));
      return l;
    };
    return members(o, {
      members: createMemo(() => (place() === null || !live.ready() ? null : live.rows().map(listed))),
      person: showPerson(app, of),
      presence: createAround(app, of, () => live.rows().map((m) => m.person)),
      apart: () => roles?.rows().filter((r) => r.apart).map((r) => ({ id: r.role, name: r.name })) ?? [],
    });
  },
});
