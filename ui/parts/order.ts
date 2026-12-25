/** Orders of a list other than the one it comes in, which is newest first. */
import type { Row } from "../../client/index.ts";
import { total } from "../item.ts";

/** A row's place in an order the server keeps too (`ranked`), worked out as it does (`score_top`, `score_hot` in `db/`): the highest is first. */
export const SCORES = {
  top: (r: Row): number => total(r.item, "vote"),
  hot: (r: Row): number => {
    const votes = total(r.item, "vote");
    return Math.sign(votes) * Math.log10(Math.max(Math.abs(votes), 1)) + Date.parse(r.item?.made_at ?? "") / 45_000_000;
  },
} as const satisfies Record<string, (row: Row) => number>;

export type Order = "newest" | "oldest" | "hot" | "top" | "active";

/** `rows`, newest first, in another order. `active`: when something last happened in one, in ms. */
export function sorted(rows: readonly Row[], by: Order, active: (row: Row) => number): readonly Row[] {
  if (by === "newest") return rows;
  if (by === "oldest") return rows.toReversed();
  const key = by === "active" ? active : SCORES[by];
  return rows.map((r) => [key(r), r] as const).sort((a, b) => b[0] - a[0]).map(([, r]) => r);
}
