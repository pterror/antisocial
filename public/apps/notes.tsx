/** A notes app: a page tree, a block editor, links, backlinks, tags, tables and a graph. */
import { useTitle } from "../title.ts";
import { go } from "../urls.ts";
import { useEffect, useRef, useState } from "preact/hooks";
import { make } from "../../src/inputs.ts";
import { act, splice, textOf, titleOf, useProjection, useThing, type Session, type Thing } from "../api.ts";
import { href, Show } from "../common.tsx";
import { Editor } from "../text/editor.tsx";

const isPage = (t: Thing) => t.typed?.kind === "page";
const isFolder = (t: Thing) => t.typed?.kind === "place" && (t.typed.place === "journal" || t.typed.place === "database");

function Tree(props: { s: Session; id: string; open: string | null; depth: number }) {
  const t = useThing(props.s, props.id, 1);
  const [expanded, setExpanded] = useState(props.depth < 1);
  return (
    <Show load={t}>
      {(node) => {
        const kids = (node.contains ?? []).filter((c) => isPage(c) || isFolder(c));
        return (
          <div class="tree-node">
            <div class={node.id === props.open ? "tree-row on" : "tree-row"} style={{ paddingLeft: `${String(8 + props.depth * 14)}px` }}>
              <button class="tree-toggle" onClick={() => { setExpanded(!expanded); }} disabled={kids.length === 0}>
                {kids.length === 0 ? "·" : expanded ? "▾" : "▸"}
              </button>
              <a href={href("notes", node.id)} class="tree-link">
                {isFolder(node) ? "▤ " : ""}
                {titleOf(node)}
              </a>
            </div>
            {expanded && kids.map((k) => <Tree key={k.id} s={props.s} id={k.id} open={props.open} depth={props.depth + 1} />)}
          </div>
        );
      }}
    </Show>
  );
}

/** A block's text, edited in place; saved as one splice when it loses focus. */
function Block(props: { s: Session; t: Thing; onEnter: () => void; focus: boolean }) {
  const saved = textOf(props.t);
  const [text, setText] = useState(saved);
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    setText(saved);
  }, [saved]);
  const save = () => {
    const change = splice(saved, latest.current);
    if (change !== null) void act(props.s, { do: "edit", scope: props.t.id, prop: "text", ...change });
  };
  return (
    <div class="block" data-id={props.t.id}>
      <span class="bullet" aria-hidden="true">•</span>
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
    </div>
  );
}

function Table(props: { s: Session; t: Thing }) {
  const columns = props.t.typed?.kind === "place" ? props.t.typed.columns : [];
  const rows = (props.t.contains ?? []).filter(isPage);
  return (
    <table class="db">
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            {columns.map((c) => (
              <td key={c}>{c === "title" ? <a href={href("notes", r.id)}>{titleOf(r)}</a> : cellText(r, c)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A database column is a prop the database names; it has no type the core knows, so it shows as text. */
function cellText(r: Thing, column: string): string {
  const v = r.props?.[column];
  return typeof v === "string" || typeof v === "number" ? String(v) : "";
}

function Links(props: { s: Session; page: Thing; vault: string }) {
  const back = useProjection(props.s, "backlinks", { scope: props.page.id, rel: "links" }, 1);
  const pages = useProjection(props.s, "held", { kind: "page" }, 0);
  const [pick, setPick] = useState("");
  const outgoing = (props.page.relations ?? []).filter((r) => r.rel === "links");
  const tags = (props.page.relations ?? []).filter((r) => r.rel === "tagged");
  return (
    <div class="links">
      {tags.length > 0 && (
        <div class="tags">
          {tags.map((t) => (
            <span key={t.to.id} class="tag">
              #{t.to.name}
            </span>
          ))}
        </div>
      )}
      <div class="links-row">
        <span class="muted small">Links to:</span>
        {outgoing.map((r) => (
          <a key={r.to.id} class="wikilink" href={href("notes", r.to.id)}>
            [[{r.to.name}]]
          </a>
        ))}
        <select
          value={pick}
          onChange={(e) => {
            const to = e.currentTarget.value;
            setPick("");
            if (to !== "") void act(props.s, { do: "relate", scope: props.page.id, rel: "links", to });
          }}
        >
          <option value="">+ link a page…</option>
          <Show load={pages}>
            {(v) => (
              <>
                {v.things
                  .filter((p) => p.id !== props.page.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {titleOf(p)}
                    </option>
                  ))}
              </>
            )}
          </Show>
        </select>
      </div>
      <h4>Linked references</h4>
      <Show load={back}>
        {(v) =>
          v.things.length === 0 ? (
            <div class="muted small">No other page links here.</div>
          ) : (
            <>
              {v.things.map((p) => (
                <a key={p.id} class="backlink" href={href("notes", p.id)}>
                  <b>{titleOf(p)}</b>
                  <span class="muted small">{(p.contains ?? []).map(textOf).find((x) => x !== "") ?? ""}</span>
                </a>
              ))}
            </>
          )
        }
      </Show>
    </div>
  );
}

function PageView(props: { s: Session; id: string; vault: string }) {
  const t = useThing(props.s, props.id, 2);
  const [focus, setFocus] = useState<string | null>(null);
  useTitle(t.state === "ready" ? titleOf(t.value) : "loam");
  return (
    <Show load={t}>
      {(p) => {
        const blocks = (p.contains ?? []).filter((c) => c.typed?.kind === "block");
        const addAfter = async (index: number) => {
          const made = await act(props.s, make("block", { in: p.id, props: { text: "" }, readers: [`read@${p.id}`] }));
          if (!made.ok || made.made === undefined) return;
          const ids = blocks.map((b) => b.id);
          ids.splice(index + 1, 0, made.made);
          await act(props.s, { do: "set", scope: p.id, prop: "order", value: ids });
          setFocus(made.made);
        };
        return (
          <article class="page">
            <input
              class="page-title"
              value={titleOf(p)}
              onChange={(e) => void act(props.s, { do: "set", scope: p.id, prop: isPage(p) ? "title" : "name", value: e.currentTarget.value })}
            />
            {p.typed?.kind === "page" && p.typed.day !== null && <div class="muted small">Daily note</div>}
            {p.typed?.kind === "place" && p.typed.place === "database" ? (
              <Table s={props.s} t={p} />
            ) : (
              <>
                {blocks.map((b, i) => (
                  <Block key={b.id} s={props.s} t={b} focus={focus === b.id} onEnter={() => void addAfter(i)} />
                ))}
                <button class="link add-block" onClick={() => void addAfter(blocks.length - 1)}>
                  + Add a block
                </button>
              </>
            )}
            <div class="row">
              <button onClick={() => void act(props.s, make("page", { in: p.id, props: { title: "Untitled" }, readers: [`read@${p.id}`] }))}>+ Sub-page</button>
              <button onClick={() => void act(props.s, { do: "copy", scope: p.id, in: props.vault }).then((o) => { if (o.ok && o.made !== undefined) go(href("notes", o.made)); })}>Duplicate as new page</button>
            </div>
            {isPage(p) && <Links s={props.s} page={p} vault={props.vault} />}
          </article>
        );
      }}
    </Show>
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

function Graph(props: { s: Session; vault: string }) {
  const g = useProjection(props.s, "graph", { scope: props.vault, kind: "page", rel: "links" }, 0);
  return (
    <Show load={g}>
      {(v) => {
        const edges = v.edges ?? [];
        const pos = layout(v.ids, edges);
        const degree = new Map<string, number>();
        for (const e of edges) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) ?? 0) + 1);
        return (
          <svg class="graph" viewBox={`0 0 ${String(W)} ${String(HT)}`} data-nodes={v.ids.length}>
            {edges.map((e) => {
              const a = pos.get(e.from);
              const b = pos.get(e.to);
              return a && b ? <line key={`${e.from}-${e.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
            })}
            {v.things.map((t) => {
              const p = pos.get(t.id);
              const out = v.outside?.[t.id] ?? 0;
              return p ? (
                <a key={t.id} href={href("notes", t.id)} class={(degree.get(t.id) ?? 0) === 0 ? "orphan" : ""}>
                  <circle cx={p.x} cy={p.y} r={5 + Math.min(6, degree.get(t.id) ?? 0)} />
                  <text x={p.x + 12} y={p.y + 4}>
                    {titleOf(t)}
                    {out > 0 ? ` ↗${String(out)}` : ""}
                  </text>
                </a>
              ) : null;
            })}
          </svg>
        );
      }}
    </Show>
  );
}

export function Notes(props: { s: Session; page: string | null }) {
  useTitle(props.page === "graph" ? "Graph · loam" : props.page === null ? "loam" : "");
  const me = useThing(props.s, props.s.as, 0);
  const vault = me.state === "ready" && me.value.typed?.kind === "being" ? me.value.typed.notes : null;
  const [search, setSearch] = useState("");
  const pages = useProjection(props.s, "held", { kind: "page" }, 0);
  if (me.state === "ready" && vault === null) return <div class="muted pad">This persona has no notes yet.</div>;
  if (vault === null) return <div class="muted pad">Loading…</div>;
  const found = search === "" || pages.state !== "ready" ? [] : pages.value.things.filter((p) => titleOf(p).toLowerCase().includes(search.toLowerCase()));
  return (
    <div class="notes">
      <nav class="notes-side">
        <input class="search" placeholder="Search pages" value={search} onInput={(e) => { setSearch(e.currentTarget.value); }} />
        {found.map((p) => (
          <a key={p.id} class="tree-row" href={href("notes", p.id)}>
            {titleOf(p)}
          </a>
        ))}
        <a class={props.page === "graph" ? "tree-row on" : "tree-row"} href={href("notes", "graph")}>
          ◎ Graph view
        </a>
        <Tree s={props.s} id={vault} open={props.page} depth={0} />
        <button class="link" onClick={() => void act(props.s, make("page", { in: vault, props: { title: "Untitled" }, readers: [`read@${vault}`] })).then((o) => { if (o.ok && o.made !== undefined) go(href("notes", o.made)); })}>
          + New page
        </button>
      </nav>
      <main class="notes-main">{props.page === "graph" ? <Graph s={props.s} vault={vault} /> : props.page === null ? <div class="muted pad">Pick a page.</div> : <PageView s={props.s} id={props.page} vault={vault} />}</main>
    </div>
  );
}
