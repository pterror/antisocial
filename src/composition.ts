/**
 * What a space is made of: an ordered list of modules, each with its own options. A platform is a
 * composition, nothing more; a variant is a different list. A space carries its composition as its
 * `composition` prop (set by whoever the core lets set it, normally its admins), and a person can
 * lay a patch over any space for themselves alone, kept in their `prefs`. Presets are the
 * compositions a space gets when it carries none.
 *
 * Decoded once here from JSON. An entry naming no known module, or with options that don't decode,
 * is reported as a problem and left out; it never stops the rest of the composition.
 */
import type { Json } from "./actions.ts";

/** Where a module's part is drawn. A presentation places regions; modules never position themselves. */
export type Region = "nav" | "header" | "lead" | "items" | "trail" | "aside";

/** Where a module's part is drawn inside each item. */
export type ItemRegion = "head" | "body" | "foot" | "side";

export type Order = "newest" | "oldest" | "hot" | "top";

export type ModuleEntry =
  /** Other spaces this person holds, of the given kinds, to move between. */
  | { module: "spaces"; kinds: string[]; label: string; home: string | null }
  /** Spaces inside this one, of a kind; choosing one shows its items. */
  | { module: "channels"; kind: string; label: string; from: "contained" | "held" }
  /** The space's name and topic. */
  | { module: "title" }
  /** A being as a profile: name, handle, bio, follow. */
  | { module: "profile" }
  /** What the space holds, as a list. `source` is where items come from. */
  | { module: "feed"; source: "items" | "followed" | "held"; kinds: string[]; order: Order; group: boolean; keys: boolean; empty: string }
  /** Choosing the feed's order. */
  | { module: "sort"; choices: Order[] }
  /** Writing something new into the space. */
  | { module: "composer"; enter: "submit" | "newline"; title: boolean; limit: number | null; label: string; region: Region }
  /** Who wrote an item and when. */
  | { module: "byline"; handle: boolean; time: "ago" | "clock" }
  /** An item's own title, where it has one. */
  | { module: "heading" }
  /** One prop marked by many people: likes, emoji reactions, votes. */
  | { module: "reactions"; prop: string; values: (string | number)[]; show: "count" | "score"; open: boolean; region: ItemRegion }
  /** Replies in an item: counted, nested in place, or opened beside the list. */
  | { module: "thread"; show: "count" | "nested" | "panel"; depth: number }
  /** Reposting and quoting an item into your own posts. */
  | { module: "repost"; quote: boolean }
  /** An item's attached image. */
  | { module: "media" }
  /** Things placed in an item: a game, a list. */
  | { module: "embeds" }
  /** Items the space pins, marked. */
  | { module: "pins" }
  /** Who holds roles in the space, grouped by the named roles. */
  | { module: "members"; roles: string[] }
  /** A side card about the space. */
  | { module: "about" }
  /** Ephemeral items from the spaces of a kind, viewed one at a time. */
  | { module: "stories"; kind: string }
  /** Pages and folders under the space, as a tree. */
  | { module: "tree"; kinds: string[] }
  /** A page's ordered blocks, edited in place. */
  | { module: "blocks" }
  /** A page's outgoing links, tags and backlinks. */
  | { module: "links"; rel: string }
  /** A container's items as rows of named props. */
  | { module: "table" }
  /** The link graph of everything under the space. */
  | { module: "graph"; kind: string; rel: string };

export type ModuleId = ModuleEntry["module"];

export interface Composition {
  /** The preset it started from, for stylesheets to key on (`data-composition`). */
  preset: string;
  modules: ModuleEntry[];
}

/** A person's own change to a space's composition: modules taken out, then entries added or replaced. */
export interface Patch {
  remove: ModuleId[];
  add: ModuleEntry[];
}

export interface Decoded<T> {
  value: T;
  problems: string[];
}

type Obj = Record<string, Json>;
const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

class Bad extends Error {}

const get = {
  str(o: Obj, k: string, fallback: string): string {
    const v = o[k];
    if (v === undefined) return fallback;
    if (typeof v !== "string") throw new Bad(`${k} must be a string`);
    return v;
  },
  strOrNull(o: Obj, k: string): string | null {
    const v = o[k];
    if (v === undefined || v === null) return null;
    if (typeof v !== "string") throw new Bad(`${k} must be a string`);
    return v;
  },
  bool(o: Obj, k: string, fallback: boolean): boolean {
    const v = o[k];
    if (v === undefined) return fallback;
    if (typeof v !== "boolean") throw new Bad(`${k} must be true or false`);
    return v;
  },
  int(o: Obj, k: string, fallback: number): number {
    const v = o[k];
    if (v === undefined) return fallback;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new Bad(`${k} must be a whole number`);
    return v;
  },
  intOrNull(o: Obj, k: string): number | null {
    const v = o[k];
    return v === undefined || v === null ? null : get.int(o, k, 0);
  },
  strs(o: Obj, k: string, fallback: string[]): string[] {
    const v = o[k];
    if (v === undefined) return fallback;
    if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) throw new Bad(`${k} must be a list of strings`);
    return v;
  },
  values(o: Obj, k: string, fallback: (string | number)[]): (string | number)[] {
    const v = o[k];
    if (v === undefined) return fallback;
    if (!Array.isArray(v) || !v.every((x): x is string | number => typeof x === "string" || typeof x === "number")) throw new Bad(`${k} must be a list of strings or numbers`);
    return v;
  },
  oneOf<T extends string>(o: Obj, k: string, choices: readonly T[], fallback: T): T {
    const v = o[k];
    if (v === undefined) return fallback;
    const found = choices.find((c) => c === v);
    if (found === undefined) throw new Bad(`${k} must be one of ${choices.join(", ")}`);
    return found;
  },
};

const REGIONS = ["nav", "header", "lead", "items", "trail", "aside"] as const;
const ITEM_REGIONS = ["head", "body", "foot", "side"] as const;
const ORDERS = ["newest", "oldest", "hot", "top"] as const;

function entry(o: Obj): ModuleEntry {
  const module = o.module;
  switch (module) {
    case "spaces":
      return { module, kinds: get.strs(o, "kinds", []), label: get.str(o, "label", ""), home: get.strOrNull(o, "home") };
    case "channels":
      return { module, kind: get.str(o, "kind", "place.channel"), label: get.str(o, "label", "Channels"), from: get.oneOf(o, "from", ["contained", "held"] as const, "contained") };
    case "title":
    case "profile":
    case "heading":
    case "media":
    case "embeds":
    case "pins":
    case "about":
    case "blocks":
    case "table":
      return { module };
    case "feed":
      return {
        module,
        source: get.oneOf(o, "source", ["items", "followed", "held"] as const, "items"),
        kinds: get.strs(o, "kinds", ["message"]),
        order: get.oneOf(o, "order", ORDERS, "newest"),
        group: get.bool(o, "group", false),
        keys: get.bool(o, "keys", false),
        empty: get.str(o, "empty", "Nothing here yet."),
      };
    case "sort": {
      const choices = get.strs(o, "choices", ["hot", "newest", "top"]);
      const bad = choices.find((c) => !(ORDERS as readonly string[]).includes(c));
      if (bad !== undefined) throw new Bad(`${bad} isn't an order`);
      return { module, choices: choices.filter((c): c is Order => (ORDERS as readonly string[]).includes(c)) };
    }
    case "composer":
      return {
        module,
        enter: get.oneOf(o, "enter", ["submit", "newline"] as const, "newline"),
        title: get.bool(o, "title", false),
        limit: get.intOrNull(o, "limit"),
        label: get.str(o, "label", "Write something"),
        region: get.oneOf(o, "region", REGIONS, "lead"),
      };
    case "byline":
      return { module, handle: get.bool(o, "handle", false), time: get.oneOf(o, "time", ["ago", "clock"] as const, "ago") };
    case "reactions":
      return {
        module,
        prop: get.str(o, "prop", "react"),
        values: get.values(o, "values", []),
        show: get.oneOf(o, "show", ["count", "score"] as const, "count"),
        open: get.bool(o, "open", false),
        region: get.oneOf(o, "region", ITEM_REGIONS, "foot"),
      };
    case "thread":
      return { module, show: get.oneOf(o, "show", ["count", "nested", "panel"] as const, "count"), depth: get.int(o, "depth", 1) };
    case "repost":
      return { module, quote: get.bool(o, "quote", true) };
    case "members":
      return { module, roles: get.strs(o, "roles", []) };
    case "stories":
      return { module, kind: get.str(o, "kind", "stories") };
    case "tree":
      return { module, kinds: get.strs(o, "kinds", ["page"]) };
    case "links":
      return { module, rel: get.str(o, "rel", "links") };
    case "graph":
      return { module, kind: get.str(o, "kind", "page"), rel: get.str(o, "rel", "links") };
    default:
      throw new Bad(`no module ${typeof module === "string" ? module : JSON.stringify(module ?? null)}`);
  }
}

function entries(v: Json | undefined, problems: string[]): ModuleEntry[] {
  if (!Array.isArray(v)) {
    problems.push("modules must be a list");
    return [];
  }
  const out: ModuleEntry[] = [];
  v.forEach((e, i) => {
    if (!isObj(e)) {
      problems.push(`module ${String(i)} isn't an object`);
      return;
    }
    try {
      out.push(entry(e));
    } catch (err) {
      if (!(err instanceof Bad)) throw err;
      problems.push(`module ${String(i)}: ${err.message}`);
    }
  });
  return out;
}

export function decodeComposition(v: Json | undefined): Decoded<Composition> | null {
  if (v === undefined || v === null) return null;
  const problems: string[] = [];
  if (!isObj(v)) return { value: { preset: "", modules: [] }, problems: ["a composition must be an object"] };
  const preset = typeof v.preset === "string" ? v.preset : "";
  return { value: { preset, modules: entries(v.modules, problems) }, problems };
}

export function decodePatch(v: Json | undefined): Decoded<Patch> {
  const problems: string[] = [];
  if (!isObj(v)) return { value: { remove: [], add: [] }, problems: v === undefined ? [] : ["a patch must be an object"] };
  const remove = Array.isArray(v.remove) ? v.remove.filter((x): x is ModuleId => typeof x === "string" && MODULE_IDS.has(x)) : [];
  return { value: { remove, add: v.add === undefined ? [] : entries(v.add, problems) }, problems };
}

/** A person's patch over a composition: removed modules go, added ones replace any of the same module or come last. */
export function patched(base: Composition, patch: Patch): Composition {
  const removed = new Set(patch.remove);
  const added = new Map(patch.add.map((e) => [e.module, e]));
  const kept = base.modules.filter((m) => !removed.has(m.module)).map((m) => added.get(m.module) ?? m);
  const fresh = patch.add.filter((e) => !kept.includes(e));
  return { preset: base.preset, modules: [...kept, ...fresh] };
}

export function encodeComposition(c: Composition): Json {
  return { preset: c.preset, modules: c.modules.map((m) => ({ ...m })) };
}

export function encodePatch(p: Patch): Json {
  return { remove: [...p.remove], add: p.add.map((m) => ({ ...m })) };
}

/** Every module's defaults, as the decoder gives them for an entry naming only the module. */
export function defaults(module: ModuleId): ModuleEntry {
  return entry({ module });
}

const MODULE_IDS = new Set<string>([
  "spaces", "channels", "title", "profile", "feed", "sort", "composer", "byline", "heading", "reactions", "thread", "repost", "media", "embeds", "pins", "members", "about", "stories", "tree", "blocks", "links", "table", "graph",
]);

export const ALL_MODULES = [...MODULE_IDS] as ModuleId[];

const m = (module: ModuleId, options: Obj = {}): ModuleEntry => entry({ module, ...options });

/**
 * The platforms. Each is a composition and nothing else; the sites at the made-up domains host
 * these over spaces of the matching kinds.
 */
export const PRESETS = {
  /** A microblog timeline (murmur.social). */
  timeline: {
    preset: "timeline",
    modules: [
      m("composer", { enter: "newline", limit: 280, label: "What's happening?", region: "lead" }),
      m("feed", { source: "followed", order: "newest", keys: true, empty: "Nothing here yet. Follow someone from their profile." }),
      m("byline", { handle: true, time: "ago" }),
      m("repost", { quote: true }),
      m("thread", { show: "count", depth: 1 }),
      m("reactions", { prop: "like", values: [1], show: "count" }),
    ],
  },
  /** A person's profile and posts (murmur.social/@…). */
  profile: {
    preset: "profile",
    modules: [
      m("profile"),
      m("feed", { source: "items", order: "newest", empty: "Nothing you can see yet." }),
      m("byline", { handle: true, time: "ago" }),
      m("repost", { quote: true }),
      m("thread", { show: "count", depth: 1 }),
      m("reactions", { prop: "like", values: [1], show: "count" }),
    ],
  },
  /** A channel server and its channels (porch.chat). */
  server: {
    preset: "server",
    modules: [
      m("spaces", { kinds: ["place.server"], label: "Servers", home: "dm" }),
      m("channels", { kind: "place.channel", label: "Text channels" }),
      m("title"),
      m("feed", { source: "items", order: "oldest", group: true, empty: "No messages yet. Say hi." }),
      m("byline", { time: "clock" }),
      m("pins"),
      m("embeds"),
      m("reactions", { prop: "react", values: ["👍", "❤️", "😂", "🐸", "🎉"], show: "count", open: true }),
      m("thread", { show: "panel", depth: 1 }),
      m("composer", { enter: "submit", label: "Message", region: "trail" }),
      m("members", { roles: ["mod"] }),
    ],
  },
  /** Direct and group messages (porch.chat/dm). */
  dms: {
    preset: "dms",
    modules: [
      m("spaces", { kinds: ["place.server"], label: "Servers", home: "dm" }),
      m("channels", { kind: "place.chat", label: "Direct messages", from: "held" }),
      m("title"),
      m("feed", { source: "items", order: "oldest", group: true, empty: "No messages yet. Say hi." }),
      m("byline", { time: "clock" }),
      m("embeds"),
      m("reactions", { prop: "react", values: ["👍", "❤️", "😂", "🐸", "🎉"], show: "count", open: true }),
      m("composer", { enter: "submit", label: "Message", region: "trail" }),
    ],
  },
  /** A forum community (thicket.forum). */
  forum: {
    preset: "forum",
    modules: [
      m("spaces", { kinds: ["community"], label: "Communities", home: null }),
      m("title"),
      m("sort", { choices: ["hot", "newest", "top"] }),
      m("composer", { enter: "newline", title: true, label: "Text (optional)", region: "lead" }),
      m("feed", { source: "items", order: "hot", empty: "No posts yet." }),
      m("reactions", { prop: "vote", values: [1, -1], show: "score", region: "side" }),
      m("byline", { time: "ago" }),
      m("heading"),
      m("thread", { show: "count", depth: 6 }),
      m("about"),
    ],
  },
  /** An image feed with stories (glimpse.photos). */
  photos: {
    preset: "photos",
    modules: [
      m("stories", { kind: "stories" }),
      m("feed", { source: "held", kinds: ["gallery"], order: "newest", empty: "No photos from people you follow yet." }),
      m("byline", { time: "ago" }),
      m("media"),
      m("reactions", { prop: "like", values: [1], show: "count" }),
      m("thread", { show: "nested", depth: 1 }),
      m("composer", { enter: "submit", label: "Add a comment…", region: "trail" }),
    ],
  },
  /** A notes vault (loam.notes). */
  notes: {
    preset: "notes",
    modules: [m("tree", { kinds: ["page", "journal", "database"] }), m("blocks"), m("table"), m("links", { rel: "links" }), m("graph", { kind: "page", rel: "links" })],
  },
} as const satisfies Record<string, Composition>;

export type PresetName = keyof typeof PRESETS;
