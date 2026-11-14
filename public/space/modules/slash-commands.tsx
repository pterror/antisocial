/**
 * The block menu notes apps open on "/": typed at a line's start or after a space, it lists what the
 * line can become or what can be put there, filtered by what's typed after it. A block's type is
 * markdown in its text (`# ` a heading, `- [ ] ` a to-do, a fence around code), so every reader of the
 * text (the editor, the reader, any client or adapter reading markdown) sees the same type. Its suggestions are
 * handed to writers by the wiring, and the types it can turn a block into to whatever offers "Turn
 * into".
 */
import { startCompletion } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import type { Suggest } from "../../text/editor.tsx";
import { opt, options, Bad, type Obj } from "../options.ts";

/**
 * One entry of the menu. Its parts say what choosing it does, each optional: `turn` is the prefix the
 * line's text takes ("" for plain text), `wrap` the lines put around it, `insert` text written where
 * "/" was typed (`|` is where the cursor goes), `make` the kind of a thing made inside the page shown
 * and linked from there.
 */
export interface SlashItem {
  label: string;
  section: string;
  /** An icon meaning. */
  icon: string;
  /** What's typed for it in markdown, shown beside it. */
  hint: string;
  turn?: string;
  wrap?: readonly [string, string];
  insert?: string;
  make?: string;
}

const BASIC = "Basic blocks";

export const SLASH_ITEMS: readonly SlashItem[] = [
  { label: "Text", section: BASIC, icon: "text", hint: "", turn: "" },
  { label: "Heading 1", section: BASIC, icon: "heading-1", hint: "#", turn: "# " },
  { label: "Heading 2", section: BASIC, icon: "heading-2", hint: "##", turn: "## " },
  { label: "Heading 3", section: BASIC, icon: "heading-3", hint: "###", turn: "### " },
  { label: "Bulleted list", section: BASIC, icon: "list", hint: "-", turn: "- " },
  { label: "Numbered list", section: BASIC, icon: "list-ordered", hint: "1.", turn: "1. " },
  { label: "To-do list", section: BASIC, icon: "list-todo", hint: "[]", turn: "- [ ] " },
  { label: "Page", section: BASIC, icon: "file", hint: "", make: "page" },
  { label: "Quote", section: BASIC, icon: "quote", hint: ">", turn: "> " },
  { label: "Divider", section: BASIC, icon: "divider", hint: "***", insert: "***" },
  { label: "Link to page", section: BASIC, icon: "link", hint: "[[", insert: "[[|" },
  { label: "Code", section: BASIC, icon: "code", hint: "```", wrap: ["```\n", "\n```"] },
  { label: "Database", section: "Databases", icon: "database", hint: "", make: "database" },
];

const textOr = (v: Json | undefined, what: string): string => {
  if (typeof v !== "string") throw new Bad(`${what} must be a string`);
  return v;
};

function wrapOf(v: Json): readonly [string, string] {
  if (!Array.isArray(v) || v.length !== 2) throw new Bad("wrap must be two strings");
  return [textOr(v[0], "wrap"), textOr(v[1], "wrap")];
}

function slashItem(v: Json): SlashItem {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Bad("each item must be an object");
  const item: SlashItem = { label: textOr(v.label, "label"), section: textOr(v.section ?? BASIC, "section"), icon: textOr(v.icon ?? "text", "icon"), hint: textOr(v.hint ?? "", "hint") };
  const wrap = v.wrap === undefined ? undefined : wrapOf(v.wrap);
  return {
    ...item,
    ...(v.turn === undefined ? {} : { turn: textOr(v.turn, "turn") }),
    ...(wrap === undefined ? {} : { wrap }),
    ...(v.insert === undefined ? {} : { insert: textOr(v.insert, "insert") }),
    ...(v.make === undefined ? {} : { make: textOr(v.make, "make") }),
  };
}

export const slashCommandsOptions = options({
  items: opt.json(SLASH_ITEMS as unknown as Json, (v) => {
    if (!Array.isArray(v)) throw new Bad("items must be a list");
    return v.map(slashItem);
  }),
});

export type SlashCommandsOptions = ReturnType<typeof slashCommandsOptions.decode>;
export const decodeSlashCommands = (o: Obj): SlashCommandsOptions => slashCommandsOptions.decode(o);

/** Placed in a composition, it brings no part of its own: its suggestions and turnings are wired to writers. */
export function slashCommands() {
  return {};
}

/** The prefix a block's first line carries for its type, and the fence around code. */
const PREFIX = /^(#{1,6} |[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> )/;
const FENCED = /^```[^\n]*\n([\s\S]*?)\n?```$/;

/** A block's text as plain text: its type's prefix and fence taken off. */
export function plainOf(text: string): string {
  const fenced = FENCED.exec(text);
  return (fenced === null ? text : (fenced[1] ?? "")).replace(PREFIX, "");
}

/**
 * A block's text turned into the item's type, and where the cursor goes in it. A numbered item
 * follows the number on the line before.
 */
export function turned(text: string, item: SlashItem, before: string): { text: string; cursor: number } {
  const plain = plainOf(text);
  if (item.wrap !== undefined) {
    const [open, close] = item.wrap;
    return { text: `${open}${plain}${close}`, cursor: open.length + plain.length };
  }
  const number = /^(\d+)([.)]) /.exec(before);
  const prefix = item.turn !== undefined && /^\d+[.)] $/.test(item.turn) && number !== null ? `${String(Number(number[1]) + 1)}${number[2] ?? "."} ` : (item.turn ?? "");
  return { text: `${prefix}${plain}`, cursor: prefix.length + plain.length };
}

/** A type a block can be turned into, for menus beside a block ("Turn into"). */
export interface Turning {
  label: string;
  icon: string;
  turn: (text: string, before: string) => { text: string; cursor: number };
}

/** The items that turn a block into another type. */
export function turnings(o: SlashCommandsOptions): Turning[] {
  return o.items.filter((i) => i.turn !== undefined || i.wrap !== undefined).map((i) => ({ label: i.label, icon: i.icon, turn: (text, before) => turned(text, i, before) }));
}

export interface SlashSuggestNeeds {
  act: (action: Action) => Promise<Outcome>;
  /** The page what's made goes into; null where nothing can be made. */
  into: () => string | null;
  linkTo: (id: string) => string;
  go: (url: string) => void;
  icon: (meaning: string) => Element;
}

/** "/" at a line's start or after a space, and the words typed after it up to the cursor; a space straight after it closes the menu. */
const TYPED = /(?:^|\s)\/((?:[^\s/][^/\n]{0,30})?)$/;

/** The item's effect on the line where "/" and what followed it, from `from` to `to`, were typed. */
function applying(item: SlashItem, n: SlashSuggestNeeds) {
  return (view: EditorView, from: number, to: number) => {
    const line = view.state.doc.lineAt(from);
    const rest = line.text.slice(0, from - line.from) + line.text.slice(to - line.from);
    if (item.turn !== undefined || item.wrap !== undefined) {
      const before = line.number > 1 ? view.state.doc.line(line.number - 1).text : "";
      const t = turned(rest, item, before);
      view.dispatch({ changes: { from: line.from, to: line.to, insert: t.text }, selection: { anchor: line.from + t.cursor }, userEvent: "input.type" });
      return;
    }
    if (item.insert !== undefined) {
      const at = item.insert.indexOf("|");
      const text = item.insert.replace("|", "");
      const whole = rest.trim() === "";
      const start = whole ? line.from : from;
      view.dispatch({ changes: whole ? { from: line.from, to: line.to, insert: text } : { from, to, insert: text }, selection: { anchor: start + (at < 0 ? text.length : at) }, userEvent: "input.type" });
      if (at >= 0) startCompletion(view);
      return;
    }
    view.dispatch({ changes: { from, to, insert: "" }, userEvent: "delete" });
    const into = n.into();
    if (item.make === undefined || into === null) return;
    const title = "Untitled";
    const props: Record<string, Json> = item.make === "database" ? { name: title, columns: ["title"] } : { title };
    void n.act(make(item.make, { in: into, props, readers: [`read@${into}`] })).then((out) => {
      if (!out.ok || out.made === undefined) return;
      const url = n.linkTo(out.made);
      const at = view.state.selection.main.head;
      view.dispatch({ changes: { from: at, insert: `[${title}](${url})` }, userEvent: "input" });
      n.go(url);
    });
  };
}

/**
 * Suggestions after "/": the menu's items, in their sections, matched against what's typed after the
 * "/"; choosing one replaces the "/" too.
 */
export function slashSuggest(o: SlashCommandsOptions, n: SlashSuggestNeeds): Suggest {
  const offered = o.items.map((item) => ({
    makes: item.make !== undefined,
    option: { label: item.label, section: item.section, ...(item.hint === "" ? {} : { detail: item.hint }), icon: () => n.icon(item.icon), apply: (view: EditorView, from: number, to: number) => { applying(item, n)(view, from - 1, to); } },
  }));
  return (read, pos) => {
    const m = TYPED.exec(read(Math.max(0, pos - 40), pos));
    if (m === null) return undefined;
    const canMake = n.into() !== null;
    return { from: pos - (m[1] ?? "").length, to: pos, options: offered.filter((x) => canMake || !x.makes).map((x) => x.option) };
  };
}
