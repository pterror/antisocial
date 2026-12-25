/**
 * What a space is made of: a tree of regions, each a row, a column or a stack of layers, holding
 * module entries and further regions; and a second tree for the inside of each item. A module entry
 * names a module and carries its options as JSON. A platform is a composition, nothing more; a
 * variant is a different tree. A space carries its composition as its `composition` prop (set by
 * whoever the core lets set it, normally its admins), and a person can keep their own composition of
 * any space, for themselves alone, in their `prefs`. Presets are the compositions a space gets when
 * it carries none.
 *
 * Nothing here knows any module: which names exist and what their options mean is the app's, which
 * loads entries through its own table of modules. A node that is neither a region nor an entry is
 * reported as a problem and left out; it never stops the rest of the composition.
 */
import type { Json } from "../client/protocol.ts";

type Obj = Record<string, Json>;

/** One module in a composition: its name, and its options undecoded. */
export interface Entry {
  /** What tells it from the others through every change to the tree, where something keeps that (`$key` in JSON). */
  key?: string;
  module: string;
  options: Obj;
}

/** How a region's children are laid out: along a row, down a column, as layers over each other, or one at a time under a list of tabs naming each child region by its `label`. */
export type Direction = "row" | "column" | "stack" | "tabs";

/** The ARIA landmarks a region can be, so assistive technology can list a page's parts and go to one. */
export const LANDMARKS = ["main", "navigation", "complementary", "region", "search", "banner", "contentinfo"] as const;
export type Landmark = (typeof LANDMARKS)[number];

/**
 * A named place in the layout. `size` is its extent along its parent's direction, in px (none: it
 * takes what's left). `toggle` names a per-person setting that shows or hides it (shown by default).
 */
export interface Region {
  /** As an entry's. */
  key?: string;
  region: string;
  dir: Direction;
  size: number | null;
  toggle: string | null;
  /** Whether a region with a toggle starts hidden, until the person shows it (an inbox, a panel). */
  hidden?: boolean;
  /** The inside of every item drawn by what's placed in this region, where it isn't the composition's own (a forum channel's posts inside a server). */
  item?: Region;
  /** What the region is called where people choose it or hear it: the tab of a `tabs` region's child, a landmark's name. */
  label?: string;
  /** The landmark the region is, named by its `label`. A page has one `main`; a `region` needs a label to be one. */
  landmark?: Landmark;
  /**
   * Inside items only: the states the item must be in (true) or not be in (false) for the region to
   * be drawn, by name: `focused` (the item opened on its own, on its page or over the page), `mine`
   * (the viewer wrote it), `muted`. A state the app doesn't know is never held.
   */
  when?: Readonly<Record<string, boolean>>;
  children: Node[];
}

export type Node = Region | Entry;

export const isRegion = (n: Node): n is Region => "region" in n;

export interface Composition {
  /** The preset it started from, for stylesheets to key on (`data-composition`). */
  preset: string;
  layout: Region;
  /** The inside of every item the space draws. */
  item: Region;
}

export interface Decoded<T> {
  value: T;
  problems: string[];
}

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function node(v: Json, where: string, problems: string[]): Node | null {
  if (!isObj(v)) {
    problems.push(`${where} isn't an object`);
    return null;
  }
  const { module, $key, ...options } = v;
  if (typeof module !== "string" && typeof v.region === "string") return region(v, where, problems);
  if (typeof module !== "string") {
    problems.push(`${where} names no module or region`);
    return null;
  }
  return { ...(typeof $key === "string" ? { key: $key } : {}), module, options };
}

function region(v: Obj, where: string, problems: string[]): Region {
  const name = typeof v.region === "string" ? v.region : "";
  const dir: Direction = v.dir === "row" || v.dir === "stack" || v.dir === "tabs" ? v.dir : "column";
  const size = typeof v.size === "number" && v.size >= 0 ? v.size : null;
  const toggle = typeof v.toggle === "string" ? v.toggle : null;
  const raw = Array.isArray(v.children) ? v.children : [];
  if (v.children !== undefined && !Array.isArray(v.children)) problems.push(`${where} region ${name}: children must be a list`);
  const children: Node[] = [];
  raw.forEach((c, i) => {
    const n = node(c, `${where}.${name}[${String(i)}]`, problems);
    if (n !== null) children.push(n);
  });
  const item = isObj(v.item) && typeof v.item.region === "string" ? { item: region(v.item, `${where}.${name}.item`, problems) } : {};
  const label = typeof v.label === "string" && v.label !== "" ? v.label : null;
  const landmark = LANDMARKS.find((l) => l === v.landmark) ?? null;
  if (v.landmark !== undefined && landmark === null) problems.push(`${where} region ${name}: landmark must be one of ${LANDMARKS.join(", ")}`);
  let when: Record<string, boolean> | null = null;
  if (v.when !== undefined) {
    const states = isObj(v.when) ? Object.entries(v.when) : null;
    const held = (states ?? []).filter((e): e is [string, boolean] => typeof e[1] === "boolean");
    if (states !== null && held.length === states.length) when = Object.fromEntries(held);
    else problems.push(`${where} region ${name}: when must map item states to true or false`);
  }
  return { ...(typeof v.$key === "string" ? { key: v.$key } : {}), region: name, dir, size, toggle, ...(v.hidden === true ? { hidden: true } : {}), ...(label === null ? {} : { label }), ...(landmark === null ? {} : { landmark }), ...(when === null ? {} : { when }), ...item, children };
}

/** An empty layout, for a composition that says none of its own: navigation, a main column, a side, and the inside of items. */
export function standardLayout(): { layout: Region; item: Region } {
  const r = (name: string, dir: Direction, children: Node[] = []): Region => ({ region: name, dir, size: null, toggle: null, children });
  return {
    layout: r("space", "row", [{ ...r("nav", "row"), landmark: "navigation" }, { ...r("main", "column", [r("header", "row"), r("lead", "column"), r("items", "column"), r("trail", "column")]), landmark: "main" }, { ...r("aside", "column"), landmark: "complementary" }, r("overlay", "stack")]),
    item: r("item", "row", [r("side", "column"), r("content", "column", [r("head", "row"), r("body", "column"), r("foot", "row")])]),
  };
}

/** Finds the region named `name` in a tree. */
export function regionNamed(root: Region, name: string): Region | null {
  if (root.region === name) return root;
  for (const c of root.children) {
    if (!isRegion(c)) continue;
    const found = regionNamed(c, name);
    if (found) return found;
  }
  return null;
}

/** A stored composition, and what couldn't be read of it. */
export function decodeComposition(v: Json | undefined): Decoded<Composition> | null {
  if (v === undefined || v === null) return null;
  const problems: string[] = [];
  if (!isObj(v)) return { value: { preset: "", ...standardLayout() }, problems: ["a composition must be an object"] };
  const preset = typeof v.preset === "string" ? v.preset : "";
  const fallback = standardLayout();
  const layout = isObj(v.layout) && typeof v.layout.region === "string" ? region(v.layout, "layout", problems) : (problems.push("layout must be a region"), fallback.layout);
  const item = isObj(v.item) && typeof v.item.region === "string" ? region(v.item, "item", problems) : fallback.item;
  return { value: { preset, layout, item }, problems };
}

function encodeNode(n: Node): Json {
  const key: Obj = n.key === undefined ? {} : { $key: n.key };
  if (!isRegion(n)) return { ...n.options, ...key, module: n.module };
  const out: Obj = { ...key, region: n.region, dir: n.dir, children: n.children.map(encodeNode) };
  if (n.size !== null) out.size = n.size;
  if (n.toggle !== null) out.toggle = n.toggle;
  if (n.hidden === true) out.hidden = true;
  if (n.item !== undefined) out.item = encodeNode(n.item);
  if (n.label !== undefined) out.label = n.label;
  if (n.landmark !== undefined) out.landmark = n.landmark;
  if (n.when !== undefined) out.when = { ...n.when };
  return out;
}

export function encodeComposition(c: Composition): Json {
  return { preset: c.preset, layout: encodeNode(c.layout), item: encodeNode(c.item) };
}

/** Every entry in a composition, layout first, in tree order; a region's own item tree after the region. */
export function entriesOf(c: Composition): Entry[] {
  const out: Entry[] = [];
  const walk = (r: Region) => {
    for (const n of r.children) {
      if (isRegion(n)) walk(n);
      else out.push(n);
    }
    if (r.item !== undefined) walk(r.item);
  };
  walk(c.layout);
  walk(c.item);
  return out;
}

/** The same tree with every entry passed through `fn`. */
export function mapEntries(c: Composition, fn: (e: Entry) => Entry): Composition {
  const map = (r: Region): Region => ({ ...r, ...(r.item === undefined ? {} : { item: map(r.item) }), children: r.children.map((n) => (isRegion(n) ? map(n) : fn(n))) });
  return { preset: c.preset, layout: map(c.layout), item: map(c.item) };
}

/**
 * `outer` with the region `inner`'s layout is named after replaced by that layout, carrying
 * `inner`'s item tree for what's placed in it: a space shown inside another drawn by its own
 * composition (a forum channel inside a server). `outer` as it is when it has no such region.
 */
export function withInner(outer: Composition, inner: Composition): Composition {
  const target = regionNamed(outer.layout, inner.layout.region);
  if (target === null) return outer;
  const map = (r: Region): Region => (r === target ? { ...inner.layout, item: inner.item } : { ...r, children: r.children.map((n) => (isRegion(n) ? map(n) : n)) });
  return { ...outer, layout: map(outer.layout) };
}
