/**
 * Pages of the items born in a container, newest first, after a cursor (the last item of the page
 * before). The core lists items only as "the newest n" (`newestIn`), so reaching a cursor costs a
 * listing as long as everything newer than it: O(offset), not O(log). See CORE-FINDINGS in
 * DECISIONS-PROVISIONAL.md for the cursor the core would need.
 */
import type { World } from "./core.ts";

export interface Page {
  ids: string[];
  /** The cursor for the page after this one; null when this page reaches the oldest item. */
  next: string | null;
}

/**
 * Up to `n` items of `container` after `after` (from the newest when undefined), among those
 * `keep` lets through. An `after` this replica doesn't list gives an empty last page.
 */
export function newestAfter(world: World, container: string, after: string | undefined, n: number, keep: (id: string) => boolean = () => true): Page {
  for (let want = Math.max(64, n * 2); ; want *= 4) {
    const listed = world.newestIn(container, want);
    const start = after === undefined ? 0 : listed.indexOf(after) + 1;
    const exhausted = listed.length < want;
    if (after !== undefined && start === 0) {
      if (exhausted) return { ids: [], next: null };
      continue;
    }
    const ids: string[] = [];
    let at = start;
    for (; at < listed.length && ids.length < n; at++) {
      const id = listed[at];
      if (id !== undefined && keep(id)) ids.push(id);
    }
    if (ids.length === n) return { ids, next: at < listed.length || !exhausted ? (ids.at(-1) ?? null) : null };
    if (exhausted) return { ids, next: null };
  }
}
