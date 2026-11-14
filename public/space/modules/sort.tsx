/** Choosing the order items are shown in. */
import { For, Show } from "solid-js";
import { opt, options, type Obj } from "../options.ts";

type Order = "newest" | "oldest" | "hot" | "top" | "active";

const ORDERS = ["newest", "oldest", "hot", "top", "active"] as const;

const sortLabel: Record<Order, string> = { hot: "Hot", newest: "New", oldest: "Old", top: "Top", active: "Recent activity" };

export const sortOptions = options({
  choices: opt.choices(ORDERS, ["hot", "newest", "top"]),
  /** What the choices are called where they aren't called by their usual names (Discord's "Date posted"). */
  names: opt.json<Partial<Record<Order, string>>>({}, (v) => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(ORDERS.flatMap((k) => (typeof v[k] === "string" ? [[k, v[k]]] : []))) : {})),
  label: opt.text("Sort by"),
});

export type SortOptions = ReturnType<typeof sortOptions.decode>;

export const decodeSort = (o: Obj): SortOptions => sortOptions.decode(o);

export interface SortNeeds {
  order: { get: () => Order; set: (o: Order) => void };
  focused: () => boolean;
}

export function sort(o: SortOptions, n: SortNeeds) {
  return { draw: () => <Sort o={o} n={n} /> };
}

function Sort(props: { o: SortOptions; n: SortNeeds }) {
  const { n } = props;
  return (
    <Show when={!n.focused()}>
      <div class="sort" role="radiogroup" aria-label={props.o.label}>
        <For each={props.o.choices}>
          {(c) => (
            <button type="button" role="radio" class="sort-choice" data-order={c} aria-checked={n.order.get() === c} onClick={() => { n.order.set(c); }}>
              {props.o.names[c] ?? sortLabel[c]}
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}
