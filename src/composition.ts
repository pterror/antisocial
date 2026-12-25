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
 *
 * Stored compositions from before Round 13 are a flat list (`modules`) whose places each module
 * decided; `fromFlat` turns one into a tree, given where the app puts each entry.
 */
import type { Json } from "./actions.ts";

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

/**
 * Where the app puts an entry of a flat composition: in which regions of the standard layout, as
 * which modules (one flat entry may become more than one module in the tree).
 */
export type Place = (e: Entry) => { region: string; entry: Entry }[];

/** The layout every flat composition had: navigation, a main column, a side, and the inside of items. */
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

export function fromFlat(preset: string, modules: Entry[], place: Place): Composition {
  const { layout, item } = standardLayout();
  for (const e of modules) {
    for (const p of place(e)) {
      const target = regionNamed(layout, p.region) ?? regionNamed(item, p.region);
      (target ?? layout).children.push(p.entry);
    }
  }
  return { preset, layout, item };
}

function flatEntries(v: Json | undefined, problems: string[]): Entry[] {
  if (!Array.isArray(v)) {
    problems.push("modules must be a list");
    return [];
  }
  const out: Entry[] = [];
  v.forEach((e, i) => {
    const n = node(e, `module ${String(i)}`, problems);
    if (n !== null && !isRegion(n)) out.push(n);
  });
  return out;
}

/**
 * A stored composition. A flat one (before Round 13) is turned into a tree by `place`; with no
 * `place`, its entries are reported as problems rather than guessed at.
 */
export function decodeComposition(v: Json | undefined, place?: Place): Decoded<Composition> | null {
  if (v === undefined || v === null) return null;
  const problems: string[] = [];
  if (!isObj(v)) return { value: { preset: "", ...standardLayout() }, problems: ["a composition must be an object"] };
  const preset = typeof v.preset === "string" ? v.preset : "";
  if (v.layout === undefined && v.modules !== undefined) {
    const flat = flatEntries(v.modules, problems);
    if (place === undefined) return { value: { preset, ...standardLayout() }, problems: [...problems, "a flat composition needs the app to place its modules"] };
    return { value: fromFlat(preset, flat, place), problems };
  }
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

const m = (module: string, options: Obj = {}): Entry => ({ module, options });
const r = (name: string, dir: Direction, children: Node[], extra: { size?: number; toggle?: string; hidden?: boolean; label?: string; landmark?: Landmark; when?: Record<string, boolean> } = {}): Region => ({ region: name, dir, size: extra.size ?? null, toggle: extra.toggle ?? null, ...(extra.hidden === true ? { hidden: true } : {}), ...(extra.label === undefined ? {} : { label: extra.label }), ...(extra.landmark === undefined ? {} : { landmark: extra.landmark }), ...(extra.when === undefined ? {} : { when: extra.when }), children });

/** A poll's length choices, `unit` minutes each, from `from` to `to`, labelled by `label`. */
const steps = (from: number, to: number, unit: number, label: (n: number) => string) => Array.from({ length: to - from + 1 }, (_, i) => ({ label: label(from + i), minutes: (from + i) * unit }));
const HOUR = 60;
const DAY = 24 * HOUR;

/** Discord's poll: made in a dialog from the composer's "+", with its own question, emoji on answers, one or many answers, a vote button, results on the side. */
const ROOMFUL_POLL = m("poll", {
  answers: 10, answerLength: 55, question: "Question", questionLength: 300, answersLabel: "Answers", emoji: true, multiple: "Allow Multiple Answers",
  length: [{ label: "Duration", choices: [{ label: "1 hour", minutes: HOUR }, { label: "4 hours", minutes: 4 * HOUR }, { label: "8 hours", minutes: 8 * HOUR }, { label: "24 hours", minutes: DAY }, { label: "3 days", minutes: 3 * DAY }, { label: "1 week", minutes: 7 * DAY }, { label: "2 weeks", minutes: 14 * DAY }], start: 3 }],
  surface: "dialog", start: "Create Poll", title: "Create a Poll", placeholder: "Type your answer", add: "Add another answer", post: "Post",
  vote: "Vote", change: "Remove Vote", peek: "Show results", back: "Go back to vote", end: "End Poll Now", voters: true, one: "Select one answer", many: "Select one or more answers", ended: "Poll closed", units: "narrow",
});

/** X's poll: choices under the post's words, which ask the question; a press votes, for good. */
const QUIPLINE_POLL = m("poll", {
  answers: 4, answerLength: 25,
  length: [{ label: "Days", choices: steps(0, 7, DAY, String), start: 1 }, { label: "Hours", choices: steps(0, 23, HOUR, String), start: 0 }, { label: "Minutes", choices: steps(0, 59, 1, String), start: 0 }],
  start: "Poll", placeholder: "Choice {n}", add: "Add a choice", remove: "Remove poll", ended: "Final results", units: "long",
});

/** Reddit's poll post: options under the title and body, a vote button, results once voted. */
const THREADHOUSE_POLL = m("poll", {
  answers: 6, answerLength: 120, length: [{ label: "Voting length", choices: steps(1, 7, DAY, (n) => `${String(n)} ${n === 1 ? "Day" : "Days"}`), start: 2 }],
  start: "Poll", placeholder: "Option {n}", add: "Add Option", vote: "Vote", votes: ["{n} total vote", "{n} total votes"], ended: "Voting closed", units: "long",
});

/** X's Mute and Block over the primitives: a block is a mute, no notices, and a deny on one's own places. */
const QUIPLINE_PERSON = [
  { label: "Mute {name}", undo: "Unmute {name}", does: ["mute"] },
  { label: "Block {name}", undo: "Unblock {name}", does: ["mute", "quiet", "deny"] },
];

/** The inside of a post on a microblog: avatar beside, byline over the text, actions under it. */
const postItem = (actions: Node[]) =>
  r("item", "column", [
    r("context", "row", [m("included-by", { verb: "reposted" })]),
    r("post", "row", [
      r("side", "column", [m("avatar")], { size: 40 }),
      r("content", "column", [
        r("head", "row", [m("byline", { handle: true, time: "ago", avatar: false }), m("edit", { part: "tool", within: 60, times: 5 }), m("person-actions", { label: "More", actions: QUIPLINE_PERSON })]),
        r("body", "column", [m("edit", { part: "mark", marker: "last-edited", history: true }), m("media"), m("attachments", { layout: "grid", altBadge: true }), m("video", { autoplay: true }), QUIPLINE_POLL, m("link-preview", { max: 1, pick: "last", layout: "large", withMedia: false }), m("quote"), m("mentions", { roles: false, broadcast: [] })]),
        r("foot", "row", actions),
      ]),
    ]),
  ]);

/** Discord's voice message: a waveform with its length and the speeds it plays at; its recorder sits beside the field. */
const ROOMFUL_VOICE = m("voice", { speeds: [1, 1.5, 2] });

/** A chat message: avatar beside, the reply it answers above, the byline, text, embeds, reactions, its threads, tools on hover. */
const chatItem = (threads: Node[]) => r("item", "column", [
  r("divider", "row", [m("day-divider"), m("unreads")]),
  r("message", "row", [
    r("side", "column", [m("avatar", { grouped: "time" })], { size: 40 }),
    r("content", "column", [
      r("context", "row", [m("muted", { label: "Blocked message", show: "Show message", hide: "Hide message" }), m("reply-preview"), m("provenance")]),
      r("head", "row", [m("byline", { time: "day", avatar: false, heading: true }), m("pins", { mark: "" })]),
      r("body", "column", [m("edit", { part: "mark", marker: "edited", enter: "submit" }), ROOMFUL_POLL, m("attachments"), m("video"), ROOMFUL_VOICE, m("link-preview", { max: 5 }), m("embeds"), m("events"), m("publish", { ask: "This message will be sent to every server following this channel. It can't be unpublished." })]),
      r("foot", "row", [m("reactions", { prop: "react", values: ["👍", "❤️", "😂", "🐸", "🎉", "😮", "😢", "🙏", "🔥", "👀", "💯", "✨"], show: "count", open: true, quick: 3, any: true }), m("mentions")]),
      r("threads", "row", threads),
    ]),
  ]),
  r("tools", "row", [m("item-tools", { reply: true, react: true, thread: true }), m("edit", { part: "tool" }), m("share-to", { label: "Forward" }), m("person-actions", { label: "More", actions: [{ label: "Block {name}", undo: "Unblock {name}", does: ["mute", "quiet"] }] })], { size: 0 }),
]);

/**
 * Discord's threads: a thread is a place of its own, started from a message (born in it) or from
 * nothing (born in the channel), relating to its channel by `parent`; under its starter, its name,
 * count and latest message; opened in a panel beside the conversation, with its own archive and
 * members. Archived after the inactivity it was made with (Discord's default, 3 days), as readers
 * see it.
 */
const THREAD_ARCHIVE = 3 * 24 * 60;
const DISCORD_THREADS: Node[] = [m("thread-summary", { parts: ["started"] }), m("thread-summary", { parts: ["name", "count", "latest"] })];
const THREAD_SIDE = r("thread", "column", [
  r("thread-tools", "row", [m("thread-join"), m("thread-archive")]),
  m("thread-start", { title: "New Thread", name: "Thread Name", message: "Enter a message to start the conversation!", archiveAfter: THREAD_ARCHIVE }),
  m("thread-view", { label: "Message {name}" }),
], { size: 420, landmark: "complementary", label: "Thread sidebar" });

/**
 * A Discord forum channel, drawn in place of the server's conversation: a post is a thread born in
 * the channel with a title, its first message inside it and tags from the channel's own; the list
 * sorts by latest activity or by when posts were made, and lays out as a list or a gallery as the
 * viewer chooses. A channel carries it as its own composition.
 */
const FORUM_TAGS = { set: "tagsOffered", on: "tags", max: 5 };
const forumChannel = {
  preset: "forum-channel",
  layout: r("conversation", "column", [
    r("forum-bar", "row", [
      m("thread-start", { collapsed: "New Post", title: "New Post", nameLabel: "Post title", name: "Give your post a title", message: "Type something…", submit: "Post", labels: FORUM_TAGS, archiveAfter: THREAD_ARCHIVE }),
      m("sort", { choices: ["active", "newest"], names: { newest: "Date posted" }, label: "Sort by" }),
      m("choice", { setting: "roomful.forum-layout", label: "View as", choices: [{ value: "list", label: "List", icon: "list" }, { value: "gallery", label: "Gallery", icon: "grid" }] }),
      m("labels", { ...FORUM_TAGS, title: "Forum tags", label: "Tag", in: "shown" }),
    ]),
    r("forum-tags", "row", [m("label-filter", FORUM_TAGS)]),
    r("items", "column", [m("feed", { source: "items", kinds: ["place.thread"], order: "active", windowed: false, empty: "No posts yet. Start one with New Post." })]),
  ]),
  item: r("item", "row", [
    r("card", "column", [
      r("title", "row", [m("thread-summary", { parts: ["name"] })]),
      r("tags", "row", [m("labels", { ...FORUM_TAGS, in: "shown", choose: false })]),
      r("first", "row", [m("thread-summary", { parts: ["first"] })]),
      r("foot", "row", [m("thread-summary", { parts: ["count", "activity"], uncounted: 1 })]),
    ]),
    r("picture", "column", [m("thread-summary", { parts: ["picture"] })]),
  ]),
};
/** Discord's notification levels, as its bell words them. */
const ROOMFUL_LEVELS: Obj[] = [
  { label: "All Messages", causes: ["in", "mention", "born", "rel"] },
  { label: "Only @mentions", causes: ["mention/you", "mention/role", "born/message/message"] },
  { label: "Nothing", causes: [] },
];
const roomfulBell = (space: string, mute: { shown: string; space: string }) =>
  m("notify-settings", { space, shown: "{name}", levels: ROOMFUL_LEVELS, default: { space: "", shown: "Use Server Default", item: "Default" }, fallback: "Only @mentions", mute: { ...mute, item: "" } });

/**
 * Discord's audit log over the space's history: each kind of op as Discord words what it did.
 * A kick is the core's revokes of membership; a ban is those and a deny, and covers the kick.
 */
const ROOMFUL_AUDIT: Obj[] = [
  { action: "server-update", label: "Update Server", verb: "set", on: "space", prop: "name", text: "{by} updated the server name", detail: "Changed the name from {from} to {value}" },
  { action: "server-update", label: "Update Server", verb: "set", on: "space", prop: "topic", text: "{by} updated the server", detail: "Changed the description to {value}" },
  { action: "server-update", label: "Update Server", verb: "set", on: "space", prop: ["composition", "style"], text: "{by} updated the server", detail: "Changed how the server looks" },
  { action: "invites-pause", label: "Pause Invites", verb: "set", on: "space", prop: "invitesPaused", text: "{by} changed whether invites are paused", detail: "Paused until {time}" },
  { action: "channel-create", label: "Create Channel", verb: "genesis", on: "thing", kind: "place.channel", text: "{by} created #{scope}" },
  { action: "channel-update", label: "Update Channel", verb: "set", on: "thing", kind: "place.channel", prop: "name", text: "{by} updated #{scope}", detail: "Changed the name from {from} to {value}" },
  { action: "channel-update", label: "Update Channel", verb: "set", on: "thing", kind: "place.channel", prop: "topic", text: "{by} updated #{scope}", detail: "Changed the topic to {value}" },
  { action: "member-role-update", label: "Update Member Roles", verb: "grant", on: "space", role: "mod", text: "{by} updated roles for {target}", detail: "Added {role}" },
  { action: "member-role-update", label: "Update Member Roles", verb: "revoke", on: "space", role: "mod", deny: false, text: "{by} updated roles for {target}", detail: "Removed {role}" },
  { action: "member-ban", label: "Ban Member", verb: "revoke", on: "space", deny: true, text: "{by} banned {target}", covers: ["member-kick"] },
  { action: "member-kick", label: "Kick Member", verb: "revoke", on: "space", role: ["read", "write"], deny: false, text: "{by} kicked {target}" },
  { action: "member-add", label: "Add Member", verb: "grant", on: "space", role: ["read", "write"], text: "{by} added {target} to the server" },
  { action: "message-pin", label: "Pin Message", verb: "relate", on: "thing", kind: "place.channel", rel: "pins", text: "{by} pinned a message in #{scope}" },
  { action: "message-unpin", label: "Unpin Message", verb: "unrelate", on: "thing", kind: "place.channel", rel: "pins", text: "{by} unpinned a message in #{scope}" },
  { action: "emoji-create", label: "Create Emoji", verb: "genesis", on: "thing", kind: "emoji", text: "{by} created the emoji :{name}:" },
  { action: "emoji-update", label: "Update Emoji", verb: "set", on: "thing", kind: "emoji", prop: "name", text: "{by} updated the emoji :{value}:", detail: "Changed the name from :{from}: to :{value}:" },
  { action: "emoji-delete", label: "Delete Emoji", verb: "relate", on: "space", rel: "hides", text: "{by} removed the emoji :{target}:" },
];

/**
 * The channels Discord's Create Channel offers that something here builds, each as its parts (the
 * wording from memory: Discord's help refuses automated fetches). An announcement channel is a text
 * channel naming a followers container, written by the server's moderators; a forum channel carries
 * its own composition. Voice, Stage and Media aren't offered: nothing here carries voice (AG-7), and
 * no composition here is a media channel.
 */
const ROOMFUL_CHANNEL_TYPES: Obj[] = [
  { label: "Text", description: "Send messages, images, GIFs, emoji, opinions, and puns", icon: "hash" },
  { label: "Forum", description: "Create a space for organized discussions", icon: "forum", composition: "forum-channel" },
  { label: "Announcement", description: "Important updates for people in and out of the server", icon: "announce", writers: ["mod@{space}"], followers: { name: "{space} #{name}", readers: ["read@{channel}"], writers: ["*"] } },
];

/**
 * Discord's friends, where no conversation is open: both relate to each other by `friends` (AG-21's
 * two relations); one side alone is a request, accepted by relating back.
 */
const ROOMFUL_FRIENDS = m("following", { rel: "friends", part: "friends", places: [], friends: "Friends", all: "All", pending: "Pending", add: "Add Friend", allHeading: "All friends — {n}", pendingHeading: "Pending — {n}", addNote: "You can add friends with their Roomful username.", send: "Send Friend Request", sent: "Success! Your friend request to {name} was sent.", notFound: "Hm, didn't work. Double check that the username is correct.", incoming: "Incoming Friend Request", outgoing: "Outgoing Friend Request", accept: "Accept", ignore: "Ignore", cancelRequest: "Cancel", message: "Message", remove: "Remove Friend" });

/** The parts of a chat client every porch view shares: the rail, and the user panel under the side column. */
const rail = r("rail", "column", [m("skip-link", { label: "Skip to content", to: "main" }), m("spaces", { kinds: ["place.server"], label: "Servers", home: "dm", homeCounts: ["place.chat"] }), m("create-space", { kind: "place.server", child: "place.channel", childName: "general", label: "Add a server" })], { size: 72, landmark: "navigation", label: "Servers sidebar" });

/** A chat's main column: the header, the conversation (with `home` first, for when none is open), search results, `beside` it, and the side column with `aside` over the member list. */
const chatMain = (header: Node[], members: "space" | "shown", beside: Node[], aside: Node[], kinds: string[], home: Node[] = []): Region =>
  r("main", "column", [
    r("header", "row", header, { landmark: "region", label: "Channel header" }),
    r("body", "row", [
      r("conversation", "column", [...home, r("unreads", "column", [m("unreads")]), r("items", "column", [m("feed", { source: "items", kinds, order: "oldest", group: true, announce: true, empty: "No messages yet. Say hi." })]), r("trail", "column", [m("composer", { enter: "submit", label: "Message {name}", replies: true, attach: "files", attachBytes: 10 * 1024 * 1024, menu: "Add", bar: ["voice"] }), m("typing")])]),
      r("results", "column", [m("search-panel")], { size: 420 }),
      ...beside,
      r("aside", "column", [...aside, m("members", { roles: ["mod"], of: members })], { size: 240, toggle: "roomful.members" }),
    ]),
  ], { landmark: "main" });

/** Discord's Inbox: what concerns the viewer, in a layer under the header's button, hidden until opened. */
const INBOX_TOGGLE = m("toggle", { setting: "roomful.inbox", icon: "inbox", label: "Inbox", hidden: true });
const inbox = r("inbox", "column", [m("notifications", { title: "Inbox", tabs: [{ label: "For You", causes: ["*"] }, { label: "Unreads", list: "unreads" }, { label: "Mentions", causes: ["mention"] }], defaults: ["mention", "born/message/message", "born/message/mark/react"], within: ["place.server", "place.channel", "place.chat"], shown: ["mention", "born/message/message", "in"], empty: "You're all caught up. Mentions and replies show up here." })], { toggle: "roomful.inbox", hidden: true });

const chatOverlay = r("overlay", "stack", [inbox, m("person-card"), m("person-modal"), m("space-settings", { pictures: ["icon"], roles: {} }), m("roles"), m("user-settings"), m("who-reacted"), m("invite"),
  m("moderation", {
    actions: [
      { label: "Kick", does: ["revoke-membership"], ask: "{name} loses access to this server, and can come back with a new invite.", done: "Kicked {name}. A new invite lets them back." },
      { label: "Ban", does: ["revoke-membership", "deny"], ask: "{name} loses access to this server and can't come back, even with an invite.", done: "Banned {name}." },
    ],
  }),
  m("confirm"),
  m("emoji"),
  m("space-profile", { title: "Server profile", fields: ["name"], pictures: ["avatar"] }),
  m("share-to", { label: "Forward", heading: "Forward To", kinds: ["place.channel", "place.chat"], within: ["place.server"], copy: ["text", "attachments"], relate: [], provenance: ["read@{into}"], note: "Add an optional message...", many: 5 }),
  m("space-invites"),
  m("audit-log", { rules: ROOMFUL_AUDIT }),
  m("export-data", { label: "Data & Privacy", title: "Request all of my data", button: "Request data", note: "Get a copy of what you've made here: your profiles, messages, reactions, follows and settings, with the files you attached. It comes as a zip of JSON and the files themselves, with a readme of what's where." }),
  m("presence"),
]);

/** The backgrounds Threadhouse offers for flair, post and user alike. */
const FLAIR_COLOURS = ["#d9480f", "#c2255c", "#9c36b5", "#6741d9", "#1971c2", "#0c8599", "#099268", "#2f9e44", "#e8a200", "#495057", "#dee2e6", "#ffe066"];

/** Reddit's mod log over a community's history, in Reddit's words for each action. */
const THREADHOUSE_AUDIT: Obj[] = [
  { action: "editsettings", label: "Edit settings", verb: "set", on: "space", prop: ["name", "topic", "composition", "style"], text: "{by} edited community settings", detail: "{prop}" },
  { action: "editflair", label: "Edit flair", verb: "set", on: "space", prop: "flairs", text: "{by} edited post flair templates" },
  { action: "addmoderator", label: "Add moderator", verb: "grant", on: "space", role: "mod", text: "{by} added u/{target} as a moderator" },
  { action: "removemoderator", label: "Remove moderator", verb: "revoke", on: "space", role: "mod", deny: false, text: "{by} removed u/{target} as a moderator" },
  { action: "banuser", label: "Ban user", verb: "revoke", on: "space", deny: true, text: "{by} banned u/{target}", covers: ["removecontributor"] },
  { action: "removecontributor", label: "Remove approved user", verb: "revoke", on: "space", role: ["read", "write"], deny: false, text: "{by} removed u/{target}" },
  { action: "removelink", label: "Remove post", verb: "relate", on: "space", rel: "hides", text: "{by} removed a post: {target}" },
  { action: "sticky", label: "Sticky post", verb: "relate", on: "space", rel: "pins", text: "{by} stickied a post: {target}" },
];

/**
 * Quipline's pages: the site's navigation, the page's main column, and the side column with search
 * beside them. Its notices are of what happens on its posts and to its people (a follow is of the
 * person), of the causes X tells of.
 */
const QUIPLINE_PLACES = ["posts", "follows", "being"];
const QUIPLINE_HEARD = ["born", "rel/follows", "rel/includes", "rel/reposts", "rel/member", "mention"];
const QUIPLINE_NAV: Node[] = [m("site-nav", { items: ["home", "explore", "notifications", "messages", "bookmarks", "profile", "more"], action: "Post", notices: QUIPLINE_PLACES, heard: QUIPLINE_HEARD, more: ["lists", "settings"], labels: { settings: "Settings and privacy" } }), m("account")];
/** X's follow: Following says Unfollow under the pointer and asks first; a protected account's follow is Pending until approved. */
const QUIPLINE_FOLLOWS = { places: ["posts"], follow: "Follow", following: "Following", back: "Follow back", requested: "Pending", unfollow: "Unfollow", ask: "Unfollow {name}?", cancel: "Cancel your follow request to {name}?", requests: "Follower requests", confirm: "Accept", decline: "Decline", privacy: "Protect your posts", privacyNote: "When selected, your posts and other account information are only visible to people who follow you." };
const QUIPLINE_FOLLOWING = m("following", QUIPLINE_FOLLOWS);
/** X's Lists: people whose posts make a timeline of their own, public or private. */
const QUIPLINE_LISTS = { places: ["posts"], title: "Your Lists", create: "Create a new List", add: "Pick a List", entry: "Add/remove {name} from Lists", private: "Make private", done: "Create", empty: "You haven't created or followed any Lists. When you do, they'll show up here.", members: "{n} Members" };
const POST_COMPOSER = { enter: "newline", limit: 280, label: "What's happening?", avatar: true, tools: "off", attach: "media", attachMax: 4, alt: true };
const quipline = (main: Region, aside: Node[] = [m("search-box", { label: "Search", suggest: true }), m("trends", { title: "Trending now" }), m("who-to-follow")]): Region =>
  r("space", "row", [
    m("skip-link", { label: "Skip to main content", to: "main" }),
    m("skip-link", { label: "Skip to trending", to: "aside" }),
    r("nav", "column", QUIPLINE_NAV, { size: 260, landmark: "banner" }),
    main,
    r("aside", "column", aside, { size: 350, landmark: "complementary", label: "Sidebar" }),
    r("overlay", "stack", [m("profile-editor", { removable: ["bannerImage"] }), m("composer", { ...POST_COMPOSER, surface: "dialog" }), m("emoji", { most: 0 }), QUIPLINE_FOLLOWING, m("confirm"), m("lists", { ...QUIPLINE_LISTS, part: "dialog" })]),
  ]);
/** A post on Quipline: reply, repost or quote, like, bookmark. */
const QUIP = postItem([m("thread", { show: "count", depth: 1 }), m("repost", { quote: true }), m("reactions", { prop: "like", values: [1], show: "count" }), m("saved")]);

/** Photoloop's navigation rail; its Notifications slides a panel out beside it. */
const PHOTO_NOTICES = "photoloop.notifications";
/** Instagram's follow: a person is followed through their pictures; a private account's approved followers are granted their pictures and stories. */
const PHOTO_FOLLOWS = { places: ["gallery"], grants: ["gallery", "stories"], follow: "Follow", following: "Following", back: "Follow Back", requested: "Requested", ask: "Unfollow {name}?", requests: "Follow requests", confirm: "Confirm", decline: "Delete", privacy: "Private account", privacyNote: "When your account is public, your profile and posts can be seen by anyone. When your account is private, only the followers you approve can see what you share, including your photos and your stories." };
const PHOTO_FOLLOWING = m("following", PHOTO_FOLLOWS);
/** Instagram's notification settings: per kind of notice, off, from those you follow, or from everyone. */
const PHOTO_FROM = [{ label: "Off", from: "none" }, { label: "From profiles I follow", from: "follows" }, { label: "From everyone", from: "everyone" }];
const PHOTO_HEARD = ["born", "rel/follows", "rel/includes", "mention"];
/** Instagram's Notifications panel: by age, follow back, each post's picture. */
const PHOTO_NOTIFICATIONS = r("notices", "column", [m("notifications", {
  title: "Notifications",
  tabs: [{ label: "All", causes: ["*"] }],
  defaults: PHOTO_HEARD,
  within: ["gallery", "being"],
  shown: [],
  sections: [{ label: "This week", days: 7 }, { label: "This month", days: 30 }, { label: "Earlier" }],
  follow: ["rel/follows"],
  grouped: ["born/message/mark", "rel/includes"],
  requests: ["rel/follows"],
  above: ["follow-requests"],
  pictures: true,
  words: { "born/message/message": "commented on your post.", "born/message/mark/like": "liked your post.", "rel/follows": "started following you.", "mention/you": "mentioned you in a comment.", born: "commented on your post.", rel: "shared your post." },
  empty: "Activity on your posts. When someone likes or comments on one of your posts, you'll see it here.",
})], { toggle: PHOTO_NOTICES, hidden: true });
const PHOTO_NAV = r("nav", "column", [m("site-nav", { items: ["home", "search", "explore", "messages", "notifications", "create", "profile", "more"], action: null, acts: ["create"], notices: ["gallery", "being"], heard: PHOTO_HEARD, panels: { notifications: PHOTO_NOTICES }, more: ["settings"] }), PHOTO_NOTIFICATIONS], { size: 245 });
/** Instagram's Create: photos and videos, up to 20 in one post, with a caption, into one's own pictures. */
const PHOTO_CREATE = m("composer", { surface: "dialog", label: "Write a caption…", into: "own", own: "gallery", attach: "media", attachMax: 20, alt: true, tools: "off", enter: "newline", submit: "Share" });

/** Instagram's Restrict, Mute and Block over the primitives. */
const PHOTOLOOP_PERSON = [{ label: "Restrict {name}", undo: "Unrestrict {name}", does: ["restrict", "quiet"] }, { label: "Mute {name}", undo: "Unmute {name}", does: ["mute"] }, { label: "Block {name}", undo: "Unblock {name}", does: ["mute", "quiet", "deny"] }];
/** A post on a photo site: who, the picture, its actions, the caption, comments. */
const PHOTO = r("item", "column", [
      r("head", "row", [m("byline", { time: "ago", avatar: true, name: "handle" }), m("edit", { part: "tool" }), m("person-actions", { label: "More", actions: PHOTOLOOP_PERSON })]),
      r("photo", "column", [m("media"), m("attachments", { layout: "grid" }), m("carousel"), m("video", { autoplay: true, loop: true, controls: false, sound: true })]),
      r("foot", "row", [m("reactions", { prop: "like", values: [1], show: "count" }), m("thread", { show: "count", label: "" }), m("saved", { label: "Save" })]),
      r("body", "column", [m("edit", { part: "mark", marker: "none" })]),
      r("more", "column", [m("thread", { show: "count", icon: false, label: "View all {count} comments", one: "View 1 comment" })], { when: { focused: false } }),
      r("comments", "column", [r("replies", "column", [m("thread", { show: "nested", depth: 1, reply: false })], { when: { focused: true } }), m("composer", { enter: "submit", label: "Add a comment…" }), m("mentions", { roles: false, broadcast: [] })]),
    ]);

/**
 * The platforms. Each is a composition and nothing else; the sites at the made-up domains host
 * these over spaces of the matching kinds. Options left out take the module's own defaults.
 */
export const PRESETS = {
  /** A microblog timeline (quipline.social). */
  timeline: {
    preset: "timeline",
    layout: quipline(
      r("main", "column", [
        r("header", "column", [m("title", { text: "Home" })]),
        r("lead", "column", [m("composer", { ...POST_COMPOSER, into: "own" })]),
        r("items", "column", [m("feed", { source: "followed", order: "newest", keys: true, empty: "Nothing here yet. Follow someone from their profile." })]),
      ], { size: 600, landmark: "main" }),
    ),
    item: QUIP,
  },
  /** A person's profile and posts (quipline.social/@…). */
  profile: {
    preset: "profile",
    layout: quipline(r("main", "column", [r("header", "column", [m("profile"), m("person-actions", { label: "More", actions: QUIPLINE_PERSON })]), r("items", "column", [m("feed", { source: "items", order: "newest", empty: "Nothing you can see yet.", closed: "These posts are protected", closedNote: "Only approved followers can see these posts. To request access, click Follow." })])], { size: 600, landmark: "main" })),
    item: QUIP,
  },
  /** What concerns the viewer (quipline.social/notifications). */
  notifications: {
    preset: "notifications",
    layout: quipline(r("main", "column", [r("items", "column", [m("notifications", { tabs: [{ label: "All", causes: ["*"] }, { label: "Mentions", causes: ["mention"] }], defaults: QUIPLINE_HEARD, within: QUIPLINE_PLACES, requests: ["rel/follows"], above: ["follow-requests"] })])], { size: 600, landmark: "main" })),
    item: QUIP,
  },
  /**
   * Search and what's being written about (quipline.social/explore), under X's tabs. For You is the
   * trends and the posts most liked as this device counts them (no ranking for the viewer: CF3, CF14);
   * News, posts sharing links (no news source at the edge); Sports and Entertainment, posts using the
   * word (the stand-in index has no topics by category).
   */
  explore: {
    preset: "explore",
    layout: quipline(
      r("main", "column", [
        r("header", "column", [m("search-box", { label: "Search", suggest: true })]),
        r("items", "tabs", [
          r("for-you", "column", [m("trends", { title: "Trends for you", n: 5 }), m("search-results", { text: "", tabs: [{ id: "top", label: "Posts", kinds: ["message"], places: ["posts"], sort: "top" }], n: 20, empty: "Nothing to show yet. Posts people like show up here." })], { label: "For You" }),
          r("trending", "column", [m("trends", { title: "Trending", n: 20, days: 30 })], { label: "Trending" }),
          r("news", "column", [m("search-results", { text: "", tabs: [{ id: "news", label: "News", kinds: ["message"], places: ["posts"], has: ["link"], sort: "newest" }], n: 20, empty: "No news yet. Posts sharing links show up here." })], { label: "News" }),
          r("sports", "column", [m("search-results", { text: "sports ", tabs: [{ id: "sports", label: "Sports", kinds: ["message"], places: ["posts"], sort: "newest" }], n: 20, empty: "Nothing about sports yet." })], { label: "Sports" }),
          r("entertainment", "column", [m("search-results", { text: "entertainment ", tabs: [{ id: "entertainment", label: "Entertainment", kinds: ["message"], places: ["posts"], sort: "newest" }], n: 20, empty: "Nothing about entertainment yet." })], { label: "Entertainment" }),
        ]),
      ], { size: 600, landmark: "main" }),
      [m("who-to-follow")],
    ),
    item: QUIP,
  },
  /** The viewer's lists, and a list's timeline (quipline.social/i/lists[/<list>]). */
  lists: {
    preset: "lists",
    layout: quipline(r("main", "column", [r("header", "column", [m("lists", { ...QUIPLINE_LISTS, part: "index" }), m("lists", { ...QUIPLINE_LISTS, part: "header" })]), r("items", "column", [m("feed", { source: "list", order: "newest", empty: "Posts from the people on this List show up here." })])], { size: 600, landmark: "main" })),
    item: QUIP,
  },
  /**
   * Settings and privacy (quipline.social/settings): protecting one's posts, follower requests, and
   * whom notifications come from, as one column where X has a list of sections beside the one open.
   */
  settings: {
    preset: "settings",
    layout: quipline(r("main", "column", [
      r("header", "column", [m("title", { text: "Settings" })]),
      r("audience", "column", [m("following", { ...QUIPLINE_FOLLOWS, part: "privacy" }), m("following", { ...QUIPLINE_FOLLOWS, part: "requests" })]),
      r("filters", "column", [m("notify-from", { title: "Notifications", rows: [{ label: "Notifications from", cause: "*", choices: [{ label: "Everyone", from: "everyone" }, { label: "Only people you follow", from: "follows" }] }] })]),
    ], { size: 600, landmark: "main" })),
    item: QUIP,
  },
  /** The viewer's saved posts (quipline.social/i/bookmarks). */
  bookmarks: {
    preset: "bookmarks",
    layout: quipline(r("main", "column", [r("items", "column", [m("saved", { title: "Bookmarks" })])], { size: 600, landmark: "main" })),
    item: QUIP,
  },
  /** Direct messages, the conversations beside the one open (quipline.social/messages). */
  messages: {
    preset: "messages",
    layout: r("space", "row", [
      m("skip-link", { label: "Skip to main content", to: "main" }),
      r("nav", "column", QUIPLINE_NAV, { size: 260, landmark: "banner" }),
      r("conversations", "column", [m("title", { text: "Messages" }), m("channels", { kind: "place.chat", label: "Conversations", from: "held", create: true })], { size: 390, landmark: "region", label: "Messages" }),
      r("main", "column", [
        r("header", "row", [m("title", { rename: true })]),
        r("items", "column", [m("feed", { source: "items", order: "oldest", announce: true, empty: "Choose a conversation, or start a new one." })]),
        r("trail", "column", [m("typing", { one: "", two: "", three: "", many: "" }), m("composer", { enter: "submit", label: "Start a new message", tools: "off", attach: "media", attachMax: 4, bar: ["voice"] })]),
      ], { landmark: "main" }),
      r("overlay", "stack", [m("emoji", { most: 0 }), m("confirm"), m("unreads", { bar: "", line: "", keys: false })]),
    ]),
    item: r("item", "column", [
      r("head", "row", [m("byline", { time: "ago", avatar: true, heading: true })]),
      r("body", "column", [m("attachments", { layout: "grid" }), m("video"), m("voice"), m("link-preview", { max: 1 }), m("mentions", { roles: false, broadcast: [] })]),
      r("foot", "row", [m("reactions", { prop: "react", values: ["😂", "😲", "😢", "🔥", "👍", "👎"], show: "count", open: true, any: true })]),
    ]),
  },
  /** A channel server and its channels (roomful.chat). */
  server: {
    preset: "server",
    layout: r("space", "row", [
      rail,
      r("side", "column", [m("space-menu"), m("events"), m("onboarding"), r("channels", "column", [m("channels", { kind: "place.channel", label: "Text channels", followed: "announce", icons: [{ preset: "forum-channel", icon: "forum" }] }), m("channel-threads")]), m("user-panel")], { size: 240, landmark: "navigation", label: "Channels" }),
      chatMain([m("title"), m("thread-join", { of: "shown" }), m("thread-archive", { of: "shown" }), m("follow-into", { note: "Get this channel's published messages in a channel of a server you manage.", count: "Channels following: {n}", readers: ["admin@{source}"] }), m("threads-browser", { label: "Threads" }), roomfulBell("{name}", { shown: "Mute Channel", space: "Mute Server" }), m("pins"), m("toggle", { setting: "roomful.members", icon: "members", label: "Member list" }), m("message-search", { label: "Search" }), INBOX_TOGGLE], "space", [THREAD_SIDE], [], ["message", "notice", "place.thread"]),
      { ...chatOverlay, children: [...chatOverlay.children, m("create-channel", { types: ROOMFUL_CHANNEL_TYPES })] },
    ]),
    item: chatItem(DISCORD_THREADS),
  },
  /** Direct and group messages (roomful.chat/dm). */
  dms: {
    preset: "dms",
    layout: r("space", "row", [
      rail,
      r("side", "column", [r("channels", "column", [m("channels", { kind: "place.chat", label: "Direct messages", from: "held", create: true })]), m("user-panel")], { size: 240, landmark: "navigation", label: "Private channels" }),
      chatMain([m("title", { rename: true, empty: "Direct Messages" }), roomfulBell("All direct messages", { shown: "Mute Conversation", space: "" }), m("pins"), m("toggle", { setting: "roomful.members", icon: "members", label: "Member list" }), m("message-search", { label: "Search" }), INBOX_TOGGLE], "shown", [], [m("thread-panel")], ["message", "notice"], [ROOMFUL_FRIENDS]),
      chatOverlay,
    ]),
    item: chatItem([m("thread", { show: "panel", depth: 1 })]),
  },
  /** A forum community (threadhouse.forum). */
  forum: {
    preset: "forum",
    layout: r("space", "column", [
      m("skip-link", { label: "Skip to main content", to: "main" }),
      r("banner", "column", [
        m("community-header", { parts: ["banner"] }),
        r("community", "row", [
          m("community-header", { parts: ["name"] }),
          r("actions", "row", [m("community-header", { parts: ["mod"] }), m("notify-settings", { label: "Community notifications", space: "{name}", levels: [{ label: "Frequent", causes: ["in", "mention", "born", "rel"] }, { label: "Low", causes: ["mention", "born/message/message"] }, { label: "Off", causes: [] }] }), m("community-header", { parts: ["join"] })]),
        ]),
      ], { landmark: "region", label: "Community" }),
      r("body", "row", [
        r("nav", "column", [m("spaces", { kinds: ["community"], label: "Communities", home: null }), m("create-space", { kind: "community", label: "Create a community" })], { size: 240, landmark: "navigation", label: "Sidebar" }),
        r("main", "column", [
          r("lead", "column", [r("bar", "row", [m("sort", { choices: ["hot", "newest", "top"] }), m("composer", { enter: "newline", title: true, label: "Text (optional)", collapsed: "Create post", attach: "media", attachMax: 20, alt: true, kinds: "Text" })])]),
          r("items", "column", [m("feed", { source: "items", order: "hot", empty: "No posts yet." })]),
        ], { landmark: "main" }),
        r("aside", "column", [m("about"), m("space-profile", { title: "User flair", fields: ["flair"], button: "Edit your user flair", colours: FLAIR_COLOURS }), m("events", { surface: "card", title: "Upcoming events", answers: [], channels: [], shareTo: "", repeats: ["once", "weekly", "monthly", "yearly"], create: "Add event", empty: "No upcoming events." }), m("moderators")], { size: 312, landmark: "complementary", label: "About this community" }),
      ]),
      r("overlay", "stack", [m("space-settings", { noun: "Community", pictures: ["icon", "bannerImage"] }), m("share-to", { label: "Crosspost", kinds: ["community"], copy: [], relate: ["reposts"], title: true }), m("post-flair", { colours: FLAIR_COLOURS }), m("audit-log", { title: "Mod log", rules: THREADHOUSE_AUDIT, byUser: "Moderator", byAction: "Action", empty: "No mod actions yet." })]),
    ]),
    item: r("item", "row", [r("side", "column", [m("reactions", { prop: "vote", values: [1, -1], show: "score" })], { size: 40 }), r("content", "column", [r("head", "row", [m("byline", { time: "ago", avatar: true, prefix: "u/" }), m("edit", { part: "mark", marker: "edited-ago" }), m("edit", { part: "tool" }), m("person-actions", { label: "More", actions: [{ label: "Block u/{name}", undo: "Unblock u/{name}", does: ["mute", "quiet"] }] })]), r("title", "row", [m("heading"), m("post-flair")]), r("body", "column", [m("quote"), THREADHOUSE_POLL, m("attachments", { layout: "grid" }), m("carousel", { dots: false, counter: true, narrowest: "1/1", widest: "16/9" }), m("video", { autoplay: true }), m("link-preview", { layout: "compact" })]), r("foot", "row", [m("thread", { show: "count", depth: 6, words: true }), m("share-to", { label: "Crosspost" }), r("follow", "row", [m("notify-settings", { label: "Follow post", item: "This post", levels: [{ label: "Follow: every comment", causes: ["born", "in", "mention"] }, { label: "Replies to me", causes: ["born/message/message", "mention"] }, { label: "Off", causes: [] }] })], { when: { focused: true } })])])]),
  },
  /** An image feed with stories (photoloop.pics). */
  photos: {
    preset: "photos",
    layout: r("space", "row", [
      PHOTO_NAV,
      r("main", "column", [r("lead", "column", [m("stories", { kind: "stories" })]), r("items", "column", [m("feed", { source: "followed", order: "newest", empty: "No photos from people you follow yet." })])], { size: 630, landmark: "main" }),
      r("aside", "column", [m("account", { compact: true }), m("search-box", { label: "Search", suggest: true }), m("who-to-follow", { label: "Suggested for you", count: 5 })], { size: 320, landmark: "complementary", label: "Suggestions" }),
      r("overlay", "stack", [m("post-modal"), PHOTO_CREATE, m("emoji", { most: 0 }), PHOTO_FOLLOWING, m("confirm")]),
    ]),
    item: PHOTO,
  },
  /** A person's profile on a photo site: their header over a grid of their pictures, each opening over the page (photoloop.pics/<id>/). */
  "photo-profile": {
    preset: "photo-profile",
    layout: r("space", "row", [
      PHOTO_NAV,
      r("main", "column", [r("header", "column", [m("profile", { of: "gallery", tabs: ["Posts", "Reels", "Tagged"], at: "", counts: [{ count: "followers", label: "followers" }, { count: "following", label: "following" }] }), m("person-actions", { label: "More", actions: PHOTOLOOP_PERSON }), m("highlights")]), r("items", "column", [m("gallery", { columns: 3, shape: "3/4", tabs: { reels: { types: ["video/"], shape: "9/16" } }, emptyTabs: { reels: "No reels yet." }, closed: "This account is private", closedNote: "Follow to see their photos and videos." })])], { size: 935, landmark: "main" }),
      r("overlay", "stack", [m("post-modal"), PHOTO_CREATE, m("profile-editor", { pictures: ["avatar"], crop: false }), m("emoji", { most: 0 }), PHOTO_FOLLOWING, m("confirm")]),
    ]),
    item: PHOTO,
  },
  /** The viewer's settings on a photo site: whether the account is private, and whom notices come from (photoloop.pics/accounts/settings/). */
  "photo-settings": {
    preset: "photo-settings",
    layout: r("space", "row", [
      PHOTO_NAV,
      r("main", "column", [
        r("header", "column", [m("title", { text: "Settings" })]),
        r("privacy", "column", [m("title", { text: "Account privacy" }), m("following", { ...PHOTO_FOLLOWS, part: "privacy" })]),
        r("notifications", "column", [m("notify-from", { title: "Notifications", rows: [{ label: "Likes", cause: "born/message/mark/like", choices: PHOTO_FROM }, { label: "Comments", cause: "born/message/message", choices: PHOTO_FROM }, { label: "New followers", cause: "rel/follows", choices: [{ label: "Off", from: "none" }, { label: "From everyone", from: "everyone" }] }] })]),
      ], { size: 600, landmark: "main" }),
      r("overlay", "stack", [PHOTO_FOLLOWING, m("confirm")]),
    ]),
    item: PHOTO,
  },
  /** A notes vault (jotter.notes). */
  notes: {
    preset: "notes",
    layout: r("space", "row", [
      r("nav", "column", [m("note-search"), m("tree", { kinds: ["page", "journal", "database"] })], { size: 260, landmark: "navigation", label: "Sidebar" }),
      r("main", "column", [r("bar", "row", [m("page-actions")]), r("items", "column", [m("document", { handles: true }), m("slash-commands"), m("page-links"), m("table"), m("graph", { kind: "page", rel: "links" })])], { landmark: "main" }),
      r("aside", "column", [m("links", { rel: "links" })], { size: 300, toggle: "jotter.side" }),
    ]),
    item: r("item", "column", []),
  },
} satisfies Record<string, Composition>;

export type PresetName = keyof typeof PRESETS;

/** Compositions a space inside another carries as its own (`composition`), drawn inside the outer one's frame (`withInner`). */
export const INNER = { "forum-channel": forumChannel } satisfies Record<string, Composition>;

/**
 * A person's change to a space, before Round 13: module names taken out, then entries that replace
 * one of the same module or are placed by `place`. Kept so stored prefs still apply; a person's own
 * composition is now a whole tree.
 */
export function withFlatPatch(base: Composition, v: Json | undefined, place: Place): Decoded<Composition> {
  const problems: string[] = [];
  if (!isObj(v)) return { value: base, problems: v === undefined ? [] : ["a patch must be an object"] };
  const removed = new Set(Array.isArray(v.remove) ? v.remove.filter((x): x is string => typeof x === "string") : []);
  const added = v.add === undefined ? [] : flatEntries(v.add, problems);
  const byName = new Map(added.map((e) => [e.module, e]));
  const used = new Set<string>();
  const map = (r: Region): Region => ({
    ...r,
    children: r.children
      .filter((n) => isRegion(n) || !removed.has(n.module))
      .map((n) => {
        if (isRegion(n)) return map(n);
        const replace = byName.get(n.module);
        if (replace === undefined) return n;
        used.add(n.module);
        return replace;
      }),
  });
  const out: Composition = { preset: base.preset, layout: map(base.layout), item: map(base.item) };
  for (const e of added) {
    if (used.has(e.module)) continue;
    for (const p of place(e)) (regionNamed(out.layout, p.region) ?? regionNamed(out.item, p.region) ?? out.layout).children.push(p.entry);
  }
  return { value: out, problems };
}
