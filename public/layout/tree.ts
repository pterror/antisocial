/**
 * Edits to a composition's trees, each a pure function from one composition to the next, by path.
 * A path names a tree (`layout` or `item`) and the child index at each level below its root; written
 * out (`layout/0/2`) it's how the drawn space marks each region and entry for the editor.
 */
import { isRegion, type Composition, type Direction, type Entry, type Node, type Region } from "../../src/composition.ts";
import type { Json } from "../../src/actions.ts";

export type TreeName = "layout" | "item";

export interface Path {
  tree: TreeName;
  at: readonly number[];
}

export const pathText = (p: Path): string => [p.tree, ...p.at.map(String)].join("/");

export function parsePath(text: string): Path | null {
  const [tree, ...rest] = text.split("/");
  if (tree !== "layout" && tree !== "item") return null;
  const at = rest.map(Number);
  return at.every((n) => Number.isInteger(n) && n >= 0) ? { tree, at } : null;
}

export const samePath = (a: Path | null, b: Path | null): boolean => a !== null && b !== null && pathText(a) === pathText(b);

export function nodeAt(c: Composition, p: Path): Node | null {
  let node: Node = c[p.tree];
  for (const i of p.at) {
    if (!isRegion(node)) return null;
    const next: Node | undefined = node.children[i];
    if (next === undefined) return null;
    node = next;
  }
  return node;
}

/** The same composition with the node at `p` replaced by what `fn` makes of it. */
function update(c: Composition, p: Path, fn: (n: Node) => Node | null): Composition {
  const go = (node: Node, at: readonly number[]): Node | null => {
    if (at.length === 0) return fn(node);
    if (!isRegion(node)) return node;
    const [i, ...rest] = at;
    const children: Node[] = [];
    node.children.forEach((child, j) => {
      const out = j === i ? go(child, rest) : child;
      if (out !== null) children.push(out);
    });
    return { ...node, children };
  };
  const root = go(c[p.tree], p.at);
  return root !== null && isRegion(root) ? { ...c, [p.tree]: root } : c;
}

export const remove = (c: Composition, p: Path): Composition => (p.at.length === 0 ? c : update(c, p, () => null));

export function insert(c: Composition, region: Path, index: number, node: Node): Composition {
  return update(c, region, (r) => {
    if (!isRegion(r)) return r;
    const children = [...r.children];
    children.splice(Math.max(0, Math.min(index, children.length)), 0, node);
    return { ...r, children };
  });
}

const isPrefix = (a: readonly number[], b: readonly number[]) => a.length <= b.length && a.every((x, i) => b[i] === x);

/** Moves the node at `from` to `index` in the region at `to`, counting `index` as the region is before the move. */
export function move(c: Composition, from: Path, to: Path, index: number): Composition {
  const node = nodeAt(c, from);
  if (node === null || from.at.length === 0) return c;
  if (from.tree === to.tree && isPrefix(from.at, to.at)) return c;
  let target = to;
  let at = index;
  if (from.tree === to.tree) {
    const parent = from.at.slice(0, -1);
    const i = from.at[from.at.length - 1] ?? 0;
    if (parent.length === to.at.length && isPrefix(parent, to.at) && i < at) at -= 1;
    // A region after the moved node among its siblings shifts down by one once the node is out.
    if (isPrefix(parent, to.at) && to.at.length > parent.length && (to.at[parent.length] ?? 0) > i) {
      const shifted = [...to.at];
      shifted[parent.length] = (shifted[parent.length] ?? 1) - 1;
      target = { tree: to.tree, at: shifted };
    }
  }
  return insert(remove(c, from), target, at, node);
}

export function setOptions(c: Composition, p: Path, options: Record<string, Json>): Composition {
  return update(c, p, (n) => (isRegion(n) ? n : { module: n.module, options }));
}

export function setRegion(c: Composition, p: Path, change: Partial<Pick<Region, "region" | "dir" | "size" | "toggle" | "hidden" | "label">>): Composition {
  return update(c, p, (n) => (isRegion(n) ? { ...n, ...change } : n));
}

export const newRegion = (name: string, dir: Direction): Region => ({ region: name, dir, size: null, toggle: null, children: [] });

export const newEntry = (module: string): Entry => ({ module, options: {} });

/** The path of every node in tree order, with its depth, for an outline. */
export function walk(c: Composition, tree: TreeName): { path: Path; node: Node; depth: number }[] {
  const out: { path: Path; node: Node; depth: number }[] = [];
  const go = (node: Node, at: number[]) => {
    out.push({ path: { tree, at }, node, depth: at.length });
    if (isRegion(node)) node.children.forEach((child, i) => { go(child, [...at, i]); });
  };
  go(c[tree], []);
  return out;
}
