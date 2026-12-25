/**
 * How a page is arranged for somebody: the site's own composition for it, or the whole one that the
 * space's owner put in its place for everybody (the space's `part` rows, one layout by the name of each
 * preset), and over that what the viewer changed for themselves.
 *
 * A viewer's own arrangement is kept as changes, each to one part by its key, so everything they left
 * alone goes on following the owner. Where both changed the same thing (where a part is, whether it's
 * there, one option of it) the viewer's holds for them. What the owner took out is gone for everybody,
 * with what the viewer put inside it; a part moved into a region that's gone is where the owner has it.
 *
 * The changes are a setting of the viewer's, not `part_mine` rows: those change a row of the space's, and
 * a space that's drawn as the site has it has no rows.
 */
import type { Fields, Json } from "../client/index.ts";
import { decodeComposition, encodeComposition, type Composition, type Decoded } from "../src/composition.ts";

type Obj = Record<string, Json>;

/** A part of a composition as JSON has it, apart from what's inside it. */
interface Part {
  key: string;
  props: Obj;
  /** What's in a region; null for a module. */
  inside: Part[] | null;
  /** The inside of items drawn in this region, where it has its own. */
  item: Part | null;
}

/** One change to a part, or a part added. What's left out of it follows whoever's composition this is a change to. */
export interface Change {
  part: string;
  /** It isn't drawn, nor is what's inside it. */
  gone?: true;
  /** What it is, when it's one that was added. */
  added?: Obj;
  /** Its options, or a region's own properties, that differ; null leaves one out. */
  set?: Obj;
  /** The region it's in, and the part it follows there: null for first. */
  within?: string;
  after?: string | null;
}

/** A row of the `layout` view. */
export interface PartRow {
  id: number;
  module: string;
  within: number | null;
  rank: string;
  options: Fields;
  layout: string;
  mine: boolean;
}

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const without = (v: Obj, ...keys: string[]): Obj => Object.fromEntries(Object.entries(v).filter(([k]) => !keys.includes(k)));
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** A part from its JSON; one with no key gets its name from where it is: `layout/main/feed`, and `~2` for the second there. */
function read(v: Obj, key: string): Part {
  if (typeof v.region !== "string" || v.module !== undefined) return { key, props: without(v, "$key"), inside: null, item: null };
  const { children, item } = v;
  const times = new Map<string, number>();
  const inside = (Array.isArray(children) ? children : []).filter(isObj).map((c) => {
    if (typeof c.$key === "string") return read(c, c.$key);
    const name = `${key}/${typeof c.module === "string" ? c.module : typeof c.region === "string" ? c.region : ""}`;
    const n = (times.get(name) ?? 0) + 1;
    times.set(name, n);
    return read(c, n === 1 ? name : `${name}~${String(n)}`);
  });
  return { key, props: without(v, "$key", "children", "item"), inside, item: isObj(item) ? read(item, typeof item.$key === "string" ? item.$key : `${key}:item`) : null };
}

const write = (p: Part): Obj => ({ ...p.props, $key: p.key, ...(p.inside === null ? {} : { children: p.inside.map(write) }), ...(p.item === null ? {} : { item: write(p.item) }) });

/** The two trees of a composition: what's on the page, and the inside of items. */
const ROOTS = ["layout", "item"] as const;
const treesOf = (c: Composition): Part[] => {
  const v = encodeComposition(c);
  return ROOTS.map((root) => read(isObj(v) && isObj(v[root]) ? v[root] : {}, root));
};
const composed = (preset: string, trees: readonly Part[]): Decoded<Composition> =>
  decodeComposition({ preset, ...Object.fromEntries(trees.map((t) => [t.key, write(t)])) }) ?? { value: { preset, layout: EMPTY, item: EMPTY }, problems: [] };
const EMPTY: Composition["layout"] = { region: "", dir: "column", size: null, toggle: null, children: [] };

/** A composition with a key on every part. */
export const named = (c: Composition): Composition => composed(c.preset, treesOf(c)).value;

/** Every part by its key, with the region it's in. */
function parts(trees: readonly Part[]): Map<string, { part: Part; within: Part | null }> {
  const out = new Map<string, { part: Part; within: Part | null }>();
  const walk = (part: Part, within: Part | null) => {
    out.set(part.key, { part, within });
    for (const p of part.inside ?? []) walk(p, part);
    if (part.item !== null) walk(part.item, null);
  };
  for (const t of trees) walk(t, null);
  return out;
}

/** The most of `at` that already go up, by their index: those needn't move for all of them to be in order. */
function inOrder(at: readonly number[]): Set<number> {
  const best: number[][] = [];
  at.forEach((v, i) => {
    const before = best.slice(0, i).filter((_, j) => (at[j] ?? 0) < v).reduce<number[]>((a, b) => (b.length > a.length ? b : a), []);
    best.push([...before, i]);
  });
  return new Set(best.reduce<number[]>((a, b) => (b.length > a.length ? b : a), []));
}

function differing(from: Obj, to: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(to)) if (!same(from[k], v)) out[k] = v;
  for (const k of Object.keys(from)) if (to[k] === undefined) out[k] = null;
  return out;
}

/** What makes `from` into `to`, by the parts' keys. */
export function changesBetween(from: Composition, to: Composition): Change[] {
  const was = parts(treesOf(from));
  const now = treesOf(to);
  const out: Change[] = [];
  const walk = (region: Part) => {
    const inside = region.inside ?? [];
    const stayed = inside.filter((p) => was.get(p.key)?.within?.key === region.key);
    const places = was.get(region.key)?.part.inside?.map((p) => p.key) ?? [];
    const still = inOrder(stayed.map((p) => places.indexOf(p.key)));
    const settled = new Set(stayed.filter((_, i) => still.has(i)).map((p) => p.key));
    inside.forEach((p, i) => {
      const before = was.get(p.key)?.part;
      const where = { within: region.key, after: inside[i - 1]?.key ?? null };
      if (before === undefined) out.push({ part: p.key, added: { ...p.props, ...(p.item === null ? {} : { item: write(p.item) }) }, ...where });
      else {
        const set = differing(before.props, p.props);
        const change: Change = { part: p.key, ...(Object.keys(set).length === 0 ? {} : { set }), ...(settled.has(p.key) ? {} : where) };
        if (Object.keys(change).length > 1) out.push(change);
      }
      walk(p);
    });
    if (region.item !== null && was.has(region.item.key)) root(region.item);
  };
  const root = (t: Part) => {
    const set = differing(was.get(t.key)?.part.props ?? {}, t.props);
    if (Object.keys(set).length > 0) out.push({ part: t.key, set });
    walk(t);
  };
  now.forEach(root);
  const left = parts(now);
  for (const [key, { within }] of was) if (!left.has(key) && within !== null && left.has(within.key)) out.push({ part: key, gone: true });
  return out;
}

/** `c` with the changes made to it that still can be. */
export function withChanges(c: Composition, changes: readonly Change[]): Decoded<Composition> {
  const trees = treesOf(c);
  const all = parts(trees);
  /** Whether `region` is `part` or somewhere inside it. */
  const isIn = (region: Part, part: Part): boolean => {
    for (let r: Part | null = region; r !== null; r = all.get(r.key)?.within ?? null) if (r === part) return true;
    return false;
  };
  const leave = (part: Part) => {
    const from = all.get(part.key)?.within?.inside;
    if (from != null) from.splice(from.indexOf(part), 1);
  };
  for (const change of changes) {
    const held = all.get(change.part);
    if (change.gone === true) {
      if (held !== undefined) leave(held.part);
      continue;
    }
    if (held === undefined && change.added === undefined) continue;
    const part = held?.part ?? read({ ...change.added }, change.part);
    // Something added before, and so already there, is what it is now.
    if (held !== undefined && change.added !== undefined) part.props = read(change.added, change.part).props;
    if (change.set !== undefined) part.props = Object.fromEntries(Object.entries({ ...part.props, ...change.set }).filter(([, v]) => v !== null));
    const region = change.within === undefined ? undefined : all.get(change.within)?.part;
    if (region?.inside == null || isIn(region, part)) continue;
    if (held !== undefined) leave(part);
    const after = region.inside.findIndex((p) => p.key === change.after);
    region.inside.splice(change.after === null ? 0 : after === -1 ? region.inside.length : after + 1, 0, part);
    all.set(part.key, { part, within: region });
  }
  return composed(c.preset, trees);
}

/** The viewer's changes as their setting has them, for a page the site draws as `preset`. */
export function changesIn(v: Json | undefined, preset: Composition): Change[] {
  // A whole composition: how they were kept before they were changes.
  if (isObj(v) && v.layout !== undefined) {
    const whole = decodeComposition(v)?.value;
    return whole === undefined ? [] : changesBetween(named(preset), named(whole));
  }
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).flatMap((c) => (typeof c.part !== "string" ? [] : [{
    part: c.part,
    ...(c.gone === true ? { gone: true as const } : {}),
    ...(isObj(c.added) ? { added: c.added } : {}),
    ...(isObj(c.set) ? { set: c.set } : {}),
    ...(typeof c.within === "string" ? { within: c.within, after: typeof c.after === "string" ? c.after : null } : {}),
  }]));
}

/** The module a region is kept as among the space's parts. Its own properties are its options, and so is every part's `$key`. */
const REGION = "region";

/** The parts that `set_layout` keeps a composition as. */
export function partsOf(c: Composition): Json[] {
  const part = (p: Part, more: Obj = {}): Json => {
    const { module, ...props } = p.props;
    return { module: p.inside === null ? (module ?? "") : REGION, options: { ...props, $key: p.key, ...more }, parts: [...(p.inside ?? []).map((x) => part(x)), ...(p.item === null ? [] : [part(p.item, { $item: true })])] };
  };
  return treesOf(c).map((t) => part(t));
}

/** How the owner has everybody see a page drawn from `preset`; as the site has it where they changed nothing. */
export function laidOut(preset: Composition, rows: readonly PartRow[]): Decoded<Composition> {
  const those = rows.filter((r) => r.layout === preset.preset && !r.mine).sort((a, b) => (a.rank < b.rank ? -1 : 1));
  if (those.length === 0) return { value: named(preset), problems: [] };
  const part = (row: PartRow): Part => {
    const { $key } = row.options;
    const options = without(row.options, "$key", "$item");
    const region = row.module === REGION;
    const inside = region ? those.filter((r) => r.within === row.id) : [];
    const item = inside.find((r) => r.options.$item === true);
    return {
      key: typeof $key === "string" ? $key : String(row.id),
      props: region ? options : { ...options, module: row.module },
      inside: region ? inside.filter((r) => r !== item).map(part) : null,
      item: item === undefined ? null : part(item),
    };
  };
  return composed(preset.preset, those.filter((r) => r.within === null).map(part));
}
