/**
 * Typed shapes for the kinds this prototype makes, decoded once from a scope's props where they
 * leave the core. Nothing past this point reads a prop by name or renders a raw value. A prop that
 * doesn't decode is reported as a `malformed` thing, never guessed at.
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
 * How a space wants to be drawn: its composition, if it carries one, and its owner's stylesheet.
 * `style` is untrusted text from whoever could set it; it is drawn only through the sanitiser.
 */
export interface Look {
  /** The stored composition, undecoded: only the app knows where a flat one's modules go. */
  composition: Json | null;
  style: string;
}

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

/** A profile's fields; an empty one says nothing, so a space's profile shows the being's own there. */
export interface ProfileFields {
  name: string;
  handle: string;
  bio: string;
  pronouns: string;
  /** A CSS colour, or empty for one derived from the being. */
  banner: string;
  flair: string;
}

export const PROFILE_FIELDS = ["name", "handle", "bio", "pronouns", "banner", "flair"] as const satisfies readonly (keyof ProfileFields)[];

export function profileFields(props: Record<string, Json>): ProfileFields {
  return { name: str(props.name) ?? "", handle: str(props.handle) ?? "", bio: str(props.bio) ?? "", pronouns: str(props.pronouns) ?? "", banner: str(props.banner) ?? "", flair: str(props.flair) ?? "" };
}

/** A label a place offers what's in it (post flair, a forum's tags), with its emoji where it has one. */
export interface Label {
  name: string;
  emoji: string;
}

/** The props that hold labels an item carries, and the props that hold the labels a place offers. */
const LABEL_PROPS = ["flair", "tags"] as const;
const LABEL_SET_PROPS = ["flairs", "tagsOffered"] as const;

/** Labels by the prop holding them, each prop a label or a list of them; a prop with none is left out. */
function labelsOf(props: Record<string, Json>): Record<string, string[]> | null {
  const out: Record<string, string[]> = {};
  for (const p of LABEL_PROPS) {
    const v = props[p];
    const list = typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    const named = list.filter((x) => x !== "");
    if (named.length > 0) out[p] = named;
  }
  return Object.keys(out).length === 0 ? null : out;
}

/** The labels a place offers, by the prop holding them: names, or names with an emoji. */
function labelSetsOf(props: Record<string, Json>): Record<string, Label[]> | null {
  const out: Record<string, Label[]> = {};
  for (const p of LABEL_SET_PROPS) {
    const v = props[p];
    if (!Array.isArray(v)) continue;
    const list = v.flatMap((x): Label[] => (typeof x === "string" && x !== "" ? [{ name: x, emoji: "" }] : isObj(x) && typeof x.name === "string" && x.name !== "" ? [{ name: x.name, emoji: str(x.emoji) ?? "" }] : []));
    if (list.length > 0) out[p] = list;
  }
  return Object.keys(out).length === 0 ? null : out;
}

export type Typed =
  | { kind: "game"; board: Board; turn: Mark | null; x: string | null; o: string | null; winner: Mark | "draw" | null }
  | { kind: "message"; text: string; title: string | null; image: BlobRef | null; attachments: Attachment[]; published: number | null; replyTo: string | null; /** Labels it carries from its place's (post flair, tags), by prop. */ labels?: Record<string, string[]> }
  | { kind: "mark"; values: Record<string, string | number> }
  | { kind: "page"; title: string; body: string; day: string | null }
  | { kind: "block"; text: string }
  | { kind: "list"; name: string; entries: ListEntry[] }
  /** A being: who acts, by its key. How it is shown is a profile of its own, which views find for it. `name` is the label it was made with. */
  | { kind: "being"; name: string; posts: string | null; follows: string | null; stories: string | null; notes: string | null; gallery: string | null; prefs: string | null; look: Look }
  | {
      kind: "place";
      place: string;
      name: string;
      topic: string;
      columns: string[];
      look: Look;
      /** The labels what's in it may carry, by prop (post flair, a forum's tags). */
      labelSets?: Record<string, Label[]>;
      /** Labels it carries itself, by prop (a forum post's tags). */
      labels?: Record<string, string[]>;
      /** After how long without a new item it counts as archived, in minutes (a thread's). */
      archiveAfter?: number;
      /** Whether someone archived it by hand; when they last said is the prop's last edit. */
      archived?: boolean;
    }
  /**
   * How one or more beings are shown: a thing of its own, presented by each being that relates to it
   * by `presents` and that it relates to by `presenter`. `for` names the one space it is shown in (a
   * server nickname, a community flair), or none for everywhere.
   */
  | { kind: "profile"; for: string | null; fields: ProfileFields }
  /** One of a space's own emoji: a picture (`image`) used by name, written `:name:`. */
  | { kind: "emoji"; name: string; image: BlobRef | null }
  /** Where a copy came from, born in the copy and read by whoever its maker chose: a label copied from the source's place, and the source's time. Its `source` relation names the source. */
  | { kind: "provenance"; label: string; at: number }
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

export function decode(kind: string, props: Record<string, Json>): Typed {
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
      const labels = labelsOf(props);
      return { kind: "message", text: str(props.text) ?? "", title: str(props.title), image, attachments, published: typeof props.published === "number" ? props.published : null, replyTo: str(props.replyTo), ...(labels === null ? {} : { labels }) };
    }
    case "mark": {
      const values: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(props)) if (typeof v === "string" || typeof v === "number") values[k] = v;
      return { kind: "mark", values };
    }
    case "page":
      return { kind: "page", title: str(props.title) ?? str(props.name) ?? "Untitled", body: str(props.body) ?? "", day: str(props.day) };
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
      return { kind: "provenance", label: str(props.label) ?? "", at: typeof props.at === "number" ? props.at : 0 };
    case "profile":
      return { kind: "profile", for: str(props.for), fields: profileFields(props) };
    case "prefs": {
      const icons = Array.isArray(props.icons) ? props.icons.filter((i): i is string => typeof i === "string") : null;
      const motion = props.motion === "reduced" || props.motion === "full" ? props.motion : "system";
      const plain = Array.isArray(props.plain) ? props.plain.filter((h): h is string => typeof h === "string") : [];
      return { kind: "prefs", theme: str(props.theme) ?? "", icons, motion, plain, patches: isObj(props.patches) ? props.patches : {}, settings: isObj(props.settings) ? props.settings : {} };
    }
    default: {
      if (!PLACES.has(kind)) return { kind: "other", of: kind };
      const columns = Array.isArray(props.columns) ? props.columns.filter((c): c is string => typeof c === "string") : [];
      const labelSets = labelSetsOf(props);
      const labels = labelsOf(props);
      const after = props.archiveAfter;
      return {
        kind: "place",
        place: kind,
        name: str(props.name) ?? "",
        topic: str(props.topic) ?? "",
        columns,
        look: lookOf(props),
        ...(labelSets === null ? {} : { labelSets }),
        ...(labels === null ? {} : { labels }),
        ...(typeof after === "number" && after > 0 ? { archiveAfter: after } : {}),
        ...(typeof props.archived === "boolean" ? { archived: props.archived } : {}),
      };
    }
  }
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

function lookOf(props: Record<string, Json>): Look {
  return { composition: props.composition ?? null, style: str(props.style) ?? "" };
}
