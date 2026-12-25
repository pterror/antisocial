/** The people the viewer knows: friends, those they've talked to, and those they share a community with. */
import { createMemo, mapArray, type Accessor } from "solid-js";
import type { Key } from "../../client/index.ts";
import type { App, Of } from "../compose.tsx";
import { createView } from "../live.ts";
import type { Shown } from "../people.ts";
import { myCommunities, myTalks } from "./places.ts";

/** Asked for where somebody is being picked, and only while they are: it reads every community's people. */
export function createKnown(app: App, of: Of): Accessor<readonly Shown[]> {
  const friends = createView<{ who: Key }>(app.client, () => ({ view: "mine", args: { of: "approved" } }));
  const mine = myCommunities(app, of);
  const talks = myTalks(app, of);
  const members = mapArray(() => mine().map((p) => p.place), (place) => createView<{ person: Key }>(app.client, () => ({ view: "members", args: { place, count: 200 } })));
  return createMemo(() => {
    const ids = new Set([...friends.rows().map((r) => r.who), ...talks().flatMap((p) => p.people?.map((x) => x.person) ?? []), ...members().flatMap((m) => m.rows().map((r) => r.person))]);
    ids.delete(app.me);
    return [...ids].map((p) => app.people.who(p)).sort((a, b) => a.name.localeCompare(b.name));
  });
}
