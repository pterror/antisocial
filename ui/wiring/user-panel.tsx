import { module, none } from "../compose.tsx";
import { userPanel } from "../modules/user-panel.tsx";
import { chosenStatus, createAround } from "../parts/around.ts";
import { handleOf } from "../parts/handles.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Opens the viewer's own settings. */
    userSettings: () => void;
  }
}

export default module({
  decode: none,
  about: { label: "User panel", description: "The viewer at the foot of a column: picture, names, and their settings.", places: "layout", fields: {} },
  make: (_o, app, of) => {
    const choices = of.lent("statuses", app)[0];
    const seen = createAround(app, of, () => [app.me]);
    const chosen = chosenStatus(app, of);
    return userPanel({
      me: () => app.people.who(app.me),
      handle: () => handleOf(app, of)(app.me),
      settings: of.lent("userSettings", app)[0] ?? null,
      // What they chose, unless they're seen as idle, which nobody chooses by being away.
      status: choices === undefined ? null : { shown: () => (chosen.get() === "invisible" ? "offline" : seen?.(app.me) === "idle" ? "idle" : chosen.get()), chosen: chosen.get, choices, choose: (s) => chosen.set(s) },
      icon: app.icon,
    });
  },
});
