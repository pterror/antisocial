/** The places there are for the viewer: those they're in, and those in the space. */
import { createMemo, mapArray, type Accessor } from "solid-js";
import type { Key } from "../../client/index.ts";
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

/** A place in another, as `holds` has it. */
export interface Inner {
  thing: Key;
  name: string | null;
  topic: string | null;
  style: string | null;
  rank: string | null;
}

export const myPlaces = shared((app): Live<MyPlace> => createView<MyPlace>(app.client, () => ({ view: "my_places" })));

export const isCommunity = (p: MyPlace): boolean => p.kinds.includes("community");
/** The viewer's conversations: with one person, or a group. */
export const isTalk = (p: MyPlace): boolean => !isCommunity(p) && (p.kinds.includes("between_us") || p.kinds.includes("channel"));

/** The channels of the space, in its own order. */
export const channelsHere = shared((app): Live<Inner> => createView<Inner>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "holds", args: { place: app.space.thing } })));

/** The channels of each community the viewer is in, by the community. */
export const channelsOfAll = shared((app, of): Accessor<ReadonlyMap<Key, readonly Inner[]>> => {
  const mine = myPlaces(app, of);
  const each = mapArray(createMemo(() => mine.rows().filter(isCommunity).map((p) => p.place), [], { equals: (a, b) => a.join() === b.join() }), (place) => {
    const inside = createView<Inner>(app.client, () => ({ view: "holds", args: { place } }));
    return () => [place, inside.rows()] as const;
  });
  return createMemo(() => new Map(each().map((e) => e())));
});
