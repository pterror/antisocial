/** The space's own emoji, where the composition has them. */
import type { CustomEmoji } from "../../public/emoji/emoji.ts";
import { shared } from "../compose.tsx";

declare module "../compose.tsx" {
  interface Loans {
    /** The space's own emoji. */
    customEmoji: () => readonly CustomEmoji[];
  }
}

const NONE: readonly CustomEmoji[] = [];

export const customEmoji = shared((app, of): (() => readonly CustomEmoji[]) => of.lent("customEmoji", app)[0] ?? (() => NONE));
