/**
 * Views: read-only functions of one replica's state, as seen by one reader. They own no data and
 * never act. Every platform's screens are these same projections (items, tallies, chains, feeds,
 * backlinks, tables) over different things. Whether the reader may still read something (a grant
 * that has run out, a revoke) is the core's call, made here against this replica.
 */
import type { Identity, State } from "./core.ts";
import type { Device } from "./device.ts";
import type { Page } from "./paging.ts";
import { decode, PROFILE_FIELDS, PROFILE_PICTURES, profileFields, picturesOf, type Picture, type ProfileFields, type ProfilePicture, type Typed } from "./kinds.ts";

type Json = State["props"][string];

export interface Thing {
  id: string;
  held: boolean;
  kind?: string;
  name?: string;
  owner?: Named;
  /** Raw props: for the developer inspector, and for a module decoding a kind or a part of an item it declares itself (a poll, an event). Every other view reads `typed`. */
  props?: Record<string, Json>;
  typed?: Typed;
  /** What's in it: items born in it and things placed in it, in order, each viewed to one less depth; the newest `CONTAINS` at most. */
  contains?: Thing[];
  /** Whether it holds more than `contains` shows; `page` reads the rest. */
  more?: boolean;
  /** `at`: when the op that made the relation claims it was made (ms since the epoch). */
  relations?: { rel: string; to: Named; pinned: boolean; at?: number }[];
  roles?: { principal: Named; roles: string[] }[];
  history?: { verb: string; by: string; at: number }[];
  rejected?: { op: string; reason: string }[];
  waiting?: number;
  linkedTo?: Named[];
  invitations?: Named[];
  /** For a being whose key this device holds: its inbox, where invitations to it arrive. */
  inbox?: string;
  /** When it was made, as its genesis claims (ms since the epoch). */
  at?: number;
  /** For each prop carried by marks in it: how many authors chose each value. */
  marks?: Record<string, Record<string, number>>;
  /** The reader's own latest mark value per prop. */
  mine?: Record<string, Json>;
  /** How many held things relate to it, by relation (reposts, links, follows). */
  refs?: Record<string, number>;
  /** For a being: how it is shown wherever no space shows it otherwise. */
  profile?: Profile;
  /** Whether its author is one the reader muted; it is still listed, for each site to hide or fold as it does. */
  muted?: boolean;
  /** For each prop set again after the thing was made: when it last was (ms since the epoch), and how many times. */
  edited?: Record<string, { at: number; times: number }>;
}

/** How a being is shown somewhere: the fields of the profiles it presents there, and which profile gave them. */
export interface Profile extends ProfileFields {
  /** The profile the fields come from (the space's own, where it has one), or null where the being presents none. */
  id: string | null;
  /** Whether the being is shown here by a profile of this space's. */
  here: boolean;
  /** Each picture the profiles give, resolved as the fields are: the space's own, else everywhere's. */
  avatar?: Picture;
  bannerImage?: Picture;
}

export interface Named {
  id: string;
  name: string;
  /** The handle a being chose for itself, where it chose one. */
  handle?: string;
  /** A being's avatar, as its profile for everywhere gives it. */
  avatar?: Picture;
  /** The label a being shows by its name (its profile's `tag`), where it shows one. */
  tag?: string;
}

/** What a principal string means, in words, as far as this replica can tell. */
export function principalName(device: Device, p: string, reader?: Identity): string {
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
  return nameOf(device, p, reader);
}

/** A thing's name; a being's is its profile's, as `reader` may read it, else the label it was made with. */
export function nameOf(device: Device, id: string, reader?: Identity): string {
  const s = device.world.state(id);
  if (!s) return `${id.slice(0, 8)}… (not here)`;
  if (s.kind === "being" && reader !== undefined) {
    const shown = profileOf(device, reader, id, null).name;
    if (shown !== "") return shown;
  }
  for (const k of ["name", "title"]) {
    const v = s.props[k];
    if (typeof v === "string" && v !== "") return v;
  }
  const text = s.props.text;
  if (typeof text === "string" && text !== "") return text.length > 40 ? `${text.slice(0, 40)}…` : text;
  return `a ${s.kind}`;
}

function named(device: Device, reader: Identity, id: string): Named {
  if (device.world.state(id)?.kind !== "being") return { id, name: nameOf(device, id) };
  const p = profileOf(device, reader, id, null);
  return { id, name: nameOf(device, id, reader), ...(p.handle === "" ? {} : { handle: p.handle }), ...(p.avatar === undefined ? {} : { avatar: p.avatar }), ...(p.tag === "" ? {} : { tag: p.tag }) };
}

/**
 * Whether `being` presents `profile`: the being relates to it by `presents`, and it relates to the
 * being by `presenter`. Neither alone is enough, so a profile can't claim a being and a being can't
 * claim someone else's profile; one profile may have many presenters (a team, a brand) and one being
 * many profiles.
 */
export function presents(device: Device, being: string, profile: string): boolean {
  return targets(device, being, "presents").includes(profile) && targets(device, profile, "presenter").includes(being);
}

/** The profiles `being` presents that `reader` may read, in the order the being relates to them. */
export function profilesOf(device: Device, reader: Identity, being: string): { id: string; for: string | null; fields: ProfileFields; pictures: Partial<Record<ProfilePicture, Picture>> }[] {
  return targets(device, being, "presents").flatMap((id) => {
    const s = device.world.state(id);
    if (s?.kind !== "profile" || !s.ready || !presents(device, being, id) || !readable(device, reader, id)) return [];
    const forSpace = s.props.for;
    return [{ id, for: typeof forSpace === "string" ? forSpace : null, fields: profileFields(s.props), pictures: picturesOf(id, s.props, PROFILE_PICTURES) }];
  });
}

/**
 * How `being` is shown in `space` (null: anywhere): its first profile for that space, with each field
 * it leaves empty taken from its first profile for everywhere.
 */
export function profileOf(device: Device, reader: Identity, being: string, space: string | null): Profile {
  const all = profilesOf(device, reader, being);
  const general = all.find((p) => p.for === null);
  const own = space === null ? undefined : all.find((p) => p.for === space);
  const fields = profileFields({});
  const said = (v: string | undefined) => (v === undefined || v === "" ? null : v);
  for (const f of PROFILE_FIELDS) fields[f] = said(own?.fields[f]) ?? said(general?.fields[f]) ?? "";
  const flairColours = (said(own?.fields.flair) === null ? general : own)?.fields.flairColours;
  const out: Profile = { ...fields, ...(flairColours === undefined ? {} : { flairColours }), id: own?.id ?? general?.id ?? null, here: own !== undefined };
  for (const p of PROFILE_PICTURES) {
    const picture = own?.pictures[p] ?? general?.pictures[p];
    if (picture !== undefined) out[p] = picture;
  }
  return out;
}

/** How each being that presents a profile of `space` is shown there, by being: a server's nicknames, a community's flair. */
export function profilesIn(device: Device, reader: Identity, space: string): Record<string, Profile> {
  const out: Record<string, Profile> = {};
  for (const id of items(device, reader, space)) {
    const s = device.world.state(id);
    if (s?.kind !== "profile" || s.props.for !== space) continue;
    for (const being of targets(device, id, "presenter")) if (out[being] === undefined && presents(device, being, id)) out[being] = profileOf(device, reader, being, space);
  }
  return out;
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
/**
 * Whether `reader` is shown an item in `container`, as far as the container's own lists say: not
 * when the container `hides` it, nor when its author is one the container's owner `restricts`
 * (shown then only to the author and the owner, as Instagram's Restrict does). Views honour both;
 * the core doesn't (they hide, not unshare).
 */
function shownIn(device: Device, reader: Identity, container: string): (item: string) => boolean {
  const hidden = new Set(targets(device, container, "hides"));
  const owner = device.world.state(container)?.owner;
  const restricted = new Set(owner === undefined ? [] : targets(device, owner, "restricts"));
  const me = reader.as;
  return (item) => {
    if (hidden.has(item)) return false;
    if (restricted.size === 0 || me === owner) return true;
    const by = device.world.state(item)?.owner;
    return by === undefined || by === me || !restricted.has(by);
  };
}

/** The beings `reader` muted (their items are marked for them) and quieted (no notices from them), from their own prefs. */
export function quieted(device: Device, being: string): { muted: ReadonlySet<string>; quiet: ReadonlySet<string> } {
  const prefs = device.world.state(being)?.props.prefs;
  const settings = typeof prefs === "string" ? device.world.state(prefs)?.props.settings : undefined;
  const list = (k: string) => {
    const v = typeof settings === "object" && settings !== null && !Array.isArray(settings) ? settings[k] : undefined;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  };
  return { muted: list("mute"), quiet: list("quiet") };
}

export function items(device: Device, reader: Identity, container: string): string[] {
  const s = device.world.state(container);
  if (!s) return [];
  const shown = shownIn(device, reader, container);
  const born = device.world
    .newestIn(container, 1000)
    .reverse()
    .filter((i) => !device.refusedHere.has(i) && device.world.belongsIn(i) === true);
  const placed = targets(device, container, "contains");
  const all = [...new Set([...born, ...placed])].filter((i) => shown(i) && (!device.world.holds(i) || readable(device, reader, i)));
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

/**
 * Who marked `target` with `prop`, each author once with their latest value: who reacted, and with
 * what. With `before` (ms since the epoch), only marks whose ops claim an earlier time count: a poll's
 * results as they stood when it ended, whatever was marked since.
 */
export function markers(device: Device, reader: Identity, target: string, prop: string, before?: number): { by: string; value: string }[] {
  const latest = new Map<string, { at: number; value: Json }>();
  for (const id of items(device, reader, target)) {
    const s = device.world.state(id);
    const v = s?.props[prop];
    if (!s || v === undefined || v === null) continue;
    const at = s.history[0]?.at ?? 0;
    if (before !== undefined && at >= before) continue;
    const prev = latest.get(s.owner);
    if (!prev || prev.at <= at) latest.set(s.owner, { at, value: v });
  }
  // A mark of "" or 0 takes the author's mark back.
  return [...latest].filter(([, { value }]) => value !== "" && value !== 0).map(([by, { value }]) => ({ by, value: typeof value === "string" ? value : JSON.stringify(value) }));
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

/**
 * Newest items across everything `scope` relates to by `rel`, and `also`, as `reader` sees them: a
 * home timeline, a list's. A place is read as it is; a being, where `places` are named, as those of
 * its places (the props of the being naming them: `posts`, `gallery`), so following or listing a
 * person reads whichever of their places a site shows.
 */
export function feed(device: Device, reader: Identity, scope: string, rel: string, n: number, places: readonly string[] = [], also: readonly string[] = []): string[] {
  const placesOf = (id: string): string[] => {
    const s = device.world.state(id);
    if (s?.kind !== "being" || places.length === 0) return [id];
    return places.map((p) => s.props[p]).filter((x): x is string => typeof x === "string");
  };
  const containers = [...new Set([...targets(device, scope, rel), ...also].flatMap(placesOf))];
  const visible = new Set(containers.flatMap((c) => items(device, reader, c)));
  return device.world.newestAcross(containers, n * 2).filter((i) => visible.has(i)).slice(0, n);
}

/** Held things that relate to `id` (by `rel`, or by any relation): backlinks. */
export function backlinks(device: Device, id: string, rel?: string): string[] {
  return device.relatedTo(id, rel);
}

/**
 * A page of the items born in `container` that `reader` may read, newest first, after the cursor
 * `after`, less what the container `hides`. Things placed in it (`contains`) and its `order` aren't
 * paged; `items` has them. With `kinds`, only items of those kinds are listed; the cursor is still
 * the last item paged, so a page may hold fewer than `n` and the next goes on from where it ended.
 */
export async function page(device: Device, reader: Identity, container: string, after: string | undefined, n: number, kinds: readonly string[] | null = null): Promise<Page> {
  const got = await device.page(container, reader, after, n);
  const shown = shownIn(device, reader, container);
  const ofKind = (i: string) => kinds === null || kinds.includes(device.world.state(i)?.kind ?? "");
  return { ...got, ids: got.ids.filter((i) => shown(i) && readable(device, reader, i) && ofKind(i)) };
}

/** Most things a view lists in `contains`. */
export const CONTAINS = 200;

export interface Graph {
  /** Every thing of `kind` under `root`, linked or not, in tree order. */
  nodes: string[];
  /** Links by `rel` from one node to another. */
  edges: { from: string; to: string }[];
  /** Per node, how many of its links lead outside `root`; those aren't drawn, since their ends aren't in the graph. */
  outside: Record<string, number>;
}

/**
 * The link graph of everything of `kind` under `root` (born in it or placed in it, at any depth),
 * as `reader` sees it. Costs what's under `root`, never what else the device holds.
 */
export function graph(device: Device, reader: Identity, root: string, kind: string, rel: string): Graph {
  const nodes: string[] = [];
  const seen = new Set<string>([root]);
  const walk = (container: string) => {
    for (const id of items(device, reader, container)) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (device.world.state(id)?.kind === kind) nodes.push(id);
      walk(id);
    }
  };
  walk(root);
  const inside = new Set(nodes);
  const edges: Graph["edges"] = [];
  const outside: Record<string, number> = {};
  for (const from of nodes) {
    for (const to of targets(device, from, rel)) {
      if (inside.has(to)) edges.push({ from, to });
      else outside[from] = (outside[from] ?? 0) + 1;
    }
  }
  return { nodes, edges, outside };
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
    name: nameOf(device, id, reader),
    owner: device.world.state(s.owner)?.kind === "being" ? named(device, reader, s.owner) : { id: s.owner, name: principalName(device, s.owner, reader) },
    props: s.props,
    contains: [],
  };
  if (depth > 0) {
    const inside = items(device, reader, id);
    thing.contains = inside.slice(-CONTAINS).map((c) => view(device, reader, c, depth - 1));
    if (inside.length > CONTAINS) thing.more = true;
  }
  thing.at = s.history[0]?.at ?? 0;
  thing.typed = decode(s.kind, s.props, id);
  Object.assign(thing, marksOf(device, reader, id));
  thing.refs = refsTo(device, id);
  if (s.kind === "being") thing.profile = profileOf(device, reader, id, null);
  if (typeof reader.as === "string" && quieted(device, reader.as).muted.has(s.owner)) thing.muted = true;
  const edited = editedProps(device, id);
  if (edited !== null) thing.edited = edited;
  if (depth < 2) return thing;
  const related = relatedAt(device, id);
  thing.relations = s.relations.map((r) => {
    const at = related.get(`${r.rel} ${r.to}`);
    return { rel: r.rel, to: named(device, reader, r.to), pinned: r.at !== null, ...(at === undefined ? {} : { at }) };
  });
  thing.roles = Object.entries(s.roles).map(([p, roles]) => ({ principal: device.world.state(p)?.kind === "being" ? named(device, reader, p) : { id: p, name: principalName(device, p, reader) }, roles }));
  thing.history = s.history.slice(-30).map((h) => ({ verb: h.verb, by: h.via ? `${principalName(device, h.by, reader)} (via ${principalName(device, h.via, reader)})` : principalName(device, h.by, reader), at: h.at }));
  thing.rejected = Object.entries(s.rejected).map(([op, reason]) => ({ op, reason }));
  thing.waiting = s.waiting.length;
  if (s.kind === "being") {
    thing.linkedTo = device.world.linkedTo(id).map((b) => named(device, reader, b));
    if (device.beings.has(id)) {
      thing.invitations = device.world.invitations(id).map((t) => named(device, reader, t));
      const inbox = device.world.inboxOf(id);
      if (inbox !== undefined) thing.inbox = inbox;
    }
  }
  return thing;
}

export interface Here {
  device: string;
  beings: Named[];
  /** How many things this replica holds, by kind, but for items the core refused here. `held` (projection) lists them. */
  held: { kind: string; count: number }[];
  /** Items made here that the core refused: the core keeps them, nothing sent them. */
  refusedHere: number;
}

export function here(device: Device): Here {
  return {
    device: device.name,
    beings: [...device.beings.keys()].map((b) => named(device, device.identity(b), b)),
    held: heldByKind(device),
    refusedHere: device.refusedHere.size,
  };
}

/** Tallies and the reader's own values for every prop that marks in `target` carry. */
function marksOf(device: Device, reader: Identity, target: string): { marks: Record<string, Record<string, number>>; mine: Record<string, Json> } {
  const props = new Set<string>();
  const mine: Record<string, Json> = {};
  const me = reader.as;
  let mineAt: Record<string, number> = {};
  for (const id of items(device, reader, target)) {
    const s = device.world.state(id);
    if (s?.kind !== "mark") continue;
    for (const [k, v] of Object.entries(s.props)) {
      props.add(k);
      const at = s.history[0]?.at ?? 0;
      if (s.owner === me && at >= (mineAt[k] ?? -1)) {
        mine[k] = v;
        mineAt = { ...mineAt, [k]: at };
      }
    }
  }
  return { marks: Object.fromEntries([...props].map((p) => [p, tally(device, reader, target, p)])), mine };
}

/** When each relation a thing holds was last made, by `rel to`; the ops are read only when the history has a `relate`. */
function relatedAt(device: Device, id: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!(device.world.state(id)?.history ?? []).some((h) => h.verb === "relate")) return out;
  for (const op of device.world.opsOf(id)) {
    if (op.verb !== "relate" || typeof op.args.rel !== "string" || typeof op.args.to !== "string") continue;
    const k = `${op.args.rel} ${op.args.to}`;
    if (op.at >= (out.get(k) ?? -1)) out.set(k, op.at);
  }
  return out;
}

/** What a named projection answers: ids in order, those things viewed, and edges for a graph. */
export interface Projection {
  ids: string[];
  things: Thing[];
  edges?: { from: string; to: string }[];
  outside?: Record<string, number>;
  /** For markers: each listed author's value. */
  values?: Record<string, string>;
  /** For a page: the cursor of the page after it, null at the oldest. */
  next?: string | null;
  /** For a search: each hit, in the order of `ids`. */
  hits?: import("./search.ts").SearchHit[];
  /** For notifications: each notice, in the order of `ids`. */
  notices?: import("./notifications.ts").Notice[];
  /** For profiles: how each being presenting one of the space's is shown there. */
  profiles?: Record<string, Profile>;
  /** For trends: the terms many people are writing about, most first. */
  trends?: import("./search.ts").Trend[];
  /** For edits: each version of the prop, oldest first. */
  versions?: Version[];
  /** For unreads: what the reader hasn't read in each place asked, by place. */
  unreads?: Record<string, import("./unreads.ts").Unread>;
  /** For audit: a space's history, newest first. */
  audit?: AuditEntry[];
}

/** A prop's value as one op left it. */
export interface Version {
  value: Json;
  by: Named;
  at: number;
}

/** The `set` ops on a thing, oldest first, each with the prop it set. */
const setOps = (device: Device, id: string): { prop: string; value: Json | undefined; by: string; at: number }[] =>
  device.world
    .opsOf(id)
    .flatMap((op) => (op.verb === "set" && typeof op.args.prop === "string" ? [{ prop: op.args.prop, value: op.args.value, by: op.as ?? op.author, at: op.at }] : []))
    .sort((a, b) => a.at - b.at);

/** Props set after the thing was made, each with when it last was and how many times; null when none was. The ops are read only when the history has a `set`. */
function editedProps(device: Device, id: string): Record<string, { at: number; times: number }> | null {
  if (!(device.world.state(id)?.history ?? []).some((h) => h.verb === "set")) return null;
  const out: Record<string, { at: number; times: number }> = {};
  for (const op of setOps(device, id)) {
    out[op.prop] = { at: op.at, times: (out[op.prop]?.times ?? 0) + 1 };
  }
  return out;
}

/**
 * Every version of `prop` of `id` as `reader` may see it, oldest first: the value it was made with,
 * then each value an op set, by whoever's op it was. From the core's own op history; nothing else
 * keeps versions.
 */
export function edits(device: Device, reader: Identity, id: string, prop: string): Version[] {
  const s = device.world.state(id);
  if (!s?.ready || !readable(device, reader, id)) return [];
  const ops = device.world.opsOf(id);
  const genesis = ops.find((op) => op.verb === "genesis");
  const made = genesis?.args.props;
  const first = typeof made === "object" && made !== null && !Array.isArray(made) ? made[prop] : undefined;
  const out: Version[] = [];
  if (genesis !== undefined && first !== undefined) out.push({ value: first, by: named(device, reader, s.owner), at: genesis.at });
  for (const op of setOps(device, id)) if (op.prop === prop && op.value !== undefined) out.push({ value: op.value, by: named(device, reader, op.by), at: op.at });
  return out;
}

/** How many relations held things have to `id`, by relation. */
function refsTo(device: Device, id: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const from of device.relatedTo(id)) {
    for (const r of device.world.state(from)?.relations ?? []) if (r.to === id) counts[r.rel] = (counts[r.rel] ?? 0) + 1;
  }
  return counts;
}

/** A pass over every held scope: the core lists the scopes of one kind, but not which kinds it holds (DECISIONS-PROVISIONAL, CORE-FINDINGS 15). */
function heldByKind(device: Device): { kind: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const id of device.world.heldScopes()) {
    if (device.refusedHere.has(id)) continue;
    const kind = device.world.state(id)?.kind;
    if (kind !== undefined) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([kind, count]) => ({ kind, count }));
}

/** One op in a space's history, as an audit log reads it: what it was on, who did it and when, and what it names. */
export interface AuditEntry {
  /** The thing the op was on: the space, or a thing in it (a channel, an emoji). */
  scope: Named & { kind: string; space: boolean };
  verb: string;
  by: Named;
  /** The being that acted for `by`, where one did. */
  via: Named | null;
  at: number;
  /** For `set`: the prop, its new value and the value before it as this replica holds the ops before (each left out when it's longer than `SMALL` characters as JSON). */
  prop?: string;
  value?: Json;
  from?: Json;
  /** For `grant` and `revoke`: the role, whom, and whether the revoke was a ban. */
  role?: string;
  principal?: Named;
  deny?: boolean;
  /** For `relate` and `unrelate`: the relation and what it's to. */
  rel?: string;
  to?: Named;
  /** For `genesis`: the name the thing was made with, if any. */
  name?: string;
}

/** The longest value, as JSON, an audit entry carries. */
const SMALL = 200;

const small = (v: Json | undefined): v is Json => v !== undefined && JSON.stringify(v).length <= SMALL;

/**
 * A space's history, newest first, at most `n`, as `reader` may read it: every op on the space and on
 * each thing born or placed in it (hidden or not) the reader may read, from the core's own history (verb, by, via, at) with each
 * op's arguments. Nothing else is kept: this is the history read another way. What the history can't
 * say isn't here: why (ops carry no reason), anything done outside the core (the node's invites,
 * sign-ins), and what an op changed from when this replica doesn't hold the ops before it.
 */
export function audit(device: Device, reader: Identity, space: string, n: number): AuditEntry[] {
  if (!readable(device, reader, space)) return [];
  // What the space hides is still in its history: hiding is itself an op on the space.
  const inside = [...new Set([...device.world.newestIn(space, 1000).filter((i) => device.world.belongsIn(i) === true), ...targets(device, space, "contains")])];
  const scopes = [space, ...inside.filter((id) => device.world.state(id)?.ready === true && readable(device, reader, id))];
  const out: AuditEntry[] = [];
  for (const id of scopes) {
    const s = device.world.state(id);
    if (!s) continue;
    const ops = device.world.opsOf(id).sort((a, b) => a.at - b.at);
    const scope = { id, name: nameOf(device, id, reader), kind: s.kind, space: id === space };
    const held = new Map<string, Json>();
    const genesis = ops.find((op) => op.verb === "genesis")?.args.props;
    if (typeof genesis === "object" && genesis !== null && !Array.isArray(genesis)) for (const [k, v] of Object.entries(genesis)) held.set(k, v);
    const accepted = new Set(s.history.map((h) => `${h.verb} ${String(h.at)} ${h.by}`));
    for (const op of ops) {
      const by = op.as ?? op.author;
      if (!accepted.has(`${op.verb} ${String(op.at)} ${by}`)) continue;
      const a = op.args;
      const e: AuditEntry = { scope, verb: op.verb, by: named(device, reader, by), via: op.via ? named(device, reader, op.via) : null, at: op.at };
      if (op.verb === "set" && typeof a.prop === "string") {
        e.prop = a.prop;
        const before = held.get(a.prop);
        if (small(a.value)) e.value = a.value;
        if (small(before)) e.from = before;
        if (a.value !== undefined) held.set(a.prop, a.value);
      } else if ((op.verb === "grant" || op.verb === "revoke") && typeof a.principal === "string" && typeof a.role === "string") {
        e.role = a.role;
        e.principal = { id: a.principal, name: principalName(device, a.principal, reader) };
        if (a.deny === true) e.deny = true;
      } else if ((op.verb === "relate" || op.verb === "unrelate") && typeof a.rel === "string" && typeof a.to === "string") {
        e.rel = a.rel;
        e.to = named(device, reader, a.to);
      } else if (op.verb === "genesis") {
        const name = held.get("name");
        if (typeof name === "string" && name !== "") e.name = name;
      }
      out.push(e);
    }
  }
  return out.sort((x, y) => y.at - x.at).slice(0, n);
}
