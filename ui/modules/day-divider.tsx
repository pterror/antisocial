/** A line with the day an item was written, drawn above the first item of each day (the list marks it `data-day-start`). */
import { Show } from "solid-js";
import type { Row } from "../../client/index.ts";
import { when } from "../item.ts";

export function dayDivider() {
  return {
    item: (row: Row, depth: number) => (
      <Show when={depth === 0 && when(row.item) !== 0}>
        <div class="day-divider" role="separator">
          <time datetime={new Date(when(row.item)).toISOString().slice(0, 10)}>{new Date(when(row.item)).toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" })}</time>
        </div>
      </Show>
    ),
  };
}
