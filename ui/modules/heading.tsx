/** An item's own title, where it has one. */
import { Show } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { called } from "../item.ts";

export interface HeadingNeeds {
  /** The item opened on its own. */
  focus: () => Key | null;
  linkTo: (item: Key) => string;
}

export function heading(n: HeadingNeeds) {
  return {
    item: (row: Row, depth: number) => (
      <Show when={depth === 0 ? called(row.item) : ""}>
        {(title) => (
          <Show when={n.focus() === row.thing} fallback={<h2 class="heading"><a href={n.linkTo(row.thing)}>{title()}</a></h2>}>
            <h2 class="heading" data-focused="">{title()}</h2>
          </Show>
        )}
      </Show>
    ),
  };
}
