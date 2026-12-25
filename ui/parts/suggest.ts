/** What's offered while writing: people and roles to mention, emoji by name, as other modules bring it. */
import type { Key } from "../../client/index.ts";
import type { Suggest } from "../../public/text/editor.tsx";
import type { App, Of } from "../compose.tsx";

declare module "../compose.tsx" {
  interface Loans {
    suggest: readonly Suggest[];
    /** Those a text names, so they're told of it when it's said. */
    mentioned: (text: string) => Key[];
  }
}

export const suggestIn = (app: App, of: Of): readonly Suggest[] => of.lent("suggest", app).flat();
export const mentionedIn = (app: App, of: Of) => (text: string): Key[] => [...new Set(of.lent("mentioned", app).flatMap((m) => m(text)))];
