/** The link graph of every page under the space, shown while no page is. */
import { createMemo, For, Show } from "solid-js";
import { titleOf, type Thing } from "../../things.ts";
import { Ready } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead } from "../read.ts";

export interface GraphOptions {
  kind: string;
  rel: string;
}

export const graphOptions = options({
  kind: opt.text("page"),
  rel: opt.text("links"),
});

export const decodeGraph = (o: Obj): GraphOptions => graphOptions.decode(o);

export interface GraphNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Things of `kind` under `scope` and the `rel` edges among them, with how many edges each has to things outside. */
  graph: (scope: string, kind: string, rel: string) => Promise<{ ids: string[]; things: Thing[]; edges?: { from: string; to: string }[]; outside?: Record<string, number> }>;
  space: () => Thing;
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
}

export function graph(o: GraphOptions, n: GraphNeeds) {
  return { draw: () => <Graph o={o} n={n} /> };
}

interface Point {
  x: number;
  y: number;
}

const W = 760;
const HT = 520;

/**
 * A small force layout: linked pages pull together, every page pushes the others away, and a weak
 * pull to the centre keeps unlinked pages on screen. Starts from a sunflower spiral, so it's the same
 * every time for the same graph.
 */
function layout(ids: string[], edges: { from: string; to: string }[]): Map<string, Point> {
  const pos = new Map<string, Point>(ids.map((id, i) => {
    const r = 18 * Math.sqrt(i + 1);
    const a = i * 2.399963;
    return [id, { x: W / 2 + r * Math.cos(a), y: HT / 2 + r * Math.sin(a) }];
  }));
  const pts = ids.map((id) => pos.get(id)).filter((p): p is Point => p !== undefined);
  for (let step = 0; step < 300; step++) {
    const cool = 1 - step / 300;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p) continue;
      for (let j = i + 1; j < pts.length; j++) {
        const q = pts[j];
        if (!q) continue;
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d2 = Math.max(dx * dx + dy * dy, 1);
        const d = Math.sqrt(d2);
        // Repulsion in px per step, capped so close pairs don't fling apart.
        const push = Math.min(24, 60_000 / d2) * cool;
        p.x += (dx / d) * push;
        p.y += (dy / d) * push;
        q.x -= (dx / d) * push;
        q.y -= (dy / d) * push;
      }
      p.x += (W / 2 - p.x) * 0.004;
      p.y += (HT / 2 - p.y) * 0.004;
    }
    for (const e of edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      const f = ((d - 110) / d) * 0.08 * cool;
      a.x += dx * f;
      a.y += dy * f;
      b.x -= dx * f;
      b.y -= dy * f;
    }
  }
  for (const p of pts) {
    p.x = Math.min(W - 60, Math.max(20, p.x));
    p.y = Math.min(HT - 20, Math.max(20, p.y));
  }
  return pos;
}

type Drawn = Awaited<ReturnType<GraphNeeds["graph"]>>;

function Graph(props: { o: GraphOptions; n: GraphNeeds }) {
  const { n, o } = props;
  const g = createRead(n.changes, n.graph, () => (n.shown() === null ? [n.space().id, o.kind, o.rel] : null));
  return (
    <Show when={n.shown() === null}>
      <Ready load={g()}>{(v) => <Figure n={n} v={v} />}</Ready>
    </Show>
  );
}

function Figure(props: { n: GraphNeeds; v: Drawn }) {
  const edges = () => props.v.edges ?? [];
  const pos = createMemo(() => layout(props.v.ids, edges()));
  const degree = createMemo(() => {
    const d = new Map<string, number>();
    for (const e of edges()) for (const id of [e.from, e.to]) d.set(id, (d.get(id) ?? 0) + 1);
    return d;
  });
  return (
    <figure class="graph">
      <h1 class="graph-title">Graph view</h1>
      <svg viewBox={`0 0 ${String(W)} ${String(HT)}`} data-nodes={props.v.ids.length} role="group" aria-label={`Link graph of ${String(props.v.ids.length)} pages`}>
        <For each={edges()}>
          {(e) => {
            const a = () => pos().get(e.from);
            const b = () => pos().get(e.to);
            return (
              <Show when={a() !== undefined && b() !== undefined}>
                <line class="graph-edge" x1={a()?.x} y1={a()?.y} x2={b()?.x} y2={b()?.y} />
              </Show>
            );
          }}
        </For>
        <For each={props.v.things}>
          {(t) => {
            const p = () => pos().get(t.id);
            const out = () => props.v.outside?.[t.id] ?? 0;
            return (
              <Show when={p()}>
                {(p) => (
                  <a href={props.n.linkTo(t.id)} class="graph-node" data-state={(degree().get(t.id) ?? 0) === 0 ? "orphan" : undefined}>
                    <circle cx={p().x} cy={p().y} r={5 + Math.min(6, degree().get(t.id) ?? 0)} />
                    <text x={p().x + 12} y={p().y + 4}>
                      {titleOf(t)}
                      {out() > 0 ? ` ↗${String(out())}` : ""}
                    </text>
                  </a>
                )}
              </Show>
            );
          }}
        </For>
      </svg>
    </figure>
  );
}
