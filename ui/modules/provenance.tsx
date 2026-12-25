/** Where a forwarded copy came from, as far as the reader may know: when it was said, what the place is called, and a way to the original for those who may see it. */
import { Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";
import { clock } from "../../public/things.ts";
import { facts, refers } from "../item.ts";

export const provenanceOptions = options({
  /** What the copy is called above its words; empty for none. */
  verb: opt.text("Forwarded"),
});

export type ProvenanceOptions = ReturnType<typeof provenanceOptions.decode>;

export interface ProvenanceNeeds {
  /** Goes to an item, wherever it is. */
  goTo: (item: Key) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function provenance(o: ProvenanceOptions, n: ProvenanceNeeds) {
  return {
    item: (row: Row) => (
      <Show when={facts(row.item, "forwarded")[0]}>
        {(from) => {
          const original = () => refers(row.item, "forward")[0];
          const at = () => { const t = from().at; return typeof t === "string" ? Date.parse(t) : null; };
          return (
            <div class="provenance" data-readable={original() === undefined ? undefined : ""}>
              <Show when={o.verb !== ""}>
                <span class="provenance-verb">
                  {n.icon("forward")} {o.verb}
                </span>
              </Show>
              <span class="provenance-from">
                <Show when={typeof from().source === "string" ? (from().source as string) : null}>{(name) => <span class="provenance-label">{name()}</span>}</Show>
                <Show when={at()}>
                  {(t) => (
                    <time class="provenance-time" datetime={new Date(t()).toISOString()}>
                      {clock(t())}
                    </time>
                  )}
                </Show>
                <Show when={original()}>
                  {(id) => (
                    <button type="button" class="provenance-open" onClick={() => { n.goTo(id()); }}>
                      Jump to original
                    </button>
                  )}
                </Show>
              </span>
            </div>
          );
        }}
      </Show>
    ),
  };
}
