/** The icon a place is marked by wherever it's named, as the space's channel list marks it. */
import type { Row } from "../../client/index.ts";
import type { App, Of } from "../compose.tsx";
import { styleOf } from "../item.ts";

declare module "../compose.tsx" {
  interface Loans {
    /** The icon for a channel of a style. */
    mark: (style: string) => string;
  }
}

/** None where the space has no list, or for a conversation. */
export const markOf = (app: App, of: Of) => (place: Row): string | null =>
  place.item?.is?.channel === undefined || app.space.item?.is?.community === undefined ? null : (of.lent("mark", app)[0]?.(styleOf(place.item)) ?? null);
