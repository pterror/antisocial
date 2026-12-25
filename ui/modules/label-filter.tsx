/** The labels a place offers, as pills that narrow what's listed to things with any chosen one: a forum's tag filter. */
import { For, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";
import type { Label } from "../parts/labels.tsx";

export const labelFilterOptions = options({
  label: opt.text("Tags"),
});

export type LabelFilterOptions = ReturnType<typeof labelFilterOptions.decode>;

export interface LabelFilterNeeds {
  offered: () => readonly Label[];
  /** The labels what's listed is narrowed to; none for all of it. */
  chosen: { get: () => readonly Key[]; set: (labels: readonly Key[]) => void };
}

export function labelFilter(o: LabelFilterOptions, n: LabelFilterNeeds) {
  return { draw: () => <Filter o={o} n={n} /> };
}

function Filter(props: { o: LabelFilterOptions; n: LabelFilterNeeds }) {
  const { o, n } = props;
  const has = (l: Label) => n.chosen.get().includes(l.label);
  return (
    <Show when={n.offered().length > 0}>
      <div class="label-filter" role="group" aria-label={o.label}>
        <span class="label-filter-label">{o.label}</span>
        <For each={n.offered()}>
          {(l) => (
            <button type="button" class="label-filter-choice" aria-pressed={has(l)} onClick={() => { n.chosen.set(has(l) ? n.chosen.get().filter((x) => x !== l.label) : [...n.chosen.get(), l.label]); }}>
              <Show when={l.emoji}>
                {(e) => <span class="label-emoji" aria-hidden="true">{e()}</span>}
              </Show>
              {l.name}
            </button>
          )}
        </For>
        <Show when={n.chosen.get().length > 0}>
          <button type="button" class="label-filter-clear" onClick={() => { n.chosen.set([]); }}>
            Clear
          </button>
        </Show>
      </div>
    </Show>
  );
}
