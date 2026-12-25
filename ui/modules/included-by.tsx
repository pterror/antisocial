/** Who passed an item on, above it: "priya reposted". Drawn only where the item is listed because of that. */
import { Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { fromEvent, type From } from "../../public/space/surface.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Shown } from "../people.ts";

export const includedByOptions = options({
  /** What passing on is called here, after the name: "reposted", "shared". */
  verb: opt.text("included this"),
});

export type IncludedByOptions = ReturnType<typeof includedByOptions.decode>;

export interface IncludedByNeeds {
  /** Who put it where it's listed without it being theirs, if somebody did. */
  by: (row: Row) => Key | null;
  who: (id: Key) => Shown;
  /** A person, as the site shows them (a card, or their page). */
  person: (id: Key, from: From | null) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function includedBy(o: IncludedByOptions, n: IncludedByNeeds) {
  return {
    item: (row: Row, depth: number) => (
      <Show when={depth === 0 ? n.by(row) : null}>
        {(by) => (
          <p class="included-by" data-by={by()}>
            {n.icon("repost")}
            <button type="button" class="included-by-name" onClick={(e) => { n.person(by(), fromEvent(e)); }}>
              {n.who(by()).name}
            </button>{" "}
            {o.verb}
          </p>
        )}
      </Show>
    ),
  };
}
