/** The link graph of a notebook's pages, shown while no page is. */
import { createMemo, For, Show } from "solid-js";
import { Ready } from "../../public/common.tsx";
import type { Loaded } from "../../public/space/read.ts";

export interface GraphPage {
  readonly id: string;
  readonly name: string;
  /** The pages it links to, whether or not they're in the graph. */
  readonly links: readonly string[];
}

export interface GraphNeeds {
  /** The pages to draw; null while something else is shown. */
  pages: () => Loaded<readonly GraphPage[]> | null;
  linkTo: (page: string) => string;
}

export function graph(_o: unknown, n: GraphNeeds) {
  return { draw: () => <Graph n={n} /> };
}

interface Point {
  x: number;
  y: number;
}

const W = 760;
const HT = 520;

/** How many steps it takes at most, and how many pairs of pages it looks at in all, which would take many seconds with thousands of pages. */
const STEPS = 300;
const PAIRS = 40_000_000;

/**
 * A small force layout: linked pages pull together, every page pushes the others away, and a weak
 * pull to the center keeps unlinked pages on screen. Starts from a sunflower spiral, so it's the same
 * every time for the same graph.
 */
function layout(ids: string[], edges: { from: string; to: string }[]): Map<string, Point> {
  const pos = new Map<string, Point>(ids.map((id, i) => {
    const r = 18 * Math.sqrt(i + 1);
    const a = i * 2.399963;
    return [id, { x: W / 2 + r * Math.cos(a), y: HT / 2 + r * Math.sin(a) }];
  }));
  const pts = ids.map((id) => pos.get(id)).filter((p): p is Point => p !== undefined);
  const steps = Math.min(STEPS, Math.ceil(PAIRS / Math.max(1, (pts.length * pts.length) / 2)));
  for (let step = 0; step < steps; step++) {
    const cool = 1 - step / steps;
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

function Graph(props: { n: GraphNeeds }) {
  return (
    <Show when={props.n.pages()}>
      {(pages) => <Ready load={pages()}>{() => <Figure n={props.n} pages={(() => { const p = pages(); return p.state === "ready" ? p.value : []; })()} />}</Ready>}
    </Show>
  );
}

function Figure(props: { n: GraphNeeds; pages: readonly GraphPage[] }) {
  /** What the picture depends on, so that something else said of a page doesn't lay it out again. */
  const drawn = createMemo(() => {
    const ids = props.pages.map((p) => p.id);
    const here = new Set(ids);
    return { ids, edges: props.pages.flatMap((p) => p.links.filter((to) => here.has(to)).map((to) => ({ from: p.id, to }))) };
  }, undefined, { equals: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const pos = createMemo(() => layout(drawn().ids, drawn().edges));
  const degree = createMemo(() => {
    const d = new Map<string, number>();
    for (const e of drawn().edges) for (const id of [e.from, e.to]) d.set(id, (d.get(id) ?? 0) + 1);
    return d;
  });
  return (
    <figure class="graph">
      <h1 class="graph-title">Graph view</h1>
      <svg viewBox={`0 0 ${String(W)} ${String(HT)}`} data-nodes={props.pages.length} role="group" aria-label={`Link graph of ${String(props.pages.length)} pages`}>
        <For each={drawn().edges}>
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
        <For each={props.pages}>
          {(page) => {
            const links = () => degree().get(page.id) ?? 0;
            const outside = () => page.links.filter((to) => !pos().has(to)).length;
            return (
              <Show when={pos().get(page.id)}>
                {(p) => (
                  // In a group, since a link on its own is made as one of HTML, which an SVG doesn't draw.
                  <g>
                    <a href={props.n.linkTo(page.id)} class="graph-node" data-state={links() === 0 ? "orphan" : undefined}>
                      <circle cx={p().x} cy={p().y} r={5 + Math.min(6, links())} />
                      <text x={p().x + 12} y={p().y + 4}>
                        {page.name || "Untitled"}
                        {outside() > 0 ? ` ↗${String(outside())}` : ""}
                      </text>
                    </a>
                  </g>
                )}
              </Show>
            );
          }}
        </For>
      </svg>
    </figure>
  );
}
