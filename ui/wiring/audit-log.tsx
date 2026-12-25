import { createMemo, mapArray } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { called } from "../item.ts";
import { createThing, createView, loadedOf } from "../live.ts";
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
  /** What it was done in: the space, or a channel or thread of it. */
  place: Key;
  thing_name: string | null;
  why: string | null;
  other_name: string | null;
  /** Who had made it, where it was removed. */
  whose: Key | null;
  at: string;
}

/** How many of the newest are asked for. */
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
        const space = createView<DeedRow>(app.client, () => ({ view: "deeds", args: { place: app.space.thing, count: NEWEST } }));
        // Those in its channels and their threads come with it; a thread isn't among the channels, so it's asked what it's called.
        const threads = createMemo(() => [...new Set(space.rows().map((r) => r.place).filter((p) => p !== app.space.thing && channels.row(p) === undefined))], [], { equals: (a, b) => a.join() === b.join() });
        const each = mapArray(threads, (place) => [place, createThing(app.client, () => place)] as const);
        const others = createMemo(() => new Map(each()));
        const nameOf = (place: Key) => called((channels.row(place) ?? others().get(place)?.thing())?.item);
        const drawn = new WeakMap<DeedRow, Deed>();
        // The same object for the same deed, so its entry stays the same element.
        const deed = (r: DeedRow): Deed => {
          let d = drawn.get(r);
          const on = r.place !== app.space.thing ? "channel" : r.thing === app.space.thing ? "space" : "thing";
          if (d === undefined) drawn.set(r, (d = { id: String(r.id), at: Date.parse(r.at), get by() { return who(r.who); }, did: r.did, thing: r.thing, name: r.thing_name ?? "", own: r.whose === r.who, on, get channel() { return on === "channel" ? nameOf(r.place) : ""; }, why: r.why ?? "", other: r.other_name ?? "" }));
          return d;
        };
        const all = createMemo(() => space.rows().map(deed));
        return <AuditLogPage o={o} n={{ deeds: () => loadedOf(space, all) }} />;
      };
      return () => (may("moderate") ? { label: o.title, draw } : null);
    },
  },
  make: () => ({}),
});
