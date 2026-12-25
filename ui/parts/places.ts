/** The places there are for the viewer: those they're in, and those in the space. */
import { createMemo, mapArray, type Accessor } from "solid-js";
import type { Item, Key, Row } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { createView, type Live } from "../live.ts";

/** A place the viewer is in, as `my_places` has it. */
export interface MyPlace {
  place: Key;
  name: string | null;
  kinds: readonly string[];
  /** Who else is in one without a name, the first ten. */
  people: readonly { person: Key; name: string }[] | null;
  since: string;
}

const sameKeys = { equals: (a: readonly Key[], b: readonly Key[]) => a.join() === b.join() };

const places = shared((app): Live<MyPlace> => createView<MyPlace>(app.client, () => ({ view: "my_places" })));
const items = shared((app, of): Live<Row> => {
  const mine = places(app, of);
  const ids = createMemo(() => mine.rows().map((p) => p.place).sort(), [], sameKeys);
  return createView(app.client, () => (ids().length === 0 ? null : { view: "thing", args: { things: ids() } }), { hold: true });
});

/** What a place the viewer is in is, once that's known. */
export const itemOf = shared((app, of) => {
  const all = items(app, of);
  return (place: Key): Item | undefined => all.row(place)?.item;
});

/** The communities the viewer is in. */
export const myCommunities = shared((app, of): Accessor<readonly MyPlace[]> => {
  const mine = places(app, of);
  return createMemo(() => mine.rows().filter((p) => p.kinds.includes("community")));
});

/** The viewer's conversations: with one person, or a group. Being in a thread is being in a channel too, but nobody's conversation. */
export const myTalks = shared((app, of): Accessor<readonly MyPlace[]> => {
  const mine = places(app, of);
  const item = itemOf(app, of);
  return createMemo(() => mine.rows().filter((p) => p.kinds.includes("between_us") || item(p.place)?.is?.channel?.style === "group"));
});

/** The channels of the space, in its own order. */
export const channelsHere = shared((app): Live<Row> => createView(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "holds", args: { place: app.space.thing } })));

/** The channels of each community the viewer is in, by the community. */
export const channelsOfAll = shared((app, of): Accessor<ReadonlyMap<Key, readonly Row[]>> => {
  const mine = myCommunities(app, of);
  const each = mapArray(createMemo(() => mine().map((p) => p.place), [], sameKeys), (place) => {
    const inside = createView(app.client, () => ({ view: "holds", args: { place } }));
    return () => [place, inside.rows()] as const;
  });
  return createMemo(() => new Map(each().map((e) => e())));
});
