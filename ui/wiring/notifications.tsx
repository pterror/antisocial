import { createMemo, createResource, type JSX } from "solid-js";
import { mediaPath } from "../../client/files.ts";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { filesOf } from "../modules/attachments.tsx";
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
    const notices = o.of === "posts" ? told.ofPosts() : told.all;
    const pictured = createMemo<readonly Key[]>(() => (o.pictures ? [...new Set(notices().flatMap((x) => (x.about === app.me ? [] : [x.about])))].sort() : []), [], { equals: (a, b) => a.join() === b.join() });
    const about = createView(app.client, () => (pictured().length === 0 ? null : { view: "thing", args: { things: [...pictured()] } }), { hold: true });
    return notifications(o, {
      notices,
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
      follow: of.lent("follow", app)[0] ?? null,
      picture: (thing) => {
        const row = about.row(thing);
        const file = row === undefined ? undefined : filesOf(row).find((f) => f.type.startsWith("image/") || f.poster !== null);
        return file === undefined ? null : mediaPath(file.type.startsWith("image/") ? file.id : (file.poster ?? file.id));
      },
      icon: app.icon,
    });
  },
});
