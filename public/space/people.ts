/** Naming spaces by who is in them. */
import { beingsIn, titleOf, type Thing } from "../things.ts";

/** Who a conversation is with, in words: everyone it's shared with but me. */
export function peopleIn(t: Thing, me: string): string {
  const others = beingsIn(t).filter((b) => b.id !== me && !b.name.includes("(not here)"));
  return others.map((b) => b.name).join(", ") || "Just you";
}

/** A conversation is called by the name someone gave it, else by who is in it; any other space by its title. */
export const nameIn = (t: Thing, me: string) => {
  if (t.kind === "place.chat") return t.typed?.kind === "place" && t.typed.name !== "" ? t.typed.name : peopleIn(t, me);
  return titleOf(t) === "" ? peopleIn(t, me) : titleOf(t);
};
