/** What an item quotes, drawn inside it. */
import { Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Closed, Ready } from "../../public/common.tsx";
import { refers } from "../item.ts";
import { loadedOf, type Live } from "../live.ts";

export interface QuoteNeeds {
  thing: (id: Key) => { thing: () => Row | null; live: Live<Row> };
  drawItem: (row: Row, depth: number) => JSX.Element;
}

export function quote(n: QuoteNeeds) {
  return {
    item: (row: Row, depth: number) => (
      <Show when={depth <= 1 ? refers(row.item, "quote")[0] : undefined} keyed>
        {(of) => <Quoted n={n} of={of} depth={depth} />}
      </Show>
    ),
  };
}

function Quoted(props: { n: QuoteNeeds; of: Key; depth: number }) {
  const { thing, live } = props.n.thing(props.of);
  return (
    <div class="quoted">
      <Ready load={live.refused() !== null ? { state: "ready" as const, value: null } : loadedOf(live, thing)}>
        {(q) => (
          <Show when={q?.item === undefined ? null : q} fallback={<Closed what="post" />}>
            {(row) => props.n.drawItem(row(), props.depth + 1)}
          </Show>
        )}
      </Ready>
    </div>
  );
}
