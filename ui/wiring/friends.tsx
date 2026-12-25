import { createMemo } from "solid-js";
import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { createView } from "../live.ts";
import { friends, friendsOptions } from "../modules/friends.tsx";
import { handleOf } from "../parts/handles.ts";
import { talkTo } from "../parts/talk.ts";

export default module({
  decode: friendsOptions.decode,
  about: { label: "Friends", description: "The viewer's friends and requests, and adding one, where no conversation is open.", places: "layout", fields: friendsOptions.fields },
  make: (o, app, of) => {
    const mine = createView<{ who: Key }>(app.client, () => ({ view: "mine", args: { of: "approved" } }));
    const theirs = createView<{ person: Key }>(app.client, () => ({ view: "mine", args: { of: "approved_me" } }));
    // Those the viewer ignored are left out of these.
    const asking = createView<{ what: string; person: Key }>(app.client, () => ({ view: "requests" }));
    const let_ = createMemo(() => new Set(mine.rows().map((r) => r.who)));
    const letMe = createMemo(() => new Set(theirs.rows().map((r) => r.person)));
    const approve = (who: Key, yes = true) => app.act("approve", { person: who, yes });
    return friends(o, {
      friends: createMemo(() => [...let_()].filter((p) => letMe().has(p))),
      incoming: createMemo(() => asking.rows().filter((r) => r.what === "friend" && !let_().has(r.person)).map((r) => r.person)),
      outgoing: createMemo(() => [...let_()].filter((p) => !letMe().has(p))),
      who: (id) => app.people.who(id),
      handle: (id) => handleOf(app, of)(id).slice(1),
      placeOpen: () => app.shown !== null,
      add: approve,
      ignore: (who) => app.act("ignore", { who }),
      cancel: (who) => approve(who, false),
      // Their half is theirs to take back, and would be a request again.
      remove: async (who) => { const out = await approve(who, false); return out.ok ? app.act("ignore", { who }) : out; },
      message: talkTo(app),
      find: async (handle) => {
        const found = await app.client.once("find", { start: handle });
        const row = found.ok ? found.rows.find((r) => r.handle === handle && r.thing !== app.me) : undefined;
        return typeof row?.thing === "string" ? { id: row.thing, name: typeof row.name === "string" ? row.name : handle } : null;
      },
      icon: app.icon,
    });
  },
});
