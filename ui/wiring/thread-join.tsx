import type { Key } from "../../client/index.ts";
import { module } from "../compose.tsx";
import { count } from "../item.ts";
import { createThing, createView } from "../live.ts";
import { threadJoin, threadJoinOptions } from "../modules/thread-join.tsx";
import { whoIn } from "../parts/names.ts";
import { threadFor } from "../parts/threads.ts";

/** How many people are listed: the server gives fewer if its own limit is lower. */
const MOST = 1000;

export default module({
  decode: threadJoinOptions.decode,
  about: { label: "Thread members", description: "Who is in a thread, and joining or leaving it.", places: "layout", fields: threadJoinOptions.fields },
  make: (o, app) => {
    const thread = threadFor(app, o.of);
    const { thing } = createThing(app.client, thread);
    const groups = createView<{ of: Key }>(app.client, () => ({ view: "mine", args: { of: "member" } }));
    return threadJoin(o, {
      thread,
      count: () => { const t = thing(); return t?.item === undefined ? undefined : count(t.item, "member"); },
      people: (place) => {
        const members = createView<{ person: Key }>(app.client, () => ({ view: "members", args: { place, count: MOST } }));
        return () => members.rows().map((m) => whoIn(app)(m.person));
      },
      joined: (id) => groups.rows().some((g) => g.of === id),
      join: (id, yes) => app.act(yes ? "join_in" : "leave", { place: id }),
      icon: app.icon,
    });
  },
});
