import { createMemo, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { channelIcon, channels, channelsCommands, channelsOptions, type Channel } from "../modules/channels.tsx";
import { createKnown } from "../parts/known.ts";
import { called, picturedBy, styleOf } from "../item.ts";
import { channelsHere, itemOf, myTalks, type MyPlace } from "../parts/places.ts";
import { pictureOf } from "../people.ts";
import { reading } from "../parts/unread.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Opens making a channel in the space, from the list of that name; null where the viewer may not. */
    addChannel: () => ((list: string) => void) | null;
    /** Drawn under each channel in the list. */
    underChannel: (channel: Key) => JSX.Element;
    /** The channels the viewer chose not to see; the one shown is listed anyway. */
    hiddenChannels: () => ReadonlySet<Key>;
  }
}

const NONE = { n: 0, mentions: 0 };

export default module({
  decode: channelsOptions.decode,
  about: { label: "Channel list", description: "The channels of the space, or every conversation the viewer has; choosing one shows it.", places: "layout", fields: channelsOptions.fields },
  commands: channelsCommands,
  lends: { mark: (o) => (style) => channelIcon(o, style) },
  make: (o, app, of) => {
    const read = reading(app, of);
    const shown = () => app.shown?.thing ?? null;
    const drawn = new WeakMap<object, Channel>();
    const kept = (row: object, make: () => Channel): Channel => {
      let c = drawn.get(row);
      if (c === undefined) drawn.set(row, (c = make()));
      return c;
    };
    const inner = (c: Row) => kept(c, () => ({ id: c.thing, get name() { return called(c.item); }, kind: "place.channel", get icon() { return channelIcon(o, styleOf(c.item)); }, picture: null }));
    const talk = (p: MyPlace) => kept(p, () => ({
      id: p.place,
      get name() { return p.name ?? (p.people === null || p.people.length === 0 ? "Just you" : p.people.map((x) => app.people.who(x.person).name).join(", ")); },
      kind: "place.chat",
      icon: null,
      get picture() { const [one] = p.people ?? []; return p.people?.length === 1 && one !== undefined ? app.people.who(one.person).picture : pictureOf(picturedBy(item(p.place), "icon")); },
    }));
    const here = o.of === "space" ? channelsHere(app, of) : null;
    const mine = o.of === "talks" ? myTalks(app, of) : null;
    const item = itemOf(app, of);
    const hidden = of.lent("hiddenChannels", app);
    const list = createMemo(() => [
      ...(here?.rows().filter((c) => c.thing === shown() || !hidden.some((h) => h().has(c.thing))).map(inner) ?? []),
      ...(mine?.().map(talk) ?? []),
    ]);
    const add = of.lent("addChannel", app)[0];
    return channels(o, {
      list,
      provide: app.provide,
      go: app.go,
      shown,
      linkTo: (id) => app.links.sub(id),
      icon: app.icon,
      unread: (id) => read.of(id) ?? NONE,
      under: of.lent("underChannel", app)[0] ?? null,
      add: () => { const open = o.of === "space" ? (add?.() ?? null) : null; return open === null ? null : () => { open(o.label); }; },
      known: () => createKnown(app, of),
      start: (people) => (people.length === 1 ? app.act("converse", { with: [...people] }) : app.act("start_group", { name: [app.me, ...people].map((p) => app.people.who(p).name).join(", "), people: [...people] })),
    });
  },
});
