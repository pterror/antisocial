/** Pages that modules bring to the settings, each under its own entry, in the composition's order. */
import type { JSX } from "solid-js";

export interface Section {
  label: string;
  draw: () => JSX.Element;
}

declare module "../compose.tsx" {
  interface Loans {
    /** A page of the space's settings; null while the viewer may do nothing on it. */
    spaceSection: () => Section | null;
    /** A page of the viewer's own settings. */
    userSection: () => Section | null;
  }
}
