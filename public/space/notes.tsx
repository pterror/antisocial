/** Modules about pages: a tree of them, a page's blocks, links between pages, tables of pages, the link graph. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { ModuleEntry } from "../../src/composition.ts";
import { make } from "../../src/inputs.ts";
import { act, splice, textOf, titleOf, useProjection, useThing, type Thing } from "../api.ts";
import { Empty, Show } from "../common.tsx";
import { Editor } from "../text/editor.tsx";
import { go } from "../urls.ts";
import type { Ctx, ModuleDef } from "./ctx.ts";

type E<K extends ModuleEntry["module"]> = Extract<ModuleEntry, { module: K }>;

const isPage = (t: Thing) => t.typed?.kind === "page";
const isDatabase = (t: Thing | null) => t?.typed?.kind === "place" && t.typed.place === "database";

function TreeNode(props: { ctx: Ctx; o: E<"tree">; id: string; depth: number }) {
  const { ctx } = props;
  const t = useThing(ctx.s, props.id, 1);
  const [expanded, setExpanded] = useState(props.depth < 1);
  return (
    <Show load={t}>
      {(node) => {
        const kids = (node.contains ?? []).filter((c) => props.o.kinds.includes(c.kind ?? ""));
        return (
          <li class="tree-node" aria-expanded={kids.length === 0 ? undefined : expanded} data-kind={node.kind}>
            <span class="tree-row" style={{ "--depth": String(props.depth) }}>
              <button type="button" class="tree-toggle" aria-label={expanded ? "Collapse" : "Expand"} disabled={kids.length === 0} onClick={() => { setExpanded(!expanded); }} />
              <a class="tree-link" href={ctx.links.sub(node.id)} aria-current={node.id === ctx.target?.id ? "page" : undefined}>
                {titleOf(node)}
              </a>
            </span>
            {expanded && kids.length > 0 && (
              <ul role="group">
                {kids.map((k) => (
                  <TreeNode key={k.id} ctx={ctx} o={props.o} id={k.id} depth={props.depth + 1} />
                ))}
              </ul>
            )}
          </li>
        );
      }}
    </Show>
  );
}

function Tree(props: { ctx: Ctx; o: E<"tree"> }) {
  const { ctx } = props;
  const vault = ctx.space.id;
  const [search, setSearch] = useState("");
  const pages = useProjection(ctx.s, "held", { kind: "page" }, 0);
  const found = search === "" || pages.state !== "ready" ? [] : pages.value.things.filter((p) => titleOf(p).toLowerCase().includes(search.toLowerCase()));
  return (
    <nav class="tree" aria-label="Pages">
      <input class="tree-search" type="search" aria-label="Search pages" placeholder="Search pages" value={search} onInput={(e) => { setSearch(e.currentTarget.value); }} />
      {found.length > 0 && (
        <ul class="tree-found">
          {found.map((p) => (
            <li key={p.id}>
              <a class="tree-link" href={ctx.links.sub(p.id)}>
                {titleOf(p)}
              </a>
            </li>
          ))}
        </ul>
      )}
      <a class="tree-home" href={ctx.links.space(vault)} aria-current={ctx.target === null ? "page" : undefined}>
        Graph view
      </a>
      <ul role="tree">
        {(ctx.space.contains ?? [])
          .filter((c) => props.o.kinds.includes(c.kind ?? ""))
          .map((c) => (
            <TreeNode key={c.id} ctx={ctx} o={props.o} id={c.id} depth={0} />
          ))}
      </ul>
      <button
        type="button"
        class="tree-new"
        onClick={() => void act(ctx.s, make("page", { in: vault, props: { title: "Untitled" }, readers: [`read@${vault}`] })).then((o) => { if (o.ok && o.made !== undefined) go(ctx.links.sub(o.made)); })}
      >
        New page
      </button>
    </nav>
  );
}

/** A block's text, edited in place; saved as one splice when it loses focus. */
function Block(props: { ctx: Ctx; t: Thing; onEnter: () => void; focus: boolean }) {
  const saved = textOf(props.t);
  const [text, setText] = useState(saved);
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    setText(saved);
  }, [saved]);
  const save = () => {
    const change = splice(saved, latest.current);
    if (change !== null) void act(props.ctx.s, { do: "edit", scope: props.t.id, prop: "text", ...change });
  };
  return (
    <li class="block" data-id={props.t.id}>
      <Editor
        name="block"
        label="Block"
        placeholder="Type, or press Enter for a new block"
        value={text}
        onChange={(v) => {
          latest.current = v;
          setText(v);
        }}
        onBlur={save}
        enter="submit"
        onSubmit={() => {
          save();
          props.onEnter();
        }}
        autofocus={props.focus}
      />
    </li>
  );
}

function Blocks(props: { ctx: Ctx }) {
  const { ctx } = props;
  const p = ctx.target;
  const [focus, setFocus] = useState<string | null>(null);
  if (p === null || isDatabase(p)) return null;
  const blocks = (p.contains ?? []).filter((c) => c.typed?.kind === "block");
  const addAfter = async (index: number) => {
    const made = await act(ctx.s, make("block", { in: p.id, props: { text: "" }, readers: [`read@${p.id}`] }));
    if (!made.ok || made.made === undefined) return;
    const ids = blocks.map((b) => b.id);
    ids.splice(index + 1, 0, made.made);
    await act(ctx.s, { do: "set", scope: p.id, prop: "order", value: ids });
    setFocus(made.made);
  };
  return (
    <article class="page">
      <input class="page-title" aria-label="Title" value={titleOf(p)} onChange={(e) => void act(ctx.s, { do: "set", scope: p.id, prop: isPage(p) ? "title" : "name", value: e.currentTarget.value })} />
      {p.typed?.kind === "page" && p.typed.day !== null && <p class="page-day">Daily note</p>}
      <ul class="blocks">
        {blocks.map((b, i) => (
          <Block key={b.id} ctx={ctx} t={b} focus={focus === b.id} onEnter={() => void addAfter(i)} />
        ))}
      </ul>
      <menu class="page-actions">
        <li>
          <button type="button" onClick={() => void addAfter(blocks.length - 1)}>
            Add a block
          </button>
        </li>
        <li>
          <button type="button" onClick={() => void act(ctx.s, make("page", { in: p.id, props: { title: "Untitled" }, readers: [`read@${p.id}`] }))}>
            Sub-page
          </button>
        </li>
        <li>
          <button type="button" onClick={() => void act(ctx.s, { do: "copy", scope: p.id, in: ctx.space.id }).then((o) => { if (o.ok && o.made !== undefined) go(ctx.links.sub(o.made)); })}>
            Duplicate as new page
          </button>
        </li>
      </menu>
    </article>
  );
}

/** A database column is a prop the database names; it has no type the core knows, so it shows as text. */
function cellText(r: Thing, column: string): string {
  const v = r.props?.[column];
  return typeof v === "string" || typeof v === "number" ? String(v) : "";
}

function Table(props: { ctx: Ctx }) {
  const t = props.ctx.target;
  if (t === null || !isDatabase(t) || t.typed?.kind !== "place") return null;
  const columns = t.typed.columns;
  const rows = (t.contains ?? []).filter(isPage);
  return (
    <table class="table">
      <caption>{titleOf(t)}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            {columns.map((c) => (
              <td key={c}>{c === "title" ? <a href={props.ctx.links.sub(r.id)}>{titleOf(r)}</a> : cellText(r, c)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Links(props: { ctx: Ctx; o: E<"links"> }) {
  const { ctx, o } = props;
  const page = ctx.target;
  const back = useProjection(ctx.s, "backlinks", page === null ? null : { scope: page.id, rel: o.rel }, 1);
  const pages = useProjection(ctx.s, "held", { kind: "page" }, 0);
  if (page === null || !isPage(page)) return null;
  const outgoing = (page.relations ?? []).filter((r) => r.rel === o.rel);
  const tags = (page.relations ?? []).filter((r) => r.rel === "tagged");
  return (
    <section class="links" aria-label="Links">
      {tags.length > 0 && (
        <ul class="tags">
          {tags.map((t) => (
            <li key={t.to.id} class="tag">
              {t.to.name}
            </li>
          ))}
        </ul>
      )}
      <h2 class="links-label">Links to</h2>
      <ul class="links-out">
        {outgoing.map((r) => (
          <li key={r.to.id}>
            <a class="link" href={ctx.links.sub(r.to.id)}>
              {r.to.name}
            </a>
          </li>
        ))}
        <li>
          <select class="links-add" aria-label="Link a page" value="" onChange={(e) => { const to = e.currentTarget.value; if (to !== "") void act(ctx.s, { do: "relate", scope: page.id, rel: o.rel, to }); }}>
            <option value="">Link a page…</option>
            {pages.state === "ready" &&
              pages.value.things
                .filter((p) => p.id !== page.id)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {titleOf(p)}
                  </option>
                ))}
          </select>
        </li>
      </ul>
      <h2 class="links-label">Linked references</h2>
      <Show load={back}>
        {(v) =>
          v.things.length === 0 ? (
            <Empty>No other page links here.</Empty>
          ) : (
            <ul class="backlinks">
              {v.things.map((p) => (
                <li key={p.id}>
                  <a class="backlink" href={ctx.links.sub(p.id)}>
                    <span class="backlink-title">{titleOf(p)}</span>
                    <span class="backlink-excerpt">{(p.contains ?? []).map(textOf).find((x) => x !== "") ?? ""}</span>
                  </a>
                </li>
              ))}
            </ul>
          )
        }
      </Show>
    </section>
  );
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

function Graph(props: { ctx: Ctx; o: E<"graph"> }) {
  const { ctx, o } = props;
  const g = useProjection(ctx.s, "graph", ctx.target === null ? { scope: ctx.space.id, kind: o.kind, rel: o.rel } : null, 0);
  if (ctx.target !== null) return null;
  return (
    <Show load={g}>
      {(v) => {
        const edges = v.edges ?? [];
        const pos = layout(v.ids, edges);
        const degree = new Map<string, number>();
        for (const e of edges) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) ?? 0) + 1);
        return (
          <figure class="graph">
            <svg viewBox={`0 0 ${String(W)} ${String(HT)}`} data-nodes={v.ids.length} role="img" aria-label={`Link graph of ${String(v.ids.length)} pages`}>
              {edges.map((e) => {
                const a = pos.get(e.from);
                const b = pos.get(e.to);
                return a && b ? <line key={`${e.from}-${e.to}`} class="graph-edge" x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
              })}
              {v.things.map((t) => {
                const p = pos.get(t.id);
                const out = v.outside?.[t.id] ?? 0;
                return p ? (
                  <a key={t.id} href={ctx.links.sub(t.id)} class="graph-node" data-state={(degree.get(t.id) ?? 0) === 0 ? "orphan" : undefined}>
                    <circle cx={p.x} cy={p.y} r={5 + Math.min(6, degree.get(t.id) ?? 0)} />
                    <text x={p.x + 12} y={p.y + 4}>
                      {titleOf(t)}
                      {out > 0 ? ` ↗${String(out)}` : ""}
                    </text>
                  </a>
                ) : null;
              })}
            </svg>
          </figure>
        );
      }}
    </Show>
  );
}

export const noteModules = {
  tree: { space: [{ region: "nav", Part: Tree }], target: (ctx) => ctx.sub },
  blocks: { space: [{ region: "items", Part: Blocks }] },
  table: { space: [{ region: "items", Part: Table }] },
  links: { space: [{ region: "trail", Part: Links }] },
  graph: { space: [{ region: "items", Part: Graph }] },
} satisfies { [K in "tree" | "blocks" | "table" | "links" | "graph"]: ModuleDef<E<K>> };
