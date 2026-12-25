/** Where on the site something is, for things that come without their place. */
import type { Key } from "../../client/index.ts";
import type { App, Of } from "../compose.tsx";
import { channelsOfAll, myTalks } from "./places.ts";

/** How far up it looks: a message, in a thread, about a message, in a channel. */
const DEEP = 4;

/** The address of a thing in the channel or conversation it's in, or null if that's none of the viewer's. */
export const linkInPlace = (app: App, of: Of) => {
  const channels = channelsOfAll(app, of);
  const talks = myTalks(app, of);
  const spaceOf = (place: Key): Key | null => {
    if (talks().some((t) => t.place === place)) return app.me;
    for (const [space, inside] of channels()) if (inside.some((c) => c.thing === place)) return space;
    return null;
  };
  return async (thing: Key): Promise<string | null> => {
    /** The place the thing itself is in, which may be a thread of a channel. */
    let shown: Key | null = null;
    let at = thing;
    for (let i = 0; i < DEEP; i++) {
      const r = await app.client.once("backlinks", { thing: at });
      const places = r.ok ? r.rows.flatMap((x) => (x.how === "in" && typeof x.thing === "string" ? [x.thing] : [])) : [];
      const known = places.find((p) => spaceOf(p) !== null);
      const up = known ?? places[0];
      if (up === undefined) return null;
      shown ??= up;
      if (known !== undefined) return app.links.at(spaceOf(known) ?? app.me, shown, thing);
      at = up;
    }
    return null;
  };
};
