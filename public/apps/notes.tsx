/** A notes app: a page tree, a block editor, links, backlinks, tags, tables and a graph. */
import { useEffect, useRef, useState } from "preact/hooks";
import { make } from "../../src/inputs.ts";
import { act, splice, textOf, titleOf, useProjection, useThing, type Session, type Thing } from "../api.ts";
import { href, Show } from "../common.tsx";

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
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    setText(saved);
  }, [saved]);
  useEffect(() => {
    if (props.focus) ref.current?.focus();
  }, [props.focus]);
  const save = () => {
    const change = splice(saved, text);
    if (change !== null) void act(props.s, { do: "edit", scope: props.t.id, prop: "text", ...change });
  };
  return (
    <div class="block">
      <span class="bullet">•</span>
      <textarea
        ref={ref}
        rows={1}
        value={text}
        onInput={(e) => {
          setText(e.currentTarget.value);
        }}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
            props.onEnter();
          }
        }}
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
              <button onClick={() => void act(props.s, { do: "copy", scope: p.id, in: props.vault }).then((o) => { if (o.ok && o.made !== undefined) location.hash = href("notes", o.made); })}>Duplicate as new page</button>
            </div>
            {isPage(p) && <Links s={props.s} page={p} vault={props.vault} />}
          </article>
        );
      }}
    </Show>
  );
}

function Graph(props: { s: Session }) {
  const g = useProjection(props.s, "graph", { rel: "links" }, 0);
  return (
    <Show load={g}>
      {(v) => {
        const n = v.things.length;
        const pos = new Map(v.things.map((t, i) => [t.id, { x: 300 + 220 * Math.cos((2 * Math.PI * i) / n), y: 260 + 200 * Math.sin((2 * Math.PI * i) / n) }]));
        return (
          <svg class="graph" viewBox="-80 0 760 520">
            {(v.edges ?? []).map((e) => {
              const a = pos.get(e.from);
              const b = pos.get(e.to);
              return a && b ? <line key={`${e.from}-${e.to}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
            })}
            {v.things.map((t) => {
              const p = pos.get(t.id);
              return p ? (
                <a key={t.id} href={href("notes", t.id)}>
                  <circle cx={p.x} cy={p.y} r={7} />
                  <text x={p.x + 10} y={p.y + 4}>
                    {titleOf(t)}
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
        <button class="link" onClick={() => void act(props.s, make("page", { in: vault, props: { title: "Untitled" }, readers: [`read@${vault}`] })).then((o) => { if (o.ok && o.made !== undefined) location.hash = href("notes", o.made); })}>
          + New page
        </button>
      </nav>
      <main class="notes-main">{props.page === "graph" ? <Graph s={props.s} /> : props.page === null ? <div class="muted pad">Pick a page.</div> : <PageView s={props.s} id={props.page} vault={vault} />}</main>
    </div>
  );
}
