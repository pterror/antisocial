import type { Key, Row } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { personActions, personActionsOptions, type Does, type MoreAction } from "../modules/person-actions.tsx";
import { whoIn } from "../parts/names.ts";
import { refusedOf } from "../parts/unheard.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** What can be done with an item from the menu about its author. Read as it's drawn. */
    itemActions: (item: Row) => readonly MoreAction[];
    /** What can be done about the person whose page is shown, from the same menu. */
    personActions: (who: Key) => readonly MoreAction[];
  }
}

export default module({
  decode: personActionsOptions.decode,
  about: { label: "Actions on a person", description: "Muting, blocking or restricting someone: a profile's person, or, inside items, each item's author.", places: "either", fields: personActionsOptions.fields },
  make: (o, app, of) => {
    const refused = refusedOf(app, of);
    const more = of.lent("itemActions", app);
    const personMore = of.lent("personActions", app);
    const FORCE: Record<Does, (who: Key) => boolean> = { mute: refused.muted, restrict: refused.restricted, block: refused.blocked, "block-apart": refused.blocked };
    return personActions(o, {
      me: () => app.me,
      who: whoIn(app),
      shownPerson: () => (app.space.thing === app.me || app.space.item?.is?.community !== undefined ? null : app.space.thing),
      inForce: (does, who) => FORCE[does](who),
      act: (does, who, yes) => (does === "block-apart" ? app.act("block", { who, yes, shared: false }) : app.act(does, { who, yes })),
      more: (item) => more.flatMap((m) => m(item)),
      personMore: (who) => personMore.flatMap((m) => m(who)),
      icon: app.icon,
    });
  },
});
