/**
 * What the theme and element levels are handed to read and change the sheet. Every change is an
 * edit to the text; `group` joins the changes of one gesture into one undo step, and `end` closes
 * it.
 */
import type { Dropped } from "../../src/owner-css.ts";
import { declared, type Rule } from "./model.ts";
import type { Swatch } from "./picker.tsx";
import type { Oklch } from "./colour.ts";

export interface SheetEdit {
  text: string;
  rules: Rule[];
  /** What the owner CSS policy drops from `text`, with why; empty for a sheet it doesn't apply to. */
  dropped: readonly Dropped[];
  set: (selector: string, property: string, value: string | null, group?: string) => void;
  /** Several declarations in one undo step. */
  setAll: (selector: string, decls: readonly (readonly [string, string | null])[], group?: string) => void;
  end: () => void;
  /** The rule tokens are declared in: `:host` in a space, `:root, :host` for a theme. */
  tokenSelector: string;
  /** Token colours, as swatches for every picker. */
  swatches: readonly Swatch[];
  resolve: (css: string) => Oklch | null;
  pickFromPage: () => Promise<Oklch | null>;
}

/** Why the policy drops what `selector` sets for `property`, if it does. */
export function droppedAt(edit: SheetEdit, selector: string, property: string): string | undefined {
  const d = declared(edit.rules, selector, property);
  if (d === undefined) return undefined;
  return edit.dropped.find((x) => x.from < d.to && x.to > d.from)?.reason;
}
