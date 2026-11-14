/** The labels a place offers, as pills that narrow what's listed to items carrying any chosen one (a forum's tag filter). */
import { For, Show } from "solid-js";
import type { Label } from "../../../src/kinds.ts";
import type { Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";

export const labelFilterOptions = options({
  /** The place's prop listing the labels it offers. */
  set: opt.text("tagsOffered"),
  /** The items' prop holding the labels they carry. */
  on: opt.text("tags"),
  max: opt.int(5),
  label: opt.text("Tags"),
});

export type LabelFilterOptions = ReturnType<typeof labelFilterOptions.decode>;
export const decodeLabelFilter = (o: Obj): LabelFilterOptions => labelFilterOptions.decode(o);

export interface LabelFilterNeeds {
  /** The place whose list is offered. */
  place: () => Thing | null;
  /** What's listed is narrowed to; set by this, read by the list. */
  filter: { get: () => { prop: string; values: readonly string[] } | null; set: (f: { prop: string; values: readonly string[] } | null) => void };
}

export function labelFilter(o: LabelFilterOptions, n: LabelFilterNeeds) {
  return { draw: () => <Filter o={o} n={n} /> };
}

const offered = (t: Thing | null, prop: string): readonly Label[] => (t?.typed?.kind === "place" ? (t.typed.labelSets?.[prop] ?? []) : []);

function Filter(props: { o: LabelFilterOptions; n: LabelFilterNeeds }) {
  const { o, n } = props;
  const chosen = () => {
    const f = n.filter.get();
    return f?.prop === o.on ? f.values : [];
  };
  const toggle = (name: string) => {
    const now = chosen();
    const next = now.includes(name) ? now.filter((v) => v !== name) : [...now, name];
    n.filter.set(next.length === 0 ? null : { prop: o.on, values: next });
  };
  return (
    <Show when={offered(n.place(), o.set).length > 0}>
      <div class="label-filter" role="group" aria-label={o.label}>
        <span class="label-filter-label">{o.label}</span>
        <For each={offered(n.place(), o.set)}>
          {(l) => (
            <button type="button" class="label-filter-choice" aria-pressed={chosen().includes(l.name)} onClick={() => { toggle(l.name); }}>
              <Show when={l.emoji !== ""}>
                <span class="label-emoji" aria-hidden="true">{l.emoji}</span>
              </Show>
              {l.name}
            </button>
          )}
        </For>
        <Show when={chosen().length > 0}>
          <button type="button" class="label-filter-clear" onClick={() => { n.filter.set(null); }}>
            Clear
          </button>
        </Show>
      </div>
    </Show>
  );
}
