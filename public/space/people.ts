/** Naming spaces by who is in them. */
import { beingsIn, titleOf, type Thing } from "../things.ts";

/** Who a conversation is with, in words: everyone it's shared with but me. */
export function peopleIn(t: Thing, me: string): string {
  const others = beingsIn(t).filter((b) => b.id !== me && !b.name.includes("(not here)"));
  return others.map((b) => b.name).join(", ") || "Just you";
}

export const nameIn = (t: Thing, me: string) => (titleOf(t) === "" || t.kind === "place.chat" ? peopleIn(t, me) : titleOf(t));
