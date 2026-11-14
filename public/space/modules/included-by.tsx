/** Who included an item where it's drawn, above it: "priya reposted". Drawn only for an item drawn in an inclusion's place. */
import { Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { owner } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";

export interface IncludedByOptions {
  /** What including is called here, after the name: "reposted", "shared", "pinned to a board". */
  verb: string;
}

export const includedByOptions = options({ verb: opt.text("included this") });

export const decodeIncludedBy = (o: Obj): IncludedByOptions => includedByOptions.decode(o);

export interface IncludedByNeeds {
  /** A person, as the site shows them (a card, or their page). */
  person: (id: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function includedBy(o: IncludedByOptions, n: IncludedByNeeds) {
  return {
    item: (_item: Thing, depth: number, via: Thing | null) => (
      <Show when={depth === 0 ? via : null}>
        {(v) => (
          <p class="included-by" data-by={owner(v()).id}>
            {n.icon("repost")}
            <button type="button" class="included-by-name" onClick={() => { n.person(owner(v()).id); }}>
              {owner(v()).name}
            </button>{" "}
            {o.verb}
          </p>
        )}
      </Show>
    ),
  };
}
