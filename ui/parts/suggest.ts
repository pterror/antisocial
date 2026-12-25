/** What's offered while writing: people and roles to mention, emoji by name, as other modules bring it. */
import type { Json, Key } from "../../client/index.ts";
import type { Suggest } from "../../public/text/editor.tsx";
import type { App, Of } from "../compose.tsx";

/** Whom a text names, to be told of it: as `say` takes them. */
export interface Named extends Readonly<Record<string, Json>> {
  mentions: Key[];
  /** Whether those of the place who are here now are called too. */
  here: boolean;
}

declare module "../compose.tsx" {
  interface Loans {
    suggest: readonly Suggest[];
    /** Read when a text is sent, which waits for it. */
    mentioned: (text: string) => Promise<Named>;
  }
}

export const suggestIn = (app: App, of: Of): readonly Suggest[] => of.lent("suggest", app).flat();
export const mentionedIn = (app: App, of: Of) => async (text: string): Promise<Named> => {
  const all = await Promise.all(of.lent("mentioned", app).map((m) => m(text)));
  return { mentions: [...new Set(all.flatMap((a) => a.mentions))], here: all.some((a) => a.here) };
}
