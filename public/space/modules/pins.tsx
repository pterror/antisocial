/** Items the shown space pins, marked. */
import type { Thing } from "../../things.ts";

export interface PinsNeeds {
  shown: () => Thing | null;
}

export function pins(_o: unknown, n: PinsNeeds) {
  return { item: [{ region: "head" as const, draw: (item: Thing) => <Pinned n={n} item={item} /> }] };
}

function Pinned(props: { n: PinsNeeds; item: Thing }) {
  const pinned = (props.n.shown()?.relations ?? []).some((r) => r.rel === "pins" && r.to.id === props.item.id);
  return pinned ? <span class="pin">pinned</span> : null;
}
