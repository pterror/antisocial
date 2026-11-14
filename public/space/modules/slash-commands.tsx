/**
 * The block menu notes apps open on "/": typed at a line's start or after a space, it lists what the
 * line can become or what can be put there, filtered by what's typed after it. A block's type is a
 * prop of the block, not its text: an item with a `type` asks the editor to turn its block
 * (`turnBlock`), and writes the type's markdown only in an editor whose lines aren't typed blocks.
 * Its suggestions are handed to writers by the wiring, and the types it can turn a block into to
 * whatever offers "Turn into".
 */
import { startCompletion } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { toMarkdown } from "../../../src/blocks.ts";
import { make } from "../../../src/inputs.ts";
import type { Suggest } from "../../text/editor.tsx";
import { turnBlock } from "../../text/block-types.ts";
import { opt, options, Bad, type Obj } from "../options.ts";

/**
 * One entry of the menu. Its parts say what choosing it does, each optional: `type` is the type the
 * block becomes, `insert` text written where "/" was typed (`|` is where the cursor goes), `make`
 * the kind of a thing made inside the page shown and linked from there.
 */
export interface SlashItem {
  label: string;
  section: string;
  /** An icon meaning. */
  icon: string;
  /** The shortcut typed for it, shown beside it. */
  hint: string;
  type?: string;
  insert?: string;
  make?: string;
}

const BASIC = "Basic blocks";

export const SLASH_ITEMS: readonly SlashItem[] = [
  { label: "Text", section: BASIC, icon: "text", hint: "", type: "text" },
  { label: "Heading 1", section: BASIC, icon: "heading-1", hint: "#", type: "heading-1" },
  { label: "Heading 2", section: BASIC, icon: "heading-2", hint: "##", type: "heading-2" },
  { label: "Heading 3", section: BASIC, icon: "heading-3", hint: "###", type: "heading-3" },
  { label: "Bulleted list", section: BASIC, icon: "list", hint: "-", type: "bulleted" },
  { label: "Numbered list", section: BASIC, icon: "list-ordered", hint: "1.", type: "numbered" },
  { label: "To-do list", section: BASIC, icon: "list-todo", hint: "[]", type: "to-do" },
  { label: "Page", section: BASIC, icon: "file", hint: "", make: "page" },
  { label: "Quote", section: BASIC, icon: "quote", hint: "\"", type: "quote" },
  { label: "Divider", section: BASIC, icon: "divider", hint: "---", type: "divider" },
  { label: "Link to page", section: BASIC, icon: "link", hint: "[[", insert: "[[|" },
  { label: "Code", section: BASIC, icon: "code", hint: "```", type: "code" },
  { label: "Database", section: "Databases", icon: "database", hint: "", make: "database" },
];

const textOr = (v: Json | undefined, what: string): string => {
  if (typeof v !== "string") throw new Bad(`${what} must be a string`);
  return v;
};

function slashItem(v: Json): SlashItem {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Bad("each item must be an object");
  const item: SlashItem = { label: textOr(v.label, "label"), section: textOr(v.section ?? BASIC, "section"), icon: textOr(v.icon ?? "text", "icon"), hint: textOr(v.hint ?? "", "hint") };
  return {
    ...item,
    ...(v.type === undefined ? {} : { type: textOr(v.type, "type") }),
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

/** A type a block can be turned into, for menus beside a block ("Turn into"). */
export interface Turning {
  label: string;
  icon: string;
  type: string;
}

/** The items that turn a block into another type. */
export function turnings(o: SlashCommandsOptions): Turning[] {
  return o.items.flatMap((i) => (i.type === undefined ? [] : [{ label: i.label, icon: i.icon, type: i.type }]));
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

/** The line holding `from` turned into `type`, without what was typed from `from` to `to`: by the editor's blocks, or as the type's markdown. */
function turn(view: EditorView, from: number, to: number, type: string) {
  if (view.state.facet(turnBlock).some((t) => t(view, from, to, type))) return;
  const line = view.state.doc.lineAt(from);
  const rest = line.text.slice(0, from - line.from) + line.text.slice(to - line.from);
  const written = toMarkdown({ type, text: rest, checked: false });
  const cursor = written.length - (type === "code" ? 4 : 0);
  view.dispatch({ changes: { from: line.from, to: line.to, insert: written }, selection: { anchor: line.from + cursor }, userEvent: "input.type" });
}

/** The item's effect on the line where "/" and what followed it, from `from` to `to`, were typed. */
function applying(item: SlashItem, n: SlashSuggestNeeds) {
  return (view: EditorView, from: number, to: number) => {
    if (item.type !== undefined) {
      turn(view, from, to, item.type);
      return;
    }
    const line = view.state.doc.lineAt(from);
    const rest = line.text.slice(0, from - line.from) + line.text.slice(to - line.from);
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
