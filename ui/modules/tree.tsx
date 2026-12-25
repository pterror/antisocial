/** The pages of a notebook, and those in them, as a tree; choosing one shows it. */
import { createSignal, For, Show } from "solid-js";
import { Ready } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Loaded } from "../../public/space/read.ts";

export const treeOptions = options({
  /** Which are listed. */
  kinds: opt.texts(["page"]),
});

export type TreeOptions = ReturnType<typeof treeOptions.decode>;

/** A page, by where it's listed: one in two places is there twice. */
export interface TreePage {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  /** Those in it; none while that isn't known. */
  readonly pages: readonly TreePage[];
}

export interface TreeNeeds {
  pages: () => Loaded<readonly TreePage[]>;
  shown: () => string | null;
  linkTo: (page: string) => string;
  /** Where the notebook as a whole is shown. */
  home: () => string;
  /** Makes a page in the notebook, and goes there. */
  add: () => Promise<Answered>;
}

export function tree(o: TreeOptions, n: TreeNeeds) {
  return { draw: () => <Tree o={o} n={n} /> };
}

function TreeNode(props: { o: TreeOptions; n: TreeNeeds; page: TreePage; depth: number }) {
  const { n } = props;
  const [expanded, setExpanded] = createSignal(props.depth < 1);
  const inside = () => props.page.pages.filter((p) => props.o.kinds.includes(p.kind));
  const name = () => props.page.name || "Untitled";
  return (
    <li class="tree-node" data-expanded={inside().length === 0 ? undefined : String(expanded())} data-kind={props.page.kind}>
      <span class="tree-row" style={{ "--depth": String(props.depth) }}>
        <button type="button" class="tree-toggle" aria-label={`Pages in ${name()}`} aria-expanded={inside().length === 0 ? undefined : expanded()} disabled={inside().length === 0} onClick={() => { setExpanded(!expanded()); }} />
        <a class="tree-link" href={n.linkTo(props.page.id)} aria-current={props.page.id === n.shown() ? "page" : undefined}>
          {name()}
        </a>
      </span>
      <Show when={expanded() && inside().length > 0}>
        <ul>
          <For each={inside()}>{(p) => <TreeNode o={props.o} n={n} page={p} depth={props.depth + 1} />}</For>
        </ul>
      </Show>
    </li>
  );
}

function Tree(props: { o: TreeOptions; n: TreeNeeds }) {
  const { n } = props;
  const making = useFailure();
  return (
    <nav class="tree" aria-label="Pages">
      <a class="tree-home" href={n.home()} aria-current={n.shown() === null ? "page" : undefined}>
        Graph view
      </a>
      <Ready load={n.pages()}>
        {() => (
          <ul>
            <For each={(() => { const p = n.pages(); return p.state === "ready" ? p.value.filter((x) => props.o.kinds.includes(x.kind)) : []; })()}>{(p) => <TreeNode o={props.o} n={n} page={p} depth={0} />}</For>
          </ul>
        )}
      </Ready>
      <button type="button" class="tree-new" onClick={() => { void making.attempt(n.add()); }}>
        New page
      </button>
      <Failed reason={making.failed()} />
    </nav>
  );
}
