import { NOBODY } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { whoToFollow, whoToFollowOptions } from "../modules/who-to-follow.tsx";
import { handleOf } from "../parts/handles.ts";
import { suggested } from "../parts/suggested.ts";

export default module({
  decode: whoToFollowOptions.decode,
  about: { label: "Who to follow", description: "People the viewer doesn't follow yet, each with a button to.", places: "layout", fields: whoToFollowOptions.fields },
  make: (o, app, of) => {
    const follow = of.lent("follow", app)[0];
    return whoToFollow(o, {
      suggest: (count) => (app.me === NOBODY ? Promise.resolve([]) : suggested(app.client, count)),
      who: (id) => app.people.who(id),
      handle: handleOf(app, of),
      follow: (who) => follow?.(who) ?? null,
      person: (id) => app.links.person(id),
    });
  },
});
