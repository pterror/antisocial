import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createChannel, createChannelOptions, type ChannelType } from "../modules/create-channel.tsx";
import { mayHere } from "../parts/may.ts";
import { rolesHere } from "../parts/roles.ts";
import { opener, openFor } from "../parts/surfaces.ts";

const CREATE = "create-channel";

export default module({
  decode: createChannelOptions.decode,
  about: { label: "Create channel", description: "Making a channel in the space, of one of the types offered here.", places: "layout", fields: createChannelOptions.fields },
  lends: {
    addChannel: (_o, app, of) => {
      const may = mayHere(app, of);
      return () => (may("add") ? (list) => { opener(app, CREATE)(list); } : null);
    },
  },
  make: (o, app, of) => {
    const may = mayHere(app, of);
    const roles = rolesHere(app, of);
    const keepers = () => roles.rows().filter((r) => r.acts.includes("moderate") || r.acts.includes("manage")).map((r) => r.role);
    const make = async (type: ChannelType, name: string, hidden: boolean) => {
      const place = app.space.thing;
      if (!hidden && !type.kept) return app.act("create_channel", { place, name, style: type.style });
      // For the first of them from the start, so nobody else sees it even for a moment.
      const [only = app.me, ...more] = keepers();
      const made = await app.act("create_channel", { place, name, style: type.style, only, seen: !hidden });
      if (!made.ok || made.thing == null) return made;
      const thing: Key = made.thing;
      const outs = await Promise.all(more.map((role) => app.act("allow", { thing, act: "enter", stand: "member", who: role })));
      const failed = outs.find((r) => !r.ok);
      return failed === undefined ? made : { ok: false as const, reason: `The channel was made, but not opened to everyone who should be in it: ${failed.reason}` };
    };
    return createChannel(o, {
      opened: () => { const at = openFor(app, CREATE); return at === null ? null : { list: at.id }; },
      make,
      // Whoever doesn't keep order would make it for those who do, and not be let in themselves.
      mayKeep: () => may("moderate"),
      close: () => { app.open.set(null); },
      goTo: (channel) => { app.go(app.links.sub(channel)); },
      icon: app.icon,
    });
  },
});
