/** Reading what a thing is, says and counts. Pure functions over the rows the server gives. */
import type { Item, Json, Key, Mark, Row } from "../client/index.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");

/** What it says. */
export const words = (i: Item | undefined): string => text(i?.is?.said?.body);
/** What it's called, if it has a name. */
export const called = (i: Item | undefined): string => text(i?.is?.named?.name);
export const topic = (i: Item | undefined): string => text(i?.is?.channel?.topic) || text(i?.is?.community?.about);

const ms = (iso: string | null | undefined): number => (iso == null ? 0 : Date.parse(iso));
/** When it was written, as its author says, in ms. */
export const when = (i: Item | undefined): number => ms(i?.dated) || ms(i?.made_at);

/** How many said this about it: `liked`, `reaction 👍`, `refers reply`. */
export const count = (i: Item | undefined, what: string): number => {
  const n = i?.counts?.[what];
  return typeof n === "number" ? n : (n?.[0] ?? 0);
};
/** The sum of the values given, for a fact that has some: votes. */
export const total = (i: Item | undefined, what: string): number => {
  const n = i?.counts?.[what];
  return typeof n === "object" ? n[1] : 0;
};
/** What the viewer said about it themselves. */
export const mine = (i: Item | undefined, what: string): readonly Mark[] => i?.mine?.filter((m) => m.what === what) ?? [];
/** What it refers to in this way: `reply`, `quote`, `mention`, `link`. */
export const refers = (i: Item | undefined, how: string): Key[] => i?.refers?.filter((r) => r.how === how).map((r) => r.to) ?? [];

export const styleOf = (i: Item | undefined): string => text(i?.is?.channel?.style);
export const isThread = (i: Item | undefined): boolean => styleOf(i) === "thread";
/** Who a conversation is between, where that's what it is. */
export const between = (i: Item | undefined): Key[] => (Array.isArray(i?.is?.between_us?.people) ? i.is.between_us.people.filter((p): p is string => typeof p === "string") : []);

/** The things shown in it: what was sent with it, a poll's answers. */
export const parts = (i: Item | undefined): readonly Row[] => i?.parts ?? [];

/** The word stylesheets know a thing by (`data-kind`), which owners' own stylesheets use too. */
export function kindOf(i: Item | undefined): string {
  const is = i?.is;
  if (is === undefined) return "message";
  if (is.community !== undefined) return "place.server";
  if (is.channel !== undefined) return isThread(i) ? "place.thread" : "place.channel";
  if (is.between_us !== undefined) return "place.chat";
  if (is.said !== undefined || is.media !== undefined || is.poll !== undefined || is.event !== undefined) return "message";
  return Object.keys(is).find((k) => k !== "named") ?? "being";
}
