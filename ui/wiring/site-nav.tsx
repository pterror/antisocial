import { NOBODY } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { under, unseen } from "../modules/notifications.tsx";
import { siteNav, siteNavOptions } from "../modules/site-nav.tsx";
import { noticesOf } from "../parts/notices.ts";

export default module({
  decode: siteNavOptions.decode,
  about: { label: "Site navigation", description: "The site's pages by name, each with its icon, and its main action.", places: "layout", fields: siteNavOptions.fields },
  make: (o, app, of) => {
    const counted = o.items.includes("notifications") && app.me !== NOBODY;
    const told = counted ? noticesOf(app, of) : null;
    const notices = o.of === "posts" ? told?.ofPosts() : told?.all;
    const seen = app.setting("notices.seen");
    const compose = of.lent("compose", app).find((c) => c !== null);
    return siteNav(o, {
      linkTo: (name) => app.links.named(name),
      current: () => app.page,
      act: compose ?? null,
      logo: () => app.logo(),
      badge: (name) => (name === "notifications" && notices !== undefined ? unseen(under(o.counts, notices()), seen.get()) : 0),
      icon: app.icon,
      setting: (key) => app.setting(key),
    });
  },
});
