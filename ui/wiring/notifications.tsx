import { createResource, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { notifications, notificationsOptions } from "../modules/notifications.tsx";
import { whoIn } from "../parts/names.ts";
import { noticesOf } from "../parts/notices.ts";
import { linkInPlace } from "../parts/where.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** A list drawn among the notices, under a tab or above them all, by the name their options give it. */
    noticeList: { name: string; draw: () => JSX.Element };
  }
}

export default module({
  decode: notificationsOptions.decode,
  about: { label: "Notifications", description: "What concerns the viewer, newest first, under tabs: replies, mentions, reactions, and lists other parts bring.", places: "layout", fields: notificationsOptions.fields },
  make: (o, app, of) => {
    const told = noticesOf(app, of);
    const lists = of.lent("noticeList", app);
    const find = linkInPlace(app, of);
    return notifications(o, {
      notices: o.of === "posts" ? told.ofPosts() : told.all,
      ready: told.ready,
      item: told.item,
      seen: app.setting("notices.seen"),
      who: whoIn(app),
      drawItem: app.drawItem,
      linkTo: (thing: Key) => {
        if (o.of === "posts") return () => app.links.focus(thing);
        const [link] = createResource(() => find(thing));
        return () => link() ?? null;
      },
      person: (id) => app.links.person(id),
      lists: (name) => lists.find((l) => l.name === name)?.draw ?? null,
      icon: app.icon,
    });
  },
});
