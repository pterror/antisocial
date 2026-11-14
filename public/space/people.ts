/** Naming and picturing spaces by who is in them. */
import type { Picture } from "../../src/kinds.ts";
import { beingsIn, titleOf, type Thing } from "../things.ts";

/**
 * Where the picture a place is shown by is served: its own (a server's icon, a group's picture), else,
 * in a conversation with one other person, that person's as `avatarOf` serves it; null for none,
 * where its initial is drawn.
 */
export function placePicture(place: Thing, me: string, n: { picture: (p: Picture) => string; avatarOf: (who: { id: string; avatar?: Picture }) => string | null }): string | null {
  const own = place.typed?.kind === "place" ? place.typed.icon : undefined;
  if (own !== undefined) return n.picture(own);
  if (place.kind !== "place.chat") return null;
  const others = beingsIn(place).filter((b) => b.id !== me);
  const [other] = others;
  return others.length === 1 && other !== undefined ? n.avatarOf(other) : null;
}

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
