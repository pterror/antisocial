/**
 * Where a copy came from, as far as the reader may know: the provenance record born in the item (made
 * by `share-to`), read only by those its maker chose, and the source itself only by the source's own
 * readers. Someone who may read neither sees the copy alone.
 */
import { Show, type JSX } from "solid-js";
import { clock, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export const provenanceOptions = options({
  /** What the copy is called above its words ("Forwarded"), where its record doesn't say; empty for none. */
  verb: opt.text("Forwarded"),
});

export type ProvenanceOptions = ReturnType<typeof provenanceOptions.decode>;
export const decodeProvenance = (o: Obj): ProvenanceOptions => provenanceOptions.decode(o);

export interface ProvenanceNeeds {
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Brings an item drawn on the page into view; false when it isn't drawn. */
  reveal: (item: string) => boolean;
  icon: (meaning: string, label?: string) => JSX.Element;
}

type Json = NonNullable<Thing["props"]>[string];

/** A provenance record's own props: a label copied from the source's place, the source's time (ms), and how its maker words the copy, where it says. */
interface Origin {
  label: string;
  at: number;
  verb?: string;
}

const recordOf = (p: Readonly<Record<string, Json>>): Origin => ({ label: typeof p.label === "string" ? p.label : "", at: typeof p.at === "number" ? p.at : 0, ...(typeof p.verb === "string" ? { verb: p.verb } : {}) });

export function provenance(o: ProvenanceOptions, n: ProvenanceNeeds) {
  return { item: (item: Thing) => <Provenance o={o} n={n} item={item} /> };
}

function Provenance(props: { o: ProvenanceOptions; n: ProvenanceNeeds; item: Thing }) {
  const { o, n } = props;
  const recordId = () => (props.item.contains ?? []).find((c) => c.held && c.kind === "provenance")?.id ?? null;
  const record = createRead(n.changes, n.thing, () => {
    const id = recordId();
    return id === null ? null : [id, 2];
  });
  const sourceId = () => readyValue(record())?.relations?.find((r) => r.rel === "source")?.to.id ?? null;
  const source = createRead(n.changes, n.thing, () => {
    const id = sourceId();
    return id === null ? null : [id, 0];
  });
  const shown = () => {
    const r = readyValue(record());
    return r?.kind === "provenance" ? recordOf(r.props ?? {}) : null;
  };
  return (
    <Show when={shown()}>
      {(p) => (
        <div class="provenance" data-readable={readyValue(source())?.held === true ? "" : undefined}>
          <Show when={p().verb ?? o.verb}>
            {(verb) => (
              <span class="provenance-verb">
                {n.icon("forward")} {verb()}
              </span>
            )}
          </Show>
          <span class="provenance-from">
            <Show when={p().label !== ""}>
              <span class="provenance-label">{p().label}</span>
            </Show>
            <Show when={p().at !== 0}>
              <time class="provenance-time" datetime={new Date(p().at).toISOString()}>
                {clock(p().at)}
              </time>
            </Show>
            <Show when={readyValue(source())?.held === true ? sourceId() : null}>
              {(id) => (
                <button type="button" class="provenance-open" onClick={() => { n.reveal(id()); }}>
                  Jump to original
                </button>
              )}
            </Show>
          </span>
        </div>
      )}
    </Show>
  );
}
