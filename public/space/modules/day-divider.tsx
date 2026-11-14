/** A line with the day an item was written, drawn above the first item of each day (the list marks it `data-day-start`). */
import { Show } from "solid-js";
import { when, type Thing } from "../../things.ts";

export function dayDivider() {
  return {
    item: (item: Thing, depth: number) => (
      <Show when={depth === 0 && when(item) !== 0}>
        <div class="day-divider" role="separator">
          <time datetime={new Date(when(item)).toISOString().slice(0, 10)}>{new Date(when(item)).toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" })}</time>
        </div>
      </Show>
    ),
  };
}
