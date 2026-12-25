import { readyValue } from "../../public/space/read.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { filesOf } from "../modules/attachments.tsx";
import { profile, profileOptions, tabKey } from "../modules/profile.tsx";
import { isPerson } from "../parts/chain.ts";
import { FIRST } from "../parts/feeds.ts";
import { createProfile } from "../parts/profiles.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** Opens editing how the viewer is known. */
    editProfile: () => void;
    /** How many posts are on the page shown, by whoever shows only some of them; null while that isn't known. */
    counted: () => { n: number; more: boolean } | null;
  }
}

const MEDIA = tabKey("Media");

export default module({
  decode: profileOptions.decode,
  about: { label: "Profile", description: "The person whose page is shown: their pictures, names, bio and counts, over their posts.", places: "layout", fields: profileOptions.fields },
  lends: {
    among: (_o, app) => () => (app.tab.get() === MEDIA ? (row) => filesOf(row).some((f) => f.type.startsWith("image/") || f.type.startsWith("video/")) : null),
  },
  make: (o, app, of) => {
    const shown = () => (isPerson(app.space.item) ? app.space.thing : null);
    const person = createProfile(app.client, shown);
    // The same the feed under it opens. There's no count of what's in a place, so past these it's only "more".
    const posts = createView(app.client, () => { const place = shown(); return place === null ? null : { view: "place", args: { place, count: FIRST } }; });
    return profile(o, {
      me: () => app.me,
      profile: () => readyValue(person()),
      joined: () => { const at = app.space.item?.made_at; return at === undefined ? null : Date.parse(at); },
      posts: of.lent("counted", app)[0] ?? (() => (posts.ready() && posts.refused() === null ? { n: posts.rows().filter((r) => r.quiet !== true).length, more: posts.ids().length >= FIRST } : null)),
      follow: of.lent("follow", app)[0] ?? null,
      tab: app.tab,
      edit: of.lent("editProfile", app)[0] ?? null,
      back: () => app.links.named("home"),
      icon: app.icon,
    });
  },
});
