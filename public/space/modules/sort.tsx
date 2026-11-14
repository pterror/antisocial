/** Choosing the order items are shown in. */
import { opt, options, type Obj } from "../options.ts";

type Order = "newest" | "oldest" | "hot" | "top";

export interface SortOptions {
  choices: Order[];
}

export const sortOptions = options({
  choices: opt.choices(["newest", "oldest", "hot", "top"] as const, ["hot", "newest", "top"]),
});

export const decodeSort = (o: Obj): SortOptions => sortOptions.decode(o);

export interface SortNeeds {
  order: { get: () => Order; set: (o: Order) => void };
  focused: () => boolean;
}

export function sort(o: SortOptions, n: SortNeeds) {
  return { draw: () => <Sort o={o} n={n} /> };
}

const sortLabel: Record<Order, string> = { hot: "Hot", newest: "New", oldest: "Old", top: "Top" };

function Sort(props: { o: SortOptions; n: SortNeeds }) {
  const { n } = props;
  if (n.focused()) return null;
  return (
    <div class="sort" role="radiogroup" aria-label="Sort by">
      {props.o.choices.map((c) => (
        <button key={c} type="button" role="radio" class="sort-choice" aria-checked={n.order.get() === c} onClick={() => { n.order.set(c); }}>
          {sortLabel[c]}
        </button>
      ))}
    </div>
  );
}
