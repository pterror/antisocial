import { createMemo } from "solid-js";
import { module, none, type Loans } from "../compose.tsx";
import { called } from "../item.ts";
import { spaceMenu } from "../modules/space-menu.tsx";

/** Opens something over the space; null while the viewer may not. */
type Opens = () => (() => void) | null;

declare module "../compose.tsx" {
  interface Loans {
    spaceSettings: Opens;
    invitePeople: Opens;
    removePeople: Opens;
    /** The viewer's own profile in the space. */
    spaceProfile: Opens;
  }
}

const ENTRIES = [
  { lends: "spaceSettings", what: "settings", label: "Server settings", icon: "settings" },
  { lends: "invitePeople", what: "invite", label: "Invite people", icon: "user-plus" },
  { lends: "removePeople", what: "remove-people", label: "Remove people", icon: "members" },
  { lends: "spaceProfile", what: "profile", label: "Edit your profile here", icon: "settings" },
  { lends: "addChannel", what: "create-channel", label: "Create Channel", icon: "add" },
] as const satisfies readonly { lends: keyof Loans; what: string; label: string; icon: string }[];

export default module({
  decode: none,
  about: { label: "Space menu", description: "The space's name, opening its settings, invitations, and what else the viewer may do with it.", places: "layout", fields: {} },
  make: (_o, app, of) => {
    const lent = ENTRIES.map((e) => ({ ...e, opens: of.lent(e.lends, app)[0] }));
    return spaceMenu({
      name: () => called(app.space.item),
      entries: createMemo(() => lent.flatMap((e) => { const run = e.opens?.() ?? null; return run === null ? [] : [{ ...e, run: () => { run(""); } }]; })),
      icon: app.icon,
    });
  },
});
