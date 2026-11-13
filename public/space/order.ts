/** Orders of items by time or by votes. */
import { marked, when, type Thing } from "../things.ts";

export type Order = "newest" | "oldest" | "hot" | "top";

const score = (t: Thing): number => marked(t, "vote").sum;

/** Score decayed by age, so newer posts with some votes rise above old ones with a few more. */
function hot(t: Thing): number {
  const hours = (Date.now() - when(t)) / 3_600_000;
  return (score(t) + 1) / Math.pow(hours + 2, 1.5);
}

export function sorted(list: Thing[], by: Order): Thing[] {
  const key = by === "newest" || by === "oldest" ? when : by === "top" ? score : hot;
  const out = [...list].sort((a, b) => key(b) - key(a));
  return by === "oldest" ? out.reverse() : out;
}
