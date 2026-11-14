/** Finding emoji by name: every Unicode emoji, and a space's own. A helper library for the modules and pickers that offer emoji. */
import { EMOJI } from "./emoji.gen.ts";

export { EMOJI, GROUPS } from "./emoji.gen.ts";

/** One of a space's own emoji: its name (written `:name:`), its picture, and the item that holds it. */
export interface CustomEmoji {
  id: string;
  name: string;
  src: string;
  /** Who added it, where that's known. */
  by?: { id: string; name: string };
}

/** A custom emoji's name: letters, digits, `_` and `-`, as `:name:` is written. */
export const NAME = /^[\w-]{2,32}$/;

/** The value a custom emoji is written and reacted with. */
export const written = (name: string) => `:${name}:`;

/** Every emoji whose name, shortcode or words start with `q`: the space's own first, then those named so, then those found by their words; all of them for an empty `q`. */
export function findEmoji(q: string, custom: readonly CustomEmoji[]): { custom: CustomEmoji[]; unicode: (typeof EMOJI)[number][] } {
  const w = q.trim().toLowerCase().replace(/^:|:$/g, "");
  if (w === "") return { custom: [...custom], unicode: [...EMOJI] };
  const starts = (s: string) => s.split(/[\s_:-]+/).some((p) => p.startsWith(w));
  const byName = EMOJI.filter((e) => starts(e[1]));
  const named = new Set(byName);
  return { custom: custom.filter((e) => e.name.toLowerCase().includes(w)), unicode: [...byName, ...EMOJI.filter((e) => !named.has(e) && starts(e[3]))] };
}
