/** Writing compositions down: an entry for a module, and a region of them. */
import type { Direction, Entry, Landmark, Node, Region } from "../src/composition.ts";
import type { Obj } from "../public/space/options.ts";

export const m = (module: string, options: Obj = {}): Entry => ({ module, options });

export const r = (name: string, dir: Direction, children: Node[], extra: { size?: number; toggle?: string; hidden?: boolean; label?: string; landmark?: Landmark; when?: Record<string, boolean> } = {}): Region => ({
  region: name,
  dir,
  size: extra.size ?? null,
  toggle: extra.toggle ?? null,
  ...(extra.hidden === true ? { hidden: true } : {}),
  ...(extra.label === undefined ? {} : { label: extra.label }),
  ...(extra.landmark === undefined ? {} : { landmark: extra.landmark }),
  ...(extra.when === undefined ? {} : { when: extra.when }),
  children,
});
