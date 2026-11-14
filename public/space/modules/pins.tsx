/** Items the shown space pins, marked. */
import { Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";

export interface PinsNeeds {
  shown: () => Thing | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function pins(_o: unknown, n: PinsNeeds) {
  return { item: (item: Thing) => <Pinned n={n} item={item} /> };
}

function Pinned(props: { n: PinsNeeds; item: Thing }) {
  const pinned = () => (props.n.shown()?.relations ?? []).some((r) => r.rel === "pins" && r.to.id === props.item.id);
  return (
    <Show when={pinned()}>
      <span class="pin">{props.n.icon("pin")} pinned</span>
    </Show>
  );
}
