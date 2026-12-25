/** Orders of a list other than the one it comes in, which is newest first. */
import type { Row } from "../../client/index.ts";
import { total, when } from "../item.ts";

export type Order = "newest" | "oldest" | "hot" | "top" | "active";

/** `rows`, newest first, in another order. `active`: when something last happened in one, in ms. */
export function sorted(rows: readonly Row[], by: Order, active: (row: Row) => number, now: number): readonly Row[] {
  if (by === "newest") return rows;
  if (by === "oldest") return rows.toReversed();
  // Votes decayed by age, so newer ones with some votes are above old ones with a few more.
  const hot = (r: Row) => (total(r.item, "vote") + 1) / Math.pow((now - when(r.item)) / 3_600_000 + 2, 1.5);
  const key = by === "top" ? (r: Row) => total(r.item, "vote") : by === "active" ? active : hot;
  return rows.map((r) => [key(r), r] as const).sort((a, b) => b[0] - a[0]).map(([, r]) => r);
}
