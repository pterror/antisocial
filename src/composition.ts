/**
 * What a space is made of: an ordered list of entries, each naming a module and carrying that
 * module's options as JSON. A platform is a composition, nothing more; a variant is a different list.
 * A space carries its composition as its `composition` prop (set by whoever the core lets set it,
 * normally its admins), and a person can lay a patch over any space for themselves alone, kept in
 * their `prefs`. Presets are the compositions a space gets when it carries none.
 *
 * Nothing here knows any module: which names exist and what their options mean is the app's, which
 * loads entries through its own table of modules. An entry that isn't an object with a `module`
 * name is reported as a problem and left out; it never stops the rest of the composition.
 */
import type { Json } from "./actions.ts";

type Obj = Record<string, Json>;

/** One module in a composition: its name, and its options undecoded. */
export interface Entry {
  module: string;
  options: Obj;
}

export interface Composition {
  /** The preset it started from, for stylesheets to key on (`data-composition`). */
  preset: string;
  modules: Entry[];
}

/** A person's own change to a space's composition: modules taken out by name, then entries added or replaced. */
export interface Patch {
  remove: string[];
  add: Entry[];
}

export interface Decoded<T> {
  value: T;
  problems: string[];
}

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function entries(v: Json | undefined, problems: string[]): Entry[] {
  if (!Array.isArray(v)) {
    problems.push("modules must be a list");
    return [];
  }
  const out: Entry[] = [];
  v.forEach((e, i) => {
    if (!isObj(e)) {
      problems.push(`module ${String(i)} isn't an object`);
      return;
    }
    const { module, ...options } = e;
    if (typeof module !== "string") {
      problems.push(`module ${String(i)} names no module`);
      return;
    }
    out.push({ module, options });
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
  const remove = Array.isArray(v.remove) ? v.remove.filter((x): x is string => typeof x === "string") : [];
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

const encodeEntry = (e: Entry): Json => ({ ...e.options, module: e.module });

export function encodeComposition(c: Composition): Json {
  return { preset: c.preset, modules: c.modules.map(encodeEntry) };
}

export function encodePatch(p: Patch): Json {
  return { remove: [...p.remove], add: p.add.map(encodeEntry) };
}

const m = (module: string, options: Obj = {}): Entry => ({ module, options });

/**
 * The platforms. Each is a composition and nothing else; the sites at the made-up domains host
 * these over spaces of the matching kinds. Options left out take the module's own defaults.
 */
export const PRESETS = {
  /** A microblog timeline (quipline.social). */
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
  /** A person's profile and posts (quipline.social/@…). */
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
  /** A channel server and its channels (roomful.chat). */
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
  /** Direct and group messages (roomful.chat/dm). */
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
  /** A forum community (threadhouse.forum). */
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
  /** An image feed with stories (photoloop.pics). */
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
  /** A notes vault (jotter.notes). */
  notes: {
    preset: "notes",
    modules: [m("tree", { kinds: ["page", "journal", "database"] }), m("blocks"), m("table"), m("links", { rel: "links" }), m("graph", { kind: "page", rel: "links" })],
  },
} satisfies Record<string, Composition>;

export type PresetName = keyof typeof PRESETS;
