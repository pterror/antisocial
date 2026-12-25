import { createMemo, mapArray } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { called } from "../item.ts";
import { createView, loadedOf } from "../live.ts";
import { AuditLogPage, auditLogOptions, type Deed } from "../modules/audit-log.tsx";
import { mayHere } from "../parts/may.ts";
import { whoIn } from "../parts/names.ts";
import { channelsHere } from "../parts/places.ts";
import "../parts/sections.ts";

/** As `deeds` has it. */
interface DeedRow {
  id: number;
  who: Key;
  did: string;
  thing: Key | null;
  thing_name: string | null;
  why: string | null;
  other_name: string | null;
  at: string;
}

/** How many of the newest are asked for of each place. */
const NEWEST = 200;

export default module({
  decode: auditLogOptions.decode,
  about: { label: "Audit log", description: "What was done in the space by those who keep order, in its settings, for them.", places: "layout", fields: auditLogOptions.fields },
  lends: {
    spaceSection: (o, app, of) => {
      const may = mayHere(app, of);
      const channels = channelsHere(app, of);
      const draw = () => {
        const who = whoIn(app);
        const deedsIn = (place: Key) => createView<DeedRow>(app.client, () => ({ view: "deeds", args: { place, count: NEWEST } }));
        const drawn = new WeakMap<DeedRow, Deed>();
        // The same object for the same deed, so its entry stays the same element.
        const deed = (r: DeedRow, on: Deed["on"], channel: () => string): Deed => {
          let d = drawn.get(r);
          if (d === undefined) drawn.set(r, (d = { id: String(r.id), at: Date.parse(r.at), get by() { return who(r.who); }, did: r.did, thing: r.thing, name: r.thing_name ?? "", on, get channel() { return channel(); }, why: r.why ?? "", other: r.other_name ?? "" }));
          return d;
        };
        const space = deedsIn(app.space.thing);
        // A place's deeds are its own only, and what's pinned is pinned in a channel.
        const inside = mapArray(() => channels.rows().map((c) => c.thing), (place) => {
          const view = deedsIn(place);
          return () => view.rows().map((r) => deed(r, "channel", () => called(channels.row(place)?.item)));
        });
        const all = createMemo(() => [...space.rows().map((r) => deed(r, r.thing === app.space.thing ? "space" : "thing", () => "")), ...inside().flatMap((d) => d())].sort((a, b) => Number(b.id) - Number(a.id)));
        return <AuditLogPage o={o} n={{ deeds: () => loadedOf(space, all) }} />;
      };
      return () => (may("moderate") ? { label: o.title, draw } : null);
    },
  },
  make: () => ({}),
});
