/** Pages and folders under the space, as a tree; choosing one shows it. */
import { createSignal, For, Show } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { titleOf, type Thing } from "../../things.ts";
import { Ready } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";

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
  const t = createRead(n.changes, n.thing, () => [props.id, 1]);
  const [expanded, setExpanded] = createSignal(props.depth < 1);
  return (
    <Ready load={t()}>
      {(node) => {
        const kids = () => (node.contains ?? []).filter((c) => props.o.kinds.includes(c.kind ?? ""));
        return (
          <li class="tree-node" data-expanded={kids().length === 0 ? undefined : String(expanded())} data-kind={node.kind}>
            <span class="tree-row" style={{ "--depth": String(props.depth) }}>
              <button type="button" class="tree-toggle" aria-label={`Pages in ${titleOf(node)}`} aria-expanded={kids().length === 0 ? undefined : expanded()} disabled={kids().length === 0} onClick={() => { setExpanded(!expanded()); }} />
              <a class="tree-link" href={n.linkTo(node.id)} aria-current={node.id === n.shown()?.id ? "page" : undefined}>
                {titleOf(node)}
              </a>
            </span>
            <Show when={expanded() && kids().length > 0}>
              <ul>
                <For each={kids()}>{(k) => <TreeNode n={n} o={props.o} id={k.id} depth={props.depth + 1} />}</For>
              </ul>
            </Show>
          </li>
        );
      }}
    </Ready>
  );
}

function Tree(props: { n: TreeNeeds; o: TreeOptions }) {
  const { n } = props;
  const making = useFailure();
  return (
    <nav class="tree" aria-label="Pages">
      <a class="tree-home" href={n.linkToSpace(n.space().id)} aria-current={n.shown() === null ? "page" : undefined}>
        Graph view
      </a>
      <ul>
        <For each={(n.space().contains ?? []).filter((c) => props.o.kinds.includes(c.kind ?? ""))}>{(c) => <TreeNode n={n} o={props.o} id={c.id} depth={0} />}</For>
      </ul>
      <button
        type="button"
        class="tree-new"
        onClick={() => {
          const vault = n.space().id;
          void making.attempt(n.act(make("page", { in: vault, props: { title: "Untitled" }, readers: [`read@${vault}`] }))).then((o) => {
            if (o.ok && o.made !== undefined) n.go(n.linkTo(o.made));
          });
        }}
      >
        New page
      </button>
      <Failed reason={making.failed()} />
    </nav>
  );
}
