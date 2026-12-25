/** What the viewer hears about in a place, as levels over the reasons there are to be told of something. */
import type { Json, Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { shared } from "../compose.tsx";
import { createView } from "../live.ts";

export const HEARS = ["everything", "mentions", "nothing"] as const;
export type Hears = (typeof HEARS)[number];

/** Why somebody is told of something, and whether they want to be. `*` is every reason that isn't there itself; `in` is being told of all that's said there, which is only so if asked for. */
type Reasons = Readonly<Record<string, boolean>>;
const LEVELS: Readonly<Record<Hears, Reasons>> = {
  everything: { "*": true, in: true },
  // A call is a mention of a group they're in: everyone, a role.
  mentions: { "*": false, mention: true, reply: true, call: true },
  nothing: { "*": false },
};

export interface Hearing {
  /** What they chose in a place; null for nothing, or for something no level is. */
  level: (place: Key) => Hears | null;
  /** Null takes the choice back. */
  hear: (place: Key, level: Hears | null) => Promise<Answered>;
}

export const hearing = shared((app): Hearing => {
  const view = createView<{ place: Key; why: string; yes: boolean; until: Json }>(app.client, () => ({ view: "mine", args: { of: "hears" } }));
  const reasons = (place: Key): Reasons => Object.fromEntries(view.rows().filter((r) => r.place === place).map((r) => [r.why, r.yes]));
  return {
    level: (place) => {
      const now = reasons(place);
      return HEARS.find((h) => { const want = LEVELS[h]; return Object.keys(now).length === Object.keys(want).length && Object.entries(want).every(([why, yes]) => now[why] === yes); }) ?? null;
    },
    hear: async (place, level) => {
      const now = reasons(place);
      const want = level === null ? {} : LEVELS[level];
      const all = [...new Set([...Object.keys(now), ...Object.keys(want)])].filter((why) => now[why] !== want[why]);
      const done = await Promise.all(all.map((why) => app.act("hear", { place, why, yes: want[why] ?? null })));
      return done.find((d) => !d.ok) ?? { ok: true };
    },
  };
});
