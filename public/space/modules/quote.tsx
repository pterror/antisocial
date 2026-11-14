/** What an item reposts, drawn inside it. A repost with no words of its own is drawn as what it reposts. */
import type { JSX } from "preact";
import { textOf, type Thing } from "../../things.ts";
import { Closed, owner, Show } from "../../common.tsx";
import { useRead } from "../read.ts";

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
  const of = props.item.relations?.find((r) => r.rel === "reposts")?.to.id;
  const t = useRead(props.n.changes, props.n.thing, of === undefined ? null : [of, 2]);
  if (of === undefined || props.depth > 1) return null;
  return (
    <div class="quoted" data-bare={textOf(props.item) === "" ? "" : undefined}>
      {textOf(props.item) === "" && <p class="reposted-by">{owner(props.item).name} reposted</p>}
      <Show load={t}>{(q) => (q.held ? props.n.drawItem(q, props.depth + 1) : <Closed what="post" />)}</Show>
    </div>
  );
}
