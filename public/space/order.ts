/** Orders of items by time, by votes, or by the latest thing said in them. */
import { marked, messages, when, type Thing } from "../things.ts";

export type Order = "newest" | "oldest" | "hot" | "top" | "active";

/** When anything was last said in an item, as far as its view holds: its newest message's time, as the message says it was written, else its own. */
export const activity = (t: Thing): number => {
  const m = messages(t);
  return m.length === 0 ? when(t) : Math.max(...m.map(when));
};

const score = (t: Thing): number => marked(t, "vote").sum;

/** Score decayed by age, so newer posts with some votes rise above old ones with a few more. */
function hot(t: Thing): number {
  const hours = (Date.now() - when(t)) / 3_600_000;
  return (score(t) + 1) / Math.pow(hours + 2, 1.5);
}

export function sorted(list: Thing[], by: Order): Thing[] {
  const key = by === "newest" || by === "oldest" ? when : by === "top" ? score : by === "active" ? activity : hot;
  const out = [...list].sort((a, b) => key(b) - key(a));
  return by === "oldest" ? out.reverse() : out;
}
