import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView, loadedOf } from "../live.ts";
import { InvitesPage, spaceInvitesOptions, type Invitation } from "../modules/space-invites.tsx";
import { mayHere } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";
import "../parts/sections.ts";

/** As `invites` has it. */
interface InviteRow {
  code: string;
  actor: Key;
  until: string | null;
  used: number;
  uses_left: number | null;
  state: "open" | "paused" | "over" | "used up";
}

const shown = (r: InviteRow): Invitation => ({ code: r.code, by: r.actor, until: r.until === null ? null : Date.parse(r.until), used: r.used, most: r.uses_left === null ? null : r.used + r.uses_left });

export default module({
  decode: spaceInvitesOptions.decode,
  about: { label: "Invites", description: "The space's invitations, listed, ended and paused in its settings.", places: "layout", fields: spaceInvitesOptions.fields },
  lends: {
    spaceSection: (o, app, of) => {
      const may = mayHere(app, of);
      const draw = () => {
        const place = () => app.space.thing;
        const invites = createView<InviteRow>(app.client, () => ({ view: "invites", args: { place: place() } }));
        const paused = createView<{ until: string | null }>(app.client, () => ({ view: "facts", args: { thing: place(), fact: "invites_paused" } }));
        return (
          <InvitesPage
            o={o}
            n={{
              invites: () => loadedOf(invites, () => invites.rows().filter((r) => r.state === "open" || r.state === "paused").map(shown)),
              who: whoIn(app),
              end: (code) => app.act("end_invite", { code }),
              paused: () => {
                const p = paused.rows()[0];
                const until = p?.until == null ? null : Date.parse(p.until);
                return p === undefined || (until !== null && until <= Date.now()) ? undefined : { until };
              },
              pause: (until) => app.act("pause_invites", { place: place(), yes: until !== undefined, ...(until === undefined ? {} : { until: new Date(until).toISOString() }) }),
              now: Date.now,
              icon: app.icon,
            }}
          />
        );
      };
      return () => (may("moderate") ? { label: o.title, draw } : null);
    },
  },
  make: () => ({}),
});
