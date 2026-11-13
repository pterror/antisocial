/**
 * Views: read-only functions of one replica's state, as seen by one reader. They own no data and
 * never act. Every platform's screens are these same projections (items, tallies, chains, feeds,
 * backlinks, tables) over different things. Whether the reader may still read something (a grant
 * that has run out, a revoke) is the core's call, made here against this replica.
 */
import type { Identity, State } from "./core.ts";
import type { Device } from "./device.ts";

type Json = State["props"][string];

export interface Thing {
  id: string;
  held: boolean;
  kind?: string;
  name?: string;
  owner?: Named;
  props?: Record<string, Json>;
  /** What's in it: items born in it and things placed in it, in order, each viewed to one less depth. */
  contains?: Thing[];
  relations?: { rel: string; to: Named; pinned: boolean }[];
  roles?: { principal: Named; roles: string[] }[];
  history?: { verb: string; by: string; at: number }[];
  rejected?: { op: string; reason: string }[];
  waiting?: number;
  linkedTo?: Named[];
  invitations?: Named[];
}

export interface Named {
  id: string;
  name: string;
}

/** What a principal string means, in words, as far as this replica can tell. */
export function principalName(device: Device, p: string): string {
  if (p === "*") return "anyone";
  const at = p.indexOf("@");
  if (at > 0) {
    const role = p.slice(0, at);
    const rest = p.slice(at + 1);
    if (rest.startsWith("related")) return `${role}ers of whatever ${rest === "related" ? "relates to" : "contains"} it`;
    const target = rest.startsWith("tree:") ? rest.slice(5) : rest;
    return `${role}ers of ${nameOf(device, target)}`;
  }
  if (p.startsWith("key:")) return `key ${p.slice(4, 10)}…`;
  return nameOf(device, p);
}

export function nameOf(device: Device, id: string): string {
  const s = device.world.state(id);
  if (!s) return `${id.slice(0, 8)}… (not here)`;
  for (const k of ["name", "title"]) {
    const v = s.props[k];
    if (typeof v === "string" && v !== "") return v;
  }
  const text = s.props.text;
  if (typeof text === "string" && text !== "") return text.length > 40 ? `${text.slice(0, 40)}…` : text;
  return `a ${s.kind}`;
}

function named(device: Device, id: string): Named {
  return { id, name: nameOf(device, id) };
}

function readable(device: Device, reader: Identity, id: string): boolean {
  return device.world.canRead(id, device.world.proveSession(reader.key));
}

/** Targets of a thing's relations named `rel`. */
export function targets(device: Device, id: string, rel: string): string[] {
  return (device.world.state(id)?.relations ?? []).filter((r) => r.rel === rel).sort((a, b) => a.seq - b.seq).map((r) => r.to);
}

/**
 * What's in a container, as `reader` sees it: items born in it that the core says belong, then
 * things placed in it (`contains`), less what the container `hides` and what the reader can't read
 * now. A container's `order` prop (a list of ids) puts those it names first, in its order.
 */
export function items(device: Device, reader: Identity, container: string): string[] {
  const s = device.world.state(container);
  if (!s) return [];
  const hidden = new Set(targets(device, container, "hides"));
  const born = device.world
    .newestIn(container, 1000)
    .reverse()
    .filter((i) => !device.refusedHere.has(i) && device.world.belongsIn(i) === true);
  const placed = targets(device, container, "contains");
  const all = [...new Set([...born, ...placed])].filter((i) => !hidden.has(i) && (!device.world.holds(i) || readable(device, reader, i)));
  const raw = s.props.order;
  // Set as a plain list, or kept as a Loro movable list `ids` so concurrent reorders merge.
  const order = Array.isArray(raw) ? raw : typeof raw === "object" && raw !== null && Array.isArray(raw.ids) ? raw.ids : null;
  if (order === null) return all;
  const rank = new Map(order.filter((x): x is string => typeof x === "string").map((id, i) => [id, i]));
  return [...all].sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity));
}

/**
 * For items in `target` carrying `prop`, each author's latest value: reactions, votes, polls,
 * RSVPs. Returns how many authors chose each value.
 */
export function tally(device: Device, reader: Identity, target: string, prop: string): Record<string, number> {
  const latest = new Map<string, { at: number; value: string }>();
  for (const id of items(device, reader, target)) {
    const s = device.world.state(id);
    const v = s?.props[prop];
    if (!s || v === undefined || v === null) continue;
    const at = s.history[0]?.at ?? 0;
    const prev = latest.get(s.owner);
    if (!prev || prev.at <= at) latest.set(s.owner, { at, value: typeof v === "string" ? v : JSON.stringify(v) });
  }
  const out: Record<string, number> = {};
  for (const { value } of latest.values()) out[value] = (out[value] ?? 0) + 1;
  return out;
}

/** A numeric tally's sum: a score from votes of +1 and -1. */
export function score(device: Device, reader: Identity, target: string, prop: string): number {
  return Object.entries(tally(device, reader, target, prop)).reduce((n, [v, count]) => n + Number(v) * count, 0);
}

/** Follow `rel` from `id` as far as this replica holds: a reblog chain, a reply's ancestry. */
export function chain(device: Device, id: string, rel: string): string[] {
  const out = [id];
  for (let at = id; ; ) {
    const [next] = targets(device, at, rel);
    if (next === undefined || out.includes(next)) return out;
    out.push(next);
    at = next;
  }
}

/** Newest items across everything `scope` relates to by `rel`, as `reader` sees them: a home timeline. */
export function feed(device: Device, reader: Identity, scope: string, rel: string, n: number): string[] {
  const containers = targets(device, scope, rel);
  const visible = new Set(containers.flatMap((c) => items(device, reader, c)));
  return device.world.newestAcross(containers, n * 2).filter((i) => visible.has(i)).slice(0, n);
}

/** Held things that relate to `id` (by `rel`, or by any relation): backlinks. */
export function backlinks(device: Device, id: string, rel?: string): string[] {
  return device.world.heldScopes().filter((s) => (device.world.state(s)?.relations ?? []).some((r) => r.to === id && (rel === undefined || r.rel === rel)));
}

/** Edges by `rel` among held things: a link graph. */
export function graph(device: Device, rel: string): { from: string; to: string }[] {
  return device.world.heldScopes().flatMap((s) => targets(device, s, rel).map((to) => ({ from: s, to })));
}

/** Items of a container as rows of the given props: a table of pages. */
export function table(device: Device, reader: Identity, container: string, columns: string[]): { id: string; cells: Json[] }[] {
  return items(device, reader, container).map((id) => {
    const props = device.world.state(id)?.props ?? {};
    return { id, cells: columns.map((c) => props[c] ?? null) };
  });
}

/**
 * Owners of what `scope` relates to by `rel` who relate back by `rel` to something `scope`'s owner
 * owns, in anything held here: friends, as mutual follows.
 */
export function mutual(device: Device, scope: string, rel: string): string[] {
  const me = device.world.state(scope)?.owner;
  if (me === undefined) return [];
  const owner = (id: string) => device.world.state(id)?.owner;
  const theirs = new Set(targets(device, scope, rel).map(owner).filter((o): o is string => o !== undefined));
  return [...theirs].filter((them) => device.world.heldScopes().some((s) => owner(s) === them && targets(device, s, rel).some((t) => owner(t) === me)));
}

export function view(device: Device, reader: Identity, id: string, depth: number): Thing {
  const s = device.world.state(id);
  if (!s?.ready || !readable(device, reader, id)) return { id, held: false };
  const thing: Thing = {
    id,
    held: true,
    kind: s.kind,
    name: nameOf(device, id),
    owner: { id: s.owner, name: principalName(device, s.owner) },
    props: s.props,
    contains: depth > 0 ? items(device, reader, id).map((c) => view(device, reader, c, depth - 1)) : [],
  };
  if (depth < 2) return thing;
  thing.relations = s.relations.map((r) => ({ rel: r.rel, to: named(device, r.to), pinned: r.at !== null }));
  thing.roles = Object.entries(s.roles).map(([p, roles]) => ({ principal: { id: p, name: principalName(device, p) }, roles }));
  thing.history = s.history.slice(-30).map((h) => ({ verb: h.verb, by: h.via ? `${principalName(device, h.by)} (via ${principalName(device, h.via)})` : principalName(device, h.by), at: h.at }));
  thing.rejected = Object.entries(s.rejected).map(([op, reason]) => ({ op, reason }));
  thing.waiting = s.waiting.length;
  if (s.kind === "being") {
    thing.linkedTo = device.world.linkedTo(id).map((b) => named(device, b));
    if (device.beings.has(id)) thing.invitations = device.world.invitations(id).map((t) => named(device, t));
  }
  return thing;
}

export interface Here {
  device: string;
  beings: Named[];
  /** Everything this replica holds, by kind, but for items the core refused here. */
  held: { kind: string; things: Named[] }[];
  /** Items made here that the core refused: the core keeps them, nothing sent them. */
  refusedHere: number;
}

export function here(device: Device): Here {
  const byKind = new Map<string, Named[]>();
  for (const id of device.world.heldScopes()) {
    if (device.refusedHere.has(id)) continue;
    const s = device.world.state(id);
    if (!s) continue;
    const list = byKind.get(s.kind) ?? [];
    list.push(named(device, id));
    byKind.set(s.kind, list);
  }
  return {
    device: device.name,
    beings: [...device.beings.keys()].map((b) => named(device, b)),
    held: [...byKind.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([kind, things]) => ({ kind, things })),
    refusedHere: device.refusedHere.size,
  };
}
