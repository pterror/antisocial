/** What an item quotes, drawn inside it. */
import { Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { Closed, Ready } from "../../common.tsx";
import { createRead } from "../read.ts";

export interface QuoteNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  drawItem: (item: Thing, depth: number) => JSX.Element;
}

export function quote(_o: unknown, n: QuoteNeeds) {
  return { item: (item: Thing, depth: number) => <Quoted n={n} item={item} depth={depth} /> };
}

function Quoted(props: { n: QuoteNeeds; item: Thing; depth: number }) {
  const of = () => props.item.relations?.find((r) => r.rel === "reposts")?.to.id;
  const t = createRead(props.n.changes, props.n.thing, () => {
    const id = of();
    return id === undefined ? null : [id, 2];
  });
  return (
    <Show when={of() !== undefined && props.depth <= 1}>
      <div class="quoted">
        <Ready load={t()}>
          {(q) => (
            <Show when={q.held} fallback={<Closed what="post" />}>
              {props.n.drawItem(q, props.depth + 1)}
            </Show>
          )}
        </Ready>
      </div>
    </Show>
  );
}
