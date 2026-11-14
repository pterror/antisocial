/**
 * Typed shapes for the kinds this prototype makes, decoded once from a scope's props where they
 * leave the core. Past this point a prop is read by name only by the one module that declares it (a
 * poll on a message, an event, a highlight), decoding it itself from `Thing.props`; a kind decoded
 * nowhere here is `other`. A prop that doesn't decode is reported as a `malformed` thing, never
 * guessed at.
 *
 * The core keeps props as JSON, and the tic-tac-toe kind (the spike's own) keeps its board as a
 * nine-character string; that is decoded here into cells and not passed on.
 */
import type { State } from "./core.ts";

type Json = State["props"][string];

export type Mark = "x" | "o";
export type Cell = Mark | null;
export type Board = readonly [Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell, Cell];

export interface BlobRef {
  blob: string;
  type: string;
}

/**
 * Where a picture's bytes are: the thing and the blob prop holding them, and their hash, so a reader
 * asks for these bytes and not whatever the prop holds later. Readers of `scope` may read them.
 */
export interface Picture {
  scope: string;
  prop: string;
  blob: string;
  type: string;
}

/** The pictures a profile may carry, by prop: the avatar, and the banner over a profile page or card. */
export const PROFILE_PICTURES = ["avatar", "bannerImage"] as const;
export type ProfilePicture = (typeof PROFILE_PICTURES)[number];

/** The pictures a place may carry, by prop: its icon (a server's, a community's), and its banner. */
export const PLACE_PICTURES = ["icon", "bannerImage"] as const;
export type PlacePicture = (typeof PLACE_PICTURES)[number];

/**
 * How a space wants to be drawn: its composition, if it carries one, and its owner's stylesheets.
 * A stylesheet is untrusted text from whoever could set it; it is drawn only through the sanitiser.
 */
export interface Look {
  /** The stored composition, undecoded: only the app knows where a flat one's modules go. */
  composition: Json | null;
  /** A stylesheet stored before Round 20, for no page in particular; not drawn, since nothing chose where it applies. */
  style: string;
  /**
   * The owner's stylesheet for each page the space is drawn as, by the page's preset (a being styles
   * its profile on one site without styling the pages other sites draw over it). Each is its own prop
   * (`stylePropOf`), so styling one page never overwrites another's.
   */
  styles?: Readonly<Record<string, string>>;
}

const STYLE = "style:";

/** The prop holding a space's owner stylesheet for pages drawn from `preset`. */
export const stylePropOf = (preset: string): string => `${STYLE}${preset}`;

/**
 * A file attached to an item: declared in the item's `attachments` prop when it's made, its bytes
 * attached afterwards as the blob prop `prop`. Until they are, it's declared but not `ready`.
 */
export interface Attachment {
  prop: string;
  name: string;
  type: string;
  /** In bytes, as its uploader declared. */
  size: number;
  /** Words standing for an image or video, for whoever can't see it. */
  alt: string;
  ready: boolean;
}

export interface ListEntry {
  title: string;
  where: string;
}

/** A flair's colours, as Reddit's moderators set them: its background, and its text's colour. Each is `#rrggbb`. */
export interface FlairColours {
  background: string;
  color: string;
}

/**
 * A flair as it's stored, wherever it is (a place's list, a post's, a person's profile): its text, or
 * an object `{ text, background, color }` for one with colours. Colours that aren't `#rrggbb` are
 * left out, so they can be drawn into a style without being read as CSS.
 */
export function flairValue(v: Json | undefined): { text: string; colours: FlairColours | null } | null {
  if (typeof v === "string") return v === "" ? null : { text: v, colours: null };
  if (!isObj(v) || typeof v.text !== "string" || v.text === "") return null;
  const hex = (c: Json | undefined) => (typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? c : null);
  const background = hex(v.background);
  const color = hex(v.color);
  return { text: v.text, colours: background === null || color === null ? null : { background, color } };
}

/** A flair as it's stored: its text alone where it has no colours. */
export const flairJson = (text: string, colours: FlairColours | null): Json => (colours === null ? text : { text, background: colours.background, color: colours.color });

/** A profile's fields; an empty one says nothing, so a space's profile shows the being's own there. */
export interface ProfileFields {
  name: string;
  handle: string;
  bio: string;
  pronouns: string;
  /** A CSS colour, or empty for one derived from the being; drawn where there's no banner picture. */
  banner: string;
  flair: string;
  /** The flair's colours, where it has any. */
  flairColours?: FlairColours;
  /** A label shown by the name, as a platform marks what isn't a person (Discord's APP and SERVER). */
  tag: string;
}

export const PROFILE_FIELDS = ["name", "handle", "bio", "pronouns", "banner", "flair", "tag"] as const satisfies readonly (keyof ProfileFields)[];

export function profileFields(props: Record<string, Json>): ProfileFields {
  const flair = flairValue(props.flair);
  return { name: str(props.name) ?? "", handle: str(props.handle) ?? "", bio: str(props.bio) ?? "", pronouns: str(props.pronouns) ?? "", banner: str(props.banner) ?? "", flair: flair?.text ?? "", ...(flair?.colours ? { flairColours: flair.colours } : {}), tag: str(props.tag) ?? "" };
}

/**
 * A label a place offers what's in it and an item carries (Reddit's post flair, a Discord forum's
 * tags): its text, its emoji where it has one, and its colours where it has any. Labels aren't
 * identity: an item keeps the label as it was when chosen, and is matched to the place's by text.
 */
export interface Label {
  text: string;
  emoji: string;
  colours: FlairColours | null;
}

/**
 * A label as it's stored: its text, or `{ text, emoji?, background?, color? }`; colours count only
 * as a `#rrggbb` pair (`flairValue`). Read from either, and written as text alone where that's all.
 */
export function labelValue(v: Json | undefined): Label | null {
  const f = flairValue(v);
  if (f === null) return null;
  return { text: f.text, emoji: isObj(v) ? (str(v.emoji) ?? "") : "", colours: f.colours };
}

export const labelJson = (l: Label): Json => (l.emoji === "" ? flairJson(l.text, l.colours) : { ...(l.colours === null ? {} : { background: l.colours.background, color: l.colours.color }), text: l.text, emoji: l.emoji });

/** A prop holding labels holds one label, or a list of them; one is written as itself (a post's flair), more as a list (a post's tags). */
export const labelsValue = (v: Json | undefined): Label[] => (Array.isArray(v) ? v : [v]).flatMap((x) => labelValue(x) ?? []);
export const labelsJson = (list: readonly Label[]): Json => (list.length === 1 && list[0] !== undefined ? labelJson(list[0]) : list.map(labelJson));

/** The props that hold labels an item carries, and the props that hold the labels a place offers. */
const LABEL_PROPS = ["flair", "tags"] as const;
const LABEL_SET_PROPS = ["flairs", "tagsOffered"] as const;

/** Labels by the prop holding them; a prop with none is left out. */
function labelsIn(props: Record<string, Json>, names: readonly string[]): Record<string, Label[]> | null {
  const out: Record<string, Label[]> = {};
  for (const p of names) {
    const list = labelsValue(props[p]);
    if (list.length > 0) out[p] = list;
  }
  return Object.keys(out).length === 0 ? null : out;
}

export type Typed =
  | { kind: "game"; board: Board; turn: Mark | null; x: string | null; o: string | null; winner: Mark | "draw" | null }
  | { kind: "message"; text: string; title: string | null; image: BlobRef | null; attachments: Attachment[]; published: number | null; replyTo: string | null; /** A label its author chose from its place's (post flair). */ flair?: string; /** Its colours, as they were in the place's list when chosen. */ flairColours?: FlairColours; /** Labels it carries from its place's (post flair, tags), by prop. */ labels?: Record<string, Label[]> }
  | { kind: "mark"; values: Record<string, string | number> }
  /** `orderList`: the ids of its `order` kept as a Loro movable list (`ids`), which concurrent reorders merge into; null while its order is a plain list or none. */
  | { kind: "page"; title: string; body: string; day: string | null; orderList: string[] | null }
  | { kind: "block"; text: string }
  | { kind: "list"; name: string; entries: ListEntry[] }
  /** A being: who acts, by its key. How it is shown is a profile of its own, which views find for it. `name` is the label it was made with. */
  | { kind: "being"; name: string; posts: string | null; follows: string | null; stories: string | null; notes: string | null; gallery: string | null; prefs: string | null; look: Look }
  | { kind: "place"; place: string; name: string; topic: string; columns: string[]; look: Look; /** The labels its posts may carry (post flair). */ flairs?: string[]; /** The colours of those labels that have any, by label. */ flairColours?: Readonly<Record<string, FlairColours>>; icon?: Picture; bannerImage?: Picture; /** Where those who follow it record their follows: a container of its own (an announcement channel). */ followers?: string;
      /** The labels what's in it may carry, by prop (post flair, a forum's tags). */ labelSets?: Record<string, Label[]>;
      /** Labels it carries itself, by prop (a forum post's tags). */ labels?: Record<string, Label[]>;
      /** After how long without a new item it counts as archived, in minutes (a thread's). */ archiveAfter?: number;
      /** Whether someone archived it by hand; when they last said is the prop's last edit. */ archived?: boolean }
  /**
   * How one or more beings are shown: a thing of its own, presented by each being that relates to it
   * by `presents` and that it relates to by `presenter`. `for` names the one space it is shown in (a
   * server nickname, a community flair), or none for everywhere.
   */
  | { kind: "profile"; for: string | null; fields: ProfileFields; avatar?: Picture; bannerImage?: Picture }
  /** One of a space's own emoji: a picture (`image`) used by name, written `:name:`. */
  | { kind: "emoji"; name: string; image: BlobRef | null }
  /** Where a copy came from, born in the copy and read by whoever its maker chose: a label copied from the source's place, and the source's time. Its `source` relation names the source. */
  | { kind: "provenance"; label: string; at: number; /** How its maker words the copy ("Forwarded"), where it says; empty for no word. */ verb?: string }
  /** A line in a conversation saying what someone did there (`verb`: "pinned"), made by whoever did it beside what they did; what it's about is its `subject` relation. */
  | { kind: "notice"; verb: string }
  /** A person's own settings: their client theme, their icon sets in fallback order, their motion setting, the sites whose owners' styles they turned off (by host), their own compositions of other spaces (undecoded, as `look.composition`), and settings by key. */
  | { kind: "prefs"; theme: string; icons: string[] | null; motion: "system" | "reduced" | "full"; plain: string[]; patches: Record<string, Json>; settings: Record<string, Json> }
  | { kind: "malformed"; of: string; problem: string }
  | { kind: "other"; of: string };

const str = (v: Json | undefined): string | null => (typeof v === "string" ? v : null);
const isObj = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);
const mark = (v: Json | undefined): Mark | null => (v === "x" || v === "o" ? v : null);

export function parseBoard(cells: Json | undefined): Board | null {
  if (typeof cells !== "string" || !/^[xo ]{9}$/.test(cells)) return null;
  const at = (i: number): Cell => mark(cells.charAt(i));
  return [at(0), at(1), at(2), at(3), at(4), at(5), at(6), at(7), at(8)];
}

function blobRef(v: Json | undefined): BlobRef | null | "bad" {
  if (v === undefined || v === null) return null;
  if (!isObj(v) || typeof v.blob !== "string" || typeof v.type !== "string") return "bad";
  return { blob: v.blob, type: v.type };
}

/** Places: anything people put things in. Their kinds are the prototype's own names for them. */
const PLACES = new Set(["place.chat", "place.server", "place.channel", "place.thread", "posts", "follows", "stories", "gallery", "community", "vault", "journal", "database", "tag", "blog"]);

/** The pictures among `names` that thing `id` carries, each where its bytes are. Only images count. */
export function picturesOf<K extends string>(id: string, props: Record<string, Json>, names: readonly K[]): Partial<Record<K, Picture>> {
  const out: Partial<Record<K, Picture>> = {};
  for (const prop of names) {
    const ref = blobRef(props[prop]);
    if (ref !== null && ref !== "bad" && ref.type.startsWith("image/")) out[prop] = { scope: id, prop, blob: ref.blob, type: ref.type };
  }
  return out;
}

/** `id` is the thing's own, for saying where its pictures are. */
export function decode(kind: string, props: Record<string, Json>, id = ""): Typed {
  const bad = (problem: string): Typed => ({ kind: "malformed", of: kind, problem });
  switch (kind) {
    case "game.tictactoe": {
      const board = parseBoard(props.cells);
      if (board === null) return bad("its board isn't nine cells of x, o or blank");
      const w = props.winner;
      const winner = w === "draw" ? "draw" : mark(w);
      return { kind: "game", board, turn: mark(props.turn), x: str(props.x), o: str(props.o), winner };
    }
    case "message": {
      const image = blobRef(props.image);
      if (image === "bad") return bad("its image isn't a blob reference");
      const attachments = attachmentsOf(props);
      if (attachments === null) return bad("its attachments aren't a list of files");
      const labels = labelsIn(props, LABEL_PROPS);
      return { kind: "message", text: str(props.text) ?? "", title: str(props.title), image, attachments, published: typeof props.published === "number" ? props.published : null, replyTo: str(props.replyTo), ...flairProps(props.flair), ...(labels === null ? {} : { labels }) };
    }
    case "mark": {
      const values: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(props)) if (typeof v === "string" || typeof v === "number") values[k] = v;
      return { kind: "mark", values };
    }
    case "page":
      return { kind: "page", title: str(props.title) ?? str(props.name) ?? "Untitled", body: str(props.body) ?? "", day: str(props.day), orderList: orderListOf(props.order) };
    case "block":
      return { kind: "block", text: str(props.text) ?? "" };
    case "list": {
      const doc = props.doc;
      const raw = isObj(doc) && Array.isArray(doc.items) ? doc.items : [];
      const entries = raw.filter(isObj).map((e) => ({ title: str(e.title) ?? "", where: str(e.where) ?? "" }));
      return { kind: "list", name: str(props.name) ?? "", entries };
    }
    case "being":
      return { kind: "being", name: str(props.name) ?? "", posts: str(props.posts), follows: str(props.follows), stories: str(props.stories), notes: str(props.notes), gallery: str(props.gallery), prefs: str(props.prefs), look: lookOf(props) };
    case "emoji": {
      const image = blobRef(props.image);
      if (image === "bad") return bad("its image isn't a blob reference");
      return { kind: "emoji", name: str(props.name) ?? "", image };
    }
    case "provenance":
      return { kind: "provenance", label: str(props.label) ?? "", at: typeof props.at === "number" ? props.at : 0, ...(typeof props.verb === "string" ? { verb: props.verb } : {}) };
    case "profile":
      return { kind: "profile", for: str(props.for), fields: profileFields(props), ...picturesOf(id, props, PROFILE_PICTURES) };
    case "notice":
      return { kind: "notice", verb: str(props.verb) ?? "" };
    case "prefs": {
      const icons = Array.isArray(props.icons) ? props.icons.filter((i): i is string => typeof i === "string") : null;
      const motion = props.motion === "reduced" || props.motion === "full" ? props.motion : "system";
      const plain = Array.isArray(props.plain) ? props.plain.filter((h): h is string => typeof h === "string") : [];
      return { kind: "prefs", theme: str(props.theme) ?? "", icons, motion, plain, patches: isObj(props.patches) ? props.patches : {}, settings: isObj(props.settings) ? props.settings : {} };
    }
    default: {
      if (!PLACES.has(kind)) return { kind: "other", of: kind };
      const columns = Array.isArray(props.columns) ? props.columns.filter((c): c is string => typeof c === "string") : [];
      const list = (Array.isArray(props.flairs) ? props.flairs : []).flatMap((f) => flairValue(f) ?? []);
      const flairs = list.map((f) => f.text);
      const flairColours = Object.fromEntries(list.flatMap((f) => (f.colours === null ? [] : [[f.text, f.colours]])));
      const followers = str(props.followers);
      const labelSets = labelsIn(props, LABEL_SET_PROPS);
      const labels = labelsIn(props, LABEL_PROPS);
      const after = props.archiveAfter;
      return {
        kind: "place",
        place: kind,
        name: str(props.name) ?? "",
        topic: str(props.topic) ?? "",
        columns,
        look: lookOf(props),
        ...(flairs.length === 0 ? {} : { flairs }),
        ...(Object.keys(flairColours).length === 0 ? {} : { flairColours }),
        ...picturesOf(id, props, PLACE_PICTURES),
        ...(followers === null ? {} : { followers }),
        ...(labelSets === null ? {} : { labelSets }),
        ...(labels === null ? {} : { labels }),
        ...(typeof after === "number" && after > 0 ? { archiveAfter: after } : {}),
        ...(typeof props.archived === "boolean" ? { archived: props.archived } : {}),
      };
    }
  }
}

function orderListOf(order: Json | undefined): string[] | null {
  return isObj(order) && Array.isArray(order.ids) ? order.ids.filter((id): id is string => typeof id === "string") : null;
}

function attachmentsOf(props: Record<string, Json>): Attachment[] | null {
  const raw = props.attachments;
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: Attachment[] = [];
  for (const a of raw) {
    if (!isObj(a) || typeof a.prop !== "string" || a.prop === "" || typeof a.name !== "string") return null;
    const ref = blobRef(props[a.prop]);
    out.push({ prop: a.prop, name: a.name, type: str(a.type) ?? "application/octet-stream", size: typeof a.size === "number" ? a.size : 0, alt: str(a.alt) ?? "", ready: ref !== null && ref !== "bad" });
  }
  return out;
}

function flairProps(v: Json | undefined): { flair?: string; flairColours?: FlairColours } {
  const f = labelsValue(v)[0] ?? null;
  if (f === null) return {};
  return f.colours === null ? { flair: f.text } : { flair: f.text, flairColours: f.colours };
}

function lookOf(props: Record<string, Json>): Look {
  const styles = Object.fromEntries(Object.entries(props).flatMap(([k, v]) => (k.startsWith(STYLE) && typeof v === "string" && v !== "" ? [[k.slice(STYLE.length), v]] : [])));
  return { composition: props.composition ?? null, style: str(props.style) ?? "", ...(Object.keys(styles).length === 0 ? {} : { styles }) };
}
