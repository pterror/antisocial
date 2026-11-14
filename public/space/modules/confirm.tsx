/**
 * Asking before an action goes ahead, for the space's other modules to opt into: the open question,
 * drawn over the space. Which actions ask is each action's (a moderation bundle's `ask`, for one).
 */
import type { JSX } from "solid-js";

export interface ConfirmNeeds {
  /** Draws the question being asked, if any (an asker's `Dialog`, public/confirm.tsx). */
  dialog: () => JSX.Element;
}

export function confirm(_o: unknown, n: ConfirmNeeds) {
  return { draw: () => n.dialog() };
}
