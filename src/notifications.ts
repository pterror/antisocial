/**
 * What has happened that concerns a being: other people's things born in its things (replies,
 * reactions, votes, comments), their relations to its things (follows, reposts, links), and text that
 * mentions it (its handle, a role it holds where it was said, or a word for everyone there), each as
 * the reader may read it.
 *
 * STAND-IN, as search is (src/search.ts): it reads the device's stand-in index and walks what the
 * being made on every ask, which is O(what it made) per ask. The core needs an index per being of
 * what relates to it and its things, kept as ops arrive, and a push edge for devices that aren't
 * connected (FEATURES AG-18). Delivery is the reader asking; nothing is pushed.
 *
 * Which of these a person hears about is theirs to say, per place: their settings (`notify`, a map
 * from a scope to the causes they hear about there) are read from their own prefs, and the nearest
 * scope with one, from the item up through the places it is in, decides; with none, `defaults`.
 */
import type { Identity, State } from "./core.ts";
import { beingOf, type Device } from "./device.ts";
import { indexed } from "./search.ts";
import { profileOf, quieted } from "./views.ts";

type Json = State["props"][string];

/**
 * Why something concerns the reader, as a path of words from general to particular, matched by
 * prefix against what a person hears about: `born/<their thing's kind>/<its kind>[/<prop>]` (a reply
 * is `born/message/message`, a like `born/message/mark/like`, a post in their channel
 * `born/place.channel/message`), `rel/follows`,
 * `mention/you`, `mention/role/mod`, `mention/everyone`, `in/message` (said anywhere in a place they
 * hear everything from).
 */
export type Cause = string;

export interface Notice {
  /** The thing that happened: the item born, the scope that relates, the item that mentions. */
  item: string;
  by: string;
  at: number;
  /** The reader's thing it happened to, if any. */
  about: string | null;
  causes: Cause[];
  /** The kinds of the places it happened in, nearest first (the reader's thing it's about, then what holds it), for a site to show what happened on it. */
  places: string[];
}

/** Whether `causes` includes something `heard` names: a cause is heard when one of `heard` is it or a path above it, `*` everything. */
export function heard(causes: readonly Cause[], allowed: readonly string[]): boolean {
  return causes.some((c) => allowed.some((a) => a === "*" || c === a || c.startsWith(`${a}/`)));
}

const NEWEST = 50;

const BROADCAST = ["everyone", "here"];

/**
 * How words an item mentions (lower-cased, without `@`) reach `me`, whose handle is `handle`: by the
 * handle, by a word for everyone, or by a role `me` holds in one of `chain`, the places the item is in.
 */
export function mentionCauses(device: Device, me: string, handle: string, words: readonly string[], chain: readonly string[]): Cause[] {
  return words.flatMap((w) => {
    if (handle !== "" && w === handle.toLowerCase()) return ["mention/you"];
    if (BROADCAST.includes(w)) return [`mention/${w}`];
    return chain.some((c) => device.world.state(c)?.roles[me]?.includes(w) === true) ? [`mention/role/${w}`] : [];
  });
}

/** The mark's prop, for a mark: a like, a vote, a reaction. */
function markProp(props: Record<string, Json>): string | null {
  return Object.keys(props)[0] ?? null;
}

/** Whether a mark still says something: taking a like back (0) or a reaction ("") isn't news. */
function marks(props: Record<string, Json>): boolean {
  const v = Object.values(props)[0];
  return v !== undefined && v !== null && v !== 0 && v !== "";
}

/** When something was said: the time its author claims, where it carries one, else when its op was made. */
function madeAt(s: State): number {
  const p = s.props.published;
  return typeof p === "number" ? p : (s.history[0]?.at ?? 0);
}

/** The time a scope came to relate to `to`: the newest relate op in it, else its making. */
function relatedAt(s: State): number {
  return s.history.filter((h) => h.verb === "relate").at(-1)?.at ?? s.history[0]?.at ?? 0;
}

/**
 * Whom a notice is heard from, by its causes' most particular key in `from` (the being's `notify.from`
 * setting): `everyone`, `none`, or a relation the being's follows place relates to them by (those it
 * follows); a cause `from` names nothing above is heard from everyone.
 */
export function heardFrom(device: Device, me: string, from: Readonly<Record<string, string>>, n: Pick<Notice, "by" | "causes">): boolean {
  const key = n.causes.flatMap((c) => Object.keys(from).filter((k) => k === "*" || c === k || c.startsWith(`${k}/`))).sort((a, b) => b.length - a.length)[0];
  const who = key === undefined ? "everyone" : (from[key] ?? "everyone");
  if (who === "everyone") return true;
  if (who === "none") return false;
  const follows = device.world.state(me)?.props.follows;
  return typeof follows === "string" && (device.world.state(follows)?.relations ?? []).some((r) => r.rel === who && r.to === n.by);
}

/** Notices for `reader`'s being, newest first, at most `n`. `settings` is their `notify` map; `defaults` what they hear where it says nothing; `from` whom each cause is heard from (`heardFrom`). */
export function notices(device: Device, reader: Identity, o: { n: number; settings: Readonly<Record<string, readonly string[]>>; defaults: readonly string[]; /** Kinds of place a notice must have happened in (a site's own); none for anywhere. */ within?: readonly string[]; from?: Readonly<Record<string, string>> }): Notice[] {
  const me = beingOf(reader);
  const world = device.world;
  const proof = world.proveSession(reader.key);
  const index = indexed(device);
  const may = (id: string) => !device.refusedHere.has(id) && world.canRead(id, proof) && world.belongsIn(id) !== false;
  const found = new Map<string, Notice>();
  const add = (n: Omit<Notice, "places">) => {
    const had = found.get(n.item);
    if (had === undefined) found.set(n.item, { ...n, places: [] });
    else had.causes = [...new Set([...had.causes, ...n.causes])];
  };
  // The being itself is one of its things (its owner is its key, not itself): what relates to it, a follow, is about it.
  const mine = [me, ...index.ownedBy(me)];
  for (const thing of mine) {
    const parent = world.state(thing)?.kind ?? "";
    // Newest first: an author's later mark of a prop takes the place of their earlier ones.
    const marked = new Set<string>();
    for (const child of world.newestIn(thing, NEWEST)) {
      const s = world.state(child);
      if (!s?.ready || s.owner === me || !may(child)) continue;
      const prop = s.kind === "mark" ? markProp(s.props) : null;
      if (prop !== null) {
        const key = `${s.owner} ${prop}`;
        if (marked.has(key)) continue;
        marked.add(key);
        if (!marks(s.props)) continue;
      }
      add({ item: child, by: s.owner, at: madeAt(s), about: thing, causes: [prop === null ? `born/${parent}/${s.kind}` : `born/${parent}/${s.kind}/${prop}`] });
    }
    for (const from of device.relatedTo(thing)) {
      const s = world.state(from);
      if (!s?.ready || s.owner === me || !may(from)) continue;
      for (const r of s.relations) if (r.to === thing) add({ item: from, by: s.owner, at: relatedAt(s), about: thing, causes: [`rel/${r.rel}`] });
    }
  }
  const handle = profileOf(device, reader, me, null).handle;
  for (const m of index.mentioning()) {
    const s = world.state(m.id);
    if (!s?.ready || s.owner === me || !may(m.id)) continue;
    const causes = mentionCauses(device, me, handle, m.words, index.chain(m.id));
    if (causes.length > 0) add({ item: m.id, by: s.owner, at: madeAt(s), about: null, causes });
  }
  for (const [scope, allowed] of Object.entries(o.settings)) {
    if (!heard(["in/message"], allowed)) continue;
    for (const place of [scope, ...world.newestIn(scope, NEWEST).filter((c) => world.state(c)?.kind.startsWith("place.") === true)]) {
      for (const item of world.newestIn(place, NEWEST)) {
        const s = world.state(item);
        if (s?.kind !== "message" || !s.ready || s.owner === me || !may(item)) continue;
        add({ item, by: s.owner, at: madeAt(s), about: null, causes: ["in/message"] });
      }
    }
  }
  const allowedFor = (n: Notice): readonly string[] => {
    for (const at of [n.about, n.item, ...index.chain(n.item)]) if (at !== null && o.settings[at] !== undefined) return o.settings[at];
    return o.defaults;
  };
  const { quiet } = quieted(device, me);
  return [...found.values()]
    .filter((n) => !quiet.has(n.by) && heard(n.causes, allowedFor(n)) && heardFrom(device, me, o.from ?? {}, n))
    .sort((a, b) => b.at - a.at || (a.item < b.item ? -1 : 1))
    .map((n) => ({ ...n, places: [...new Set([...(n.about === null ? [] : [n.about]), ...index.chain(n.item)].map((c) => world.state(c)?.kind ?? "").filter((k) => k !== ""))] }))
    .filter((n) => o.within === undefined || o.within.length === 0 || n.places.some((k) => o.within?.includes(k) === true))
    .slice(0, o.n);
}

