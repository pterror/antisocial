/** Pages and folders under the space, as a tree; choosing one shows it. */
import { useState } from "preact/hooks";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { titleOf, type Thing } from "../../things.ts";
import { Show } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { useRead } from "../read.ts";

export interface TreeOptions {
  kinds: string[];
}

export const treeOptions = options({
  kinds: opt.texts(["page"]),
});

export const decodeTree = (o: Obj): TreeOptions => treeOptions.decode(o);

/** The page shown is the one the route chose; none shows the vault itself. */
export const treeTarget = (_o: TreeOptions, at: { sub: string | null }): string | null => at.sub;

export interface TreeNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  go: (url: string) => void;
  space: () => Thing;
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
  linkToSpace: (space: string) => string;
}

export function tree(o: TreeOptions, n: TreeNeeds) {
  return { draw: () => <Tree o={o} n={n} /> };
}

function TreeNode(props: { n: TreeNeeds; o: TreeOptions; id: string; depth: number }) {
  const { n } = props;
  const t = useRead(n.changes, n.thing, [props.id, 1]);
  const [expanded, setExpanded] = useState(props.depth < 1);
  return (
    <Show load={t}>
      {(node) => {
        const kids = (node.contains ?? []).filter((c) => props.o.kinds.includes(c.kind ?? ""));
        return (
          <li class="tree-node" aria-expanded={kids.length === 0 ? undefined : expanded} data-kind={node.kind}>
            <span class="tree-row" style={{ "--depth": String(props.depth) }}>
              <button type="button" class="tree-toggle" aria-label={expanded ? "Collapse" : "Expand"} disabled={kids.length === 0} onClick={() => { setExpanded(!expanded); }} />
              <a class="tree-link" href={n.linkTo(node.id)} aria-current={node.id === n.shown()?.id ? "page" : undefined}>
                {titleOf(node)}
              </a>
            </span>
            {expanded && kids.length > 0 && (
              <ul role="group">
                {kids.map((k) => (
                  <TreeNode key={k.id} n={n} o={props.o} id={k.id} depth={props.depth + 1} />
                ))}
              </ul>
            )}
          </li>
        );
      }}
    </Show>
  );
}

function Tree(props: { n: TreeNeeds; o: TreeOptions }) {
  const { n } = props;
  const vault = n.space();
  const [search, setSearch] = useState("");
  const pages = useRead(n.changes, n.held, ["page", 0]);
  const found = search === "" || pages.state !== "ready" ? [] : pages.value.filter((p) => titleOf(p).toLowerCase().includes(search.toLowerCase()));
  return (
    <nav class="tree" aria-label="Pages">
      <input class="tree-search" type="search" aria-label="Search pages" placeholder="Search pages" value={search} onInput={(e) => { setSearch(e.currentTarget.value); }} />
      {found.length > 0 && (
        <ul class="tree-found">
          {found.map((p) => (
            <li key={p.id}>
              <a class="tree-link" href={n.linkTo(p.id)}>
                {titleOf(p)}
              </a>
            </li>
          ))}
        </ul>
      )}
      <a class="tree-home" href={n.linkToSpace(vault.id)} aria-current={n.shown() === null ? "page" : undefined}>
        Graph view
      </a>
      <ul role="tree">
        {(vault.contains ?? [])
          .filter((c) => props.o.kinds.includes(c.kind ?? ""))
          .map((c) => (
            <TreeNode key={c.id} n={n} o={props.o} id={c.id} depth={0} />
          ))}
      </ul>
      <button
        type="button"
        class="tree-new"
        onClick={() => void n.act(make("page", { in: vault.id, props: { title: "Untitled" }, readers: [`read@${vault.id}`] })).then((o) => { if (o.ok && o.made !== undefined) n.go(n.linkTo(o.made)); })}
      >
        New page
      </button>
    </nav>
  );
}
