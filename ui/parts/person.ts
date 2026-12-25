/** Showing somebody: whatever the composition has for it (a card), else their page, where the site has those. */
import type { Key } from "../../client/index.ts";
import type { From } from "../../public/space/surface.tsx";
import type { App, Of } from "../compose.tsx";

declare module "../compose.tsx" {
  interface Loans {
    /** Shows a person, from where they were pressed. */
    person: (id: Key, from: From | null) => void;
  }
}

export const showPerson = (app: App, of: Of) => (id: Key, from: From | null): void => {
  const show = of.lent("person", app)[0];
  if (show !== undefined) {
    show(id, from);
    return;
  }
  const page = app.links.person(id);
  if (page !== null) app.go(page);
};
