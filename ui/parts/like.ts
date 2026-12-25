/** Liking an item other than by its reactions: by a key, by pressing its picture twice. */
import type { Row } from "../../client/index.ts";
import type { App, Of } from "../compose.tsx";

/** Says of an item what the composition's reactions say first, unless it's said already; null where it has none. */
export function likeIn(app: App, of: Of): ((row: Row) => void) | null {
  const reacting = of.lent("reacting", app)[0];
  if (reacting === undefined) return null;
  const says = reacting.values[0] ?? "1";
  return (row) => { if (!reacting.has(row, says)) reacting.toggle(row, says); };
}
