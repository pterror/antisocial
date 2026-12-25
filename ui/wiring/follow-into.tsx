import { createMemo } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { called, styleOf } from "../item.ts";
import { createView } from "../live.ts";
import { followInto, followIntoOptions, type Followed } from "../modules/follow-into.tsx";
import { createMay } from "../parts/may.ts";
import { channelsOfAll, myCommunities } from "../parts/places.ts";
import { openFor, opener } from "../parts/surfaces.ts";

/** A rule as `whenevers` has it. */
interface Rule {
  id: number;
  person: Key;
  what: string;
  act: string;
  args: Readonly<Record<string, Json>>;
}

export default module({
  decode: followIntoOptions.decode,
  about: { label: "Follow a channel", description: "On an announcement channel, gets what it publishes in a channel of the viewer's.", places: "layout", fields: followIntoOptions.fields },
  make: (o, app, of) => {
    const mine = myCommunities(app, of);
    const channels = channelsOfAll(app, of);
    const shown = () => app.shown?.thing ?? null;
    return followInto(o, {
      me: app.me,
      shown: () => (app.shown === null ? null : { id: app.shown.thing, name: called(app.shown.item), style: styleOf(app.shown.item) }),
      spaces: () => mine().map((p) => ({ id: p.place, name: p.name ?? "" })),
      choose: (space) => {
        const rules = createView<Rule>(app.client, () => { const place = shown(); return place === null ? null : { view: "whenevers", args: { place } }; });
        const here = createMay(app, shown, ["rule"]);
        // Whoever says the rules of a community manages its channels.
        const there = createMay(app, space, ["rule"]);
        const all = createMemo((): ReadonlyMap<Key, { name: string; space: string }> => new Map(mine().flatMap((p) => (channels().get(p.place) ?? []).map((c: Row) => [c.thing, { name: called(c.item), space: p.name ?? "" }] as const))));
        return {
          places: () => { const s = space(); return s === null ? null : there("rule") ? (channels().get(s) ?? []).filter((c) => c.thing !== shown()).map((c) => ({ id: c.thing, name: called(c.item) })) : []; },
          followed: () => rules.rows().flatMap((r): Followed[] => (r.what === "published" && r.act === "forward" && typeof r.args.place === "string" ? [{ id: r.id, person: r.person, into: r.args.place }] : [])),
          all: () => here("rule"),
          about: (p) => all().get(p) ?? { name: "a channel", space: "" },
        };
      },
      follow: (into) => app.act("when_then", { place: shown(), what: "published", act: "forward", args: { thing: "$thing", place: into } }),
      stop: (f) => app.act("no_when", { id: f.id }),
      isOpen: () => openFor(app, "follow-into") !== null,
      open: () => { opener(app, "follow-into")(shown() ?? ""); },
      close: () => { app.open.set(null); },
      icon: app.icon,
    });
  },
});
