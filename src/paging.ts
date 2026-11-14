/** Pages of the items born in a container, newest first, after a cursor (the last item of the page before), from the core's per-container index. */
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
  if (after !== undefined && world.positionIn(container, after) === undefined) return { ids: [], next: null };
  const ids: string[] = [];
  const chunk = Math.max(64, n * 2);
  let cursor = after;
  for (;;) {
    const listed = world.newestIn(container, chunk, cursor);
    for (const id of listed) {
      if (!keep(id)) continue;
      ids.push(id);
      if (ids.length === n) return { ids, next: (world.positionIn(container, id) ?? Infinity) < world.countIn(container) - 1 ? id : null };
    }
    if (listed.length < chunk) return { ids, next: null };
    cursor = listed.at(-1);
  }
}
