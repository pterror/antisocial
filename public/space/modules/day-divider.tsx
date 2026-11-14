/** A line with the day an item was written, drawn above the first item of each day (the list marks it `data-day-start`). */
import { when, type Thing } from "../../things.ts";

export function dayDivider() {
  return {
    item: (item: Thing, depth: number) => {
      if (depth > 0) return null;
      const at = when(item);
      if (at === 0) return null;
      return (
        <div class="day-divider" role="separator">
          <time datetime={new Date(at).toISOString().slice(0, 10)}>{new Date(at).toLocaleDateString([], { year: "numeric", month: "long", day: "numeric" })}</time>
        </div>
      );
    },
  };
}
