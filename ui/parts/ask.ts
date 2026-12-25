/** Asking before something goes ahead, where the composition has a place for the question. */
import type { Question } from "../../public/confirm.tsx";
import type { App, Of } from "../compose.tsx";

declare module "../compose.tsx" {
  interface Loans {
    /** Asks, and says what they answered. */
    ask: (q: Question) => Promise<boolean>;
  }
}

/** Null where nothing asks: then it goes ahead. */
export const askIn = (app: App, of: Of): ((q: Question) => Promise<boolean>) | null => of.lent("ask", app)[0] ?? null;
