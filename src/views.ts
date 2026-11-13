/**
 * Views: read-only functions of one replica's state. They own no data and never act. The same thing
 * viewed from two devices can differ only by what each replica holds and can read.
 */
import type { State } from "./core.ts";
import type { Device } from "./device.ts";

type Json = State["props"][string];

export interface Thing {
  id: string;
  held: boolean;
  kind?: string;
  name?: string;
  owner?: Named;
  props?: Record<string, Json>;
  /** Things this one contains, oldest first, each viewed to one less depth. */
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
  const name = s.props.name;
  if (typeof name === "string" && name !== "") return name;
  if (s.kind === "message") return "a message";
  return `a ${s.kind}`;
}

function named(device: Device, id: string): Named {
  return { id, name: nameOf(device, id) };
}

export function view(device: Device, id: string, depth: number): Thing {
  const s = device.world.state(id);
  if (!s?.ready) return { id, held: false };
  const contained = s.relations.filter((r) => r.rel === "contains").sort((a, b) => a.seq - b.seq);
  const thing: Thing = {
    id,
    held: true,
    kind: s.kind,
    name: nameOf(device, id),
    owner: { id: s.owner, name: principalName(device, s.owner) },
    props: s.props,
    contains: depth > 0 ? contained.map((r) => view(device, r.to, depth - 1)) : [],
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
  /** Everything this replica holds, by kind; what the device has paid to fetch. */
  held: { kind: string; things: Named[] }[];
}

export function here(device: Device): Here {
  const byKind = new Map<string, Named[]>();
  for (const id of device.world.heldScopes()) {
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
  };
}
