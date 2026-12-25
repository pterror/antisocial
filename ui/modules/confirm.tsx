/** Asking before an action goes ahead, for other modules to use: the question, drawn over the space. Which actions ask is each action's own. */
import type { JSX } from "solid-js";

export interface ConfirmNeeds {
  /** Draws the question being asked, if any. */
  dialog: () => JSX.Element;
}

export const confirm = (n: ConfirmNeeds) => ({ draw: () => n.dialog() });
