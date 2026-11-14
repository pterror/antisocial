/**
 * The items of what's shown as one document: each item's text is a segment of one editor (interact's
 * `segments`), so writing moves across items as it does in a document, Enter starts a new item, and
 * deleting the line break between two joins them. Each item stays an item in the core, so links,
 * backlinks, search and tables keep working on it.
 *
 * Each block's type and whether it is done are props of its item, kept beside its segment by
 * interact's `segmentData` and drawn over its lines (a heading's size, a checkbox, a number); its
 * text holds only its words. Markdown is an input shortcut: typing a type's shortcut at a block's
 * start turns the block into that type and isn't kept. Blocks stored with their type as markdown in
 * their text are read as typed blocks (`blockOf`), and stored typed when they're next saved.
 *
 * What's written is saved per item, as one splice of its text from what the node holds and a `set`
 * of each prop that changed; a new segment is a new item, a joined one is emptied and hidden from the
 * container (the core removes nothing). The order is the container's `order`, kept as a Loro movable
 * list so reorders made at once on two devices merge. A change made elsewhere, to a text, a type or
 * the order, is laid into the document over what isn't saved yet.
 */
import { createEffect, createSignal, on, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import { ChangeSet, EditorState, Prec, StateEffect, StateField, type ChangeSpec, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, WidgetType } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { startCompletion } from "@codemirror/autocomplete";
import { invertedEffects } from "@codemirror/commands";
import { fromElsewhere, segmentData, segments, suggestions, viewUpdates } from "@pterror/interact-editor";
import { make } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { blockOf, blockProps, TEXT, typed } from "../../../src/blocks.ts";
import { splice, textOf, titleOf, type Thing } from "../../things.ts";
import { extensions, toolsWith, type EditorCommands, type Suggest } from "../../text/editor.tsx";
import { turnBlock } from "../../text/block-types.ts";
import { Failed, saveField, useFailure } from "../../failure.tsx";
import { BlockHandle, type Turning } from "../block-handle.tsx";
import { opt, options, Bad, type Obj } from "../options.ts";

/**
 * A type a block can have, as parts: what typed at a block's start turns it into this type, the
 * type a block Enter splits off this one takes (this one when absent), whether Enter in an empty
 * one turns it into text instead (a list item's), whether it's numbered within its run, whether it
 * draws a checkbox, whether Enter is a line inside it (code), and what an empty one shows.
 */
export interface BlockType {
  type: string;
  shortcuts: readonly string[];
  next?: string;
  ends: boolean;
  numbered: boolean;
  check: boolean;
  lines: boolean;
  placeholder: string;
}

/** Notion's block types and markdown shortcuts (`>` is Notion's toggle, which isn't here). */
export const BLOCK_TYPES: readonly BlockType[] = [
  { type: TEXT, shortcuts: [], ends: false, numbered: false, check: false, lines: false, placeholder: "" },
  { type: "heading-1", shortcuts: ["# "], next: TEXT, ends: false, numbered: false, check: false, lines: false, placeholder: "Heading 1" },
  { type: "heading-2", shortcuts: ["## "], next: TEXT, ends: false, numbered: false, check: false, lines: false, placeholder: "Heading 2" },
  { type: "heading-3", shortcuts: ["### "], next: TEXT, ends: false, numbered: false, check: false, lines: false, placeholder: "Heading 3" },
  { type: "bulleted", shortcuts: ["- ", "* ", "+ "], ends: true, numbered: false, check: false, lines: false, placeholder: "List" },
  { type: "numbered", shortcuts: ["1. ", "a. ", "i. "], ends: true, numbered: true, check: false, lines: false, placeholder: "List" },
  { type: "to-do", shortcuts: ["[] "], ends: true, numbered: false, check: true, lines: false, placeholder: "To-do" },
  { type: "quote", shortcuts: ["\" "], next: TEXT, ends: false, numbered: false, check: false, lines: false, placeholder: "Empty quote" },
  { type: "code", shortcuts: ["```"], next: TEXT, ends: false, numbered: false, check: false, lines: true, placeholder: "" },
  { type: "divider", shortcuts: ["---"], next: TEXT, ends: false, numbered: false, check: false, lines: false, placeholder: "" },
];

const strs = (v: Json | undefined, what: string): string[] => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) throw new Bad(`${what} must be a list of strings`);
  return v;
};

function blockType(v: Json): BlockType {
  if (typeof v !== "object" || v === null || Array.isArray(v) || typeof v.type !== "string") throw new Bad("each type must be an object with a type");
  const flag = (k: string) => {
    const x = v[k];
    if (x !== undefined && typeof x !== "boolean") throw new Bad(`${k} must be true or false`);
    return x === true;
  };
  if (v.next !== undefined && typeof v.next !== "string") throw new Bad("next must be a type");
  if (v.placeholder !== undefined && typeof v.placeholder !== "string") throw new Bad("placeholder must be a string");
  return { type: v.type, shortcuts: strs(v.shortcuts, "shortcuts"), ...(v.next === undefined ? {} : { next: v.next }), ends: flag("ends"), numbered: flag("numbered"), check: flag("check"), lines: flag("lines"), placeholder: v.placeholder ?? "" };
}

export interface DocumentOptions {
  /** The kind of item each segment is. */
  kind: string;
  /** Whether the container's title is edited at the top of the document. */
  title: boolean;
  /** Shown in the empty segment that holds the cursor. */
  placeholder: string;
  /** How long after the last keystroke what's written is saved, in ms; it's saved at once when the document loses focus. */
  wait: number;
  /** Whether the block under the pointer shows a handle to add a block, drag it and open its menu. */
  handles: boolean;
  /** The types a block can have; a type not listed is drawn as text with its name. */
  types: readonly BlockType[];
}

export const documentOptions = options({
  kind: opt.text("block"),
  title: opt.bool(true),
  placeholder: opt.text("Write, or press Enter for a new block"),
  wait: opt.int(600),
  handles: opt.bool(false),
  types: opt.json(BLOCK_TYPES as unknown as Json, (v) => {
    if (!Array.isArray(v)) throw new Bad("types must be a list");
    return v.map(blockType);
  }),
});

export const decodeDocument = (o: Obj): DocumentOptions => documentOptions.decode(o);

/** The commands a document brings while it is focused: Notion's Ctrl+Enter on a to-do. */
export const documentCommands = [
  { id: "block.check", label: "Check or uncheck a to-do", category: "Notes", keys: ["$mod+Enter"], typing: true },
] as const;

export interface DocumentNeeds {
  act: (action: Action) => Promise<Outcome>;
  editor: EditorCommands;
  shown: () => Thing | null;
  /** What to suggest while writing, asked in order. */
  suggest: readonly Suggest[];
  /** The types a block's menu can turn it into. */
  turnings: () => readonly Turning[];
  /** Pages a block can be moved to whose title holds `text`, best first. */
  pages: (text: string) => Promise<readonly { id: string; title: string }[]>;
  /** Follows a link: an address of this app's, or one outside it. */
  go: (url: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function document(o: DocumentOptions, n: DocumentNeeds) {
  return { draw: () => <Document o={o} n={n} /> };
}

const isDatabase = (t: Thing) => t.typed?.kind === "place" && t.typed.place === "database";

function Document(props: { o: DocumentOptions; n: DocumentNeeds }) {
  const page = () => {
    const p = props.n.shown();
    return p === null || isDatabase(p) ? null : p;
  };
  return (
    <Show when={page()?.id} keyed>
      {(id) => <Page o={props.o} n={props.n} id={id} page={page} />}
    </Show>
  );
}

/** What a block shows beside its words: its type, and whether it's done. */
export interface Shown {
  type: string;
  checked: boolean;
}

const sameShown = (a: Shown, b: Shown) => a.type === b.type && a.checked === b.checked;
const PLAIN: Shown = { type: TEXT, checked: false };

/** What the node stores of a block: its text as stored, its `type` (null for a block stored with its type in its text) and its `checked`. */
interface Stored {
  raw: string;
  type: string | null;
  checked: boolean;
}

/** A block as the document reads what's stored: its words and what it shows. */
function decoded(s: Stored): { text: string; shown: Shown } {
  const b = blockOf({ text: s.raw, ...(s.type === null ? {} : { type: s.type }), checked: s.checked });
  return { text: b.text, shown: { type: b.type, checked: b.checked } };
}

const heardKey = (s: Stored) => JSON.stringify([s.raw, s.type, s.checked]);

/**
 * What is known of one item: what the node stores, as last heard or last saved; whether a save of
 * it is out; what was heard when the last save went out, which a read answered before that save
 * landed may still show; and whether the container has listed it since it was known here.
 */
interface Held {
  stored: Stored;
  saving: boolean;
  stale: string | null;
  listed: boolean;
}

/** What the node holds of a page: its items in the order it lists them, with what each stores, and its movable list, if its order is one. */
interface Heard {
  items: readonly { id: string; stored: Stored }[];
  list: readonly string[] | null;
}

const storedOf = (b: Thing): Stored => {
  const props = b.props ?? {};
  return { raw: textOf(b), type: typed(props) ? blockOf(props).type : null, checked: props.checked === true };
};

type LoroChange = { movableList: string; move: number; to: number } | { movableList: string; insert: number; value: Json } | { movableList: string; push: Json };

/** The indexes in `places` of a longest run of them that rises. */
function rising(places: readonly number[]): Set<number> {
  /** For each length of run, the index of the place ending the run of that length that ends lowest. */
  const tails: number[] = [];
  const prior: number[] = [];
  places.forEach((p, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((places[tails[mid] ?? 0] ?? 0) < p) lo = mid + 1;
      else hi = mid;
    }
    prior[i] = lo > 0 ? (tails[lo - 1] ?? -1) : -1;
    tails[lo] = i;
  });
  const kept = new Set<number>();
  for (let i = tails[tails.length - 1] ?? -1; i >= 0; i = prior[i] ?? -1) kept.add(i);
  return kept;
}

/**
 * The movable-list changes that put `want` in its order within `ids`, the ids of a container's
 * `order`, and the list they leave. Ids `want` doesn't name keep their places among the rest; the
 * most of `want` already in order stay where they are, so one block dragged is one move.
 */
export function orderChanges(ids: readonly string[], want: readonly string[], list = "ids"): { changes: LoroChange[]; result: string[] } {
  const now = [...ids];
  const present = want.filter((id) => now.includes(id));
  const keep = new Set([...rising(present.map((id) => now.indexOf(id)))].map((i) => present[i]));
  const changes: LoroChange[] = [];
  let prior: string | undefined;
  for (const id of want) {
    if (!keep.has(id)) {
      const from = now.indexOf(id);
      if (from >= 0) now.splice(from, 1);
      const next = want.slice(want.indexOf(id) + 1).find((x) => now.includes(x));
      const to = prior !== undefined ? now.indexOf(prior) + 1 : next !== undefined ? now.indexOf(next) : now.length;
      now.splice(to, 0, id);
      changes.push(from >= 0 ? { movableList: list, move: from, to } : { movableList: list, insert: to, value: id });
    }
    prior = id;
  }
  return { changes, result: now };
}

/** A to-do's checkbox, toggling its block's `checked` when pressed. */
class CheckWidget extends WidgetType {
  constructor(readonly key: string, readonly checked: boolean, readonly toggle: (view: EditorView, key: string) => void) {
    super();
  }
  override eq(other: CheckWidget) {
    return other.key === this.key && other.checked === this.checked;
  }
  override toDOM(view: EditorView) {
    const box = view.dom.ownerDocument.createElement("input");
    box.type = "checkbox";
    box.className = "block-check";
    box.checked = this.checked;
    box.tabIndex = -1;
    box.setAttribute("aria-label", "Done");
    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      this.toggle(view, this.key);
    });
    box.addEventListener("click", (e) => { e.preventDefault(); });
    return box;
  }
  override ignoreEvent() {
    return true;
  }
}

/** What a list item is marked with: its number in its run, or a bullet. */
class MarkerWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  override eq(other: MarkerWidget) {
    return other.text === this.text;
  }
  override toDOM(view: EditorView) {
    const mark = view.dom.ownerDocument.createElement("span");
    mark.className = "block-marker";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = this.text;
    return mark;
  }
}

/** The empty segment holding the cursor shows what to do there. */
const placeholderLine = (text: string) =>
  EditorView.decorations.compute(["doc", "selection"], (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    return state.doc.length === 0 || line.length > 0 ? Decoration.none : Decoration.set([Decoration.line({ attributes: { "data-placeholder": text } }).range(line.from)]);
  });

/** Where the link at `pos` points, if a link holds it. */
function linkAt(state: EditorState, pos: number): string | null {
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(pos, 1); node !== null; node = node.parent) {
    if (node.name !== "Link" && node.name !== "Autolink") continue;
    const url = node.getChild("URL");
    return url === null ? null : state.sliceDoc(url.from, url.to);
  }
  return null;
}

function Page(props: { o: DocumentOptions; n: DocumentNeeds; id: string; page: () => Thing | null }) {
  const { o, n, id } = props;
  const changing = useFailure();
  const typeOf = (type: string) => o.types.find((t) => t.type === type);
  const items = (t: Thing | null) => (t?.contains ?? []).filter((c) => c.held && c.kind === o.kind);
  /** The page while it is the one shown. */
  const here = () => {
    const p = props.page();
    return p?.id === id ? p : null;
  };
  /**
   * What the node holds of the page, as last heard while it was shown, which a save made on leaving
   * goes by. Copied out: the store reconciles what was shown into the next page shown.
   */
  let seen: Heard = { items: [], list: null };
  const heard = (): Heard => {
    const p = untrack(here);
    if (p !== null) seen = { items: items(p).map((b) => ({ id: b.id, stored: storedOf(b) })), list: p.typed?.kind === "page" && p.typed.orderList !== null ? [...p.typed.orderList] : null };
    return seen;
  };
  const first = heard().items;
  const s = segments({ initial: first.map((b) => ({ key: b.id, text: decoded(b.stored).text })) });
  const d = segmentData<Shown>({ of: s.of, initial: first.map((b) => ({ key: b.id, value: decoded(b.stored).shown })), split: (v) => ({ type: typeOf(v.type)?.next ?? v.type, checked: false }) });
  const shownIn = (state: EditorState, key: string) => d.get(state, key) ?? PLAIN;
  /** Each segment's item, by the segment's key; a segment a split made has none until its item is made. */
  const itemOf = new Map<string, string>(first.map((b) => [b.id, b.id]));
  const held = new Map<string, Held>(first.map((b) => [b.id, { stored: b.stored, saving: false, stale: null, listed: true }]));
  /** Items this document hid from the container by joining them into another; a segment brought back by undo shows its item again. */
  const hidden = new Set<string>();
  /** The items the document has shown, in order, so a segment gone from it is known to have been joined. */
  let order = first.map((b) => b.id);
  /**
   * The container's order as this document last wrote it: the movable list it left, and the lists a
   * read answered before the write landed may still show (the one heard when it went out, and none
   * while a plain order is replaced), which the document doesn't lay in.
   */
  let written: { list: string[]; stale: ReadonlySet<string> } | null = null;
  let making = 0;
  let copies = 0;
  const [view, setView] = createSignal<EditorView | null>(null);
  let host!: HTMLDivElement;
  let frame!: HTMLDivElement;
  const [focusing, setFocusing] = createSignal(0);

  const keyOf = (item: string): string | undefined => {
    for (const [k, v] of itemOf) if (v === item) return k;
    return undefined;
  };
  const textIn = (v: EditorView, key: string): string | undefined => {
    const seg = s.of(v.state).find((x) => x.key === key);
    return seg === undefined ? undefined : v.state.sliceDoc(seg.from, seg.to);
  };
  const heardStored = (item: string) => heard().items.find((x) => x.id === item)?.stored ?? null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;
  let running: Promise<boolean> | null = null;
  let again: Promise<boolean> | null = null;

  /** Moves the segments the container lists into its order, unless a write of this document's is due, out, or not yet heard back. */
  const follow = (v: EditorView, page: Heard) => {
    if (waiting || running !== null || again !== null) return;
    if (written !== null) {
      if (written.stale.has(JSON.stringify(page.list))) return;
      written = null;
    }
    const listedItems = page.items.map((b) => b.id).filter((item) => !hidden.has(item));
    const listed = new Set(listedItems.map(keyOf).filter((k): k is string => k !== undefined));
    const want = listedItems.map(keyOf).filter((k): k is string => k !== undefined);
    for (let i = 0; i < want.length; i++) {
      const at = s.of(v.state).map((x) => x.key).filter((k) => listed.has(k));
      const w = want[i];
      const c = at[i];
      if (w !== undefined && c !== undefined && w !== c) s.move(v, w, c, false);
    }
  };

  /** Lays what the node holds into the document: items new to it, items gone from it, each item's text and what it shows over what isn't saved yet, and its order. */
  const receive = () => {
    const v = view();
    if (v === null) return;
    const page = heard();
    const now = page.items;
    let prior: string | undefined;
    for (const b of now) {
      const key = keyOf(b.id);
      const theirs = decoded(b.stored);
      if (key === undefined) {
        if (making === 0 && !hidden.has(b.id)) {
          d.put(v, b.id, theirs.shown);
          s.insert(v, prior, b.id, theirs.text);
          itemOf.set(b.id, b.id);
          held.set(b.id, { stored: b.stored, saving: false, stale: null, listed: true });
          order = [...order, b.id];
          prior = b.id;
        }
        continue;
      }
      prior = key;
      const h = held.get(b.id);
      if (h === undefined) continue;
      h.listed = true;
      if (h.saving) continue;
      if (h.stale !== null && heardKey(b.stored) === h.stale) continue;
      h.stale = null;
      const text = textIn(v, key);
      if (text === undefined) continue;
      const mine = decoded(h.stored);
      h.stored = b.stored;
      if (theirs.text !== mine.text) {
        const changes: { from: number; to: number; insert: string }[] = [];
        between(mine.text, theirs.text).map(between(mine.text, text), true).iterChanges((from, to, _fromB, _toB, inserted) => {
          changes.push({ from, to, insert: inserted.toString() });
        });
        if (changes.length > 0) s.replace(v, key, changes);
      }
      if (!sameShown(theirs.shown, mine.shown) && sameShown(shownIn(v.state, key), mine.shown)) d.put(v, key, theirs.shown);
    }
    if (making > 0) return;
    const there = new Set(now.map((b) => b.id));
    for (const seg of s.of(v.state)) {
      const item = itemOf.get(seg.key);
      const h = item === undefined ? undefined : held.get(item);
      if (item === undefined || h === undefined || there.has(item) || hidden.has(item) || h.saving || !h.listed) continue;
      if (v.state.sliceDoc(seg.from, seg.to) === decoded(h.stored).text) {
        s.remove(v, seg.key);
        itemOf.delete(seg.key);
        order = order.filter((x) => x !== item);
      }
    }
    follow(v, page);
  };

  /**
   * Saves what one item shows, if it differs from what the node stores: a `set` of its type and of
   * whether it's done, and one splice of its text from the stored text. A block stored with its type
   * in its text is stored typed by the same save.
   */
  const save = (item: string, h: Held, text: string, shown: Shown): Promise<unknown> | null => {
    const was = decoded(h.stored);
    if (text === was.text && sameShown(shown, was.shown)) return null;
    h.saving = true;
    const out = heardStored(item);
    h.stale = out === null ? null : heardKey(out);
    const acts: Promise<void>[] = [];
    const attempt = (a: Action, done: () => void) => acts.push(changing.attempt(n.act(a)).then((r) => { if (r.ok) done(); }));
    if (h.stored.type !== shown.type) attempt({ do: "set", scope: item, prop: "type", value: shown.type }, () => { h.stored.type = shown.type; });
    if (h.stored.checked !== shown.checked) attempt({ do: "set", scope: item, prop: "checked", value: shown.checked }, () => { h.stored.checked = shown.checked; });
    const change = splice(h.stored.raw, text);
    if (change !== null) attempt({ do: "edit", scope: item, prop: "text", ...change }, () => { h.stored.raw = text; });
    h.stored = { ...h.stored };
    return Promise.all(acts).then(() => {
      h.saving = false;
      if (decoded(h.stored).text !== text || !sameShown(decoded(h.stored).shown, shown)) h.stale = null;
    });
  };

  /** Writes the container's order as `next`, the items in the order the document shows them; answers whether the container took it. */
  const saveOrder = async (next: readonly string[]): Promise<boolean> => {
    const page = heard();
    const heardItems = page.items.map((b) => b.id).filter((item) => !hidden.has(item));
    const known = new Set(heardItems);
    const mine = new Set(next);
    const shared = heardItems.filter((item) => mine.has(item));
    if (next.every((item, i) => known.has(item) && shared[i] === item)) return true;
    const listKey = JSON.stringify(page.list);
    const list = written?.stale.has(listKey) === true ? written.list : page.list;
    let out: Outcome;
    if (list === null) {
      // The order is a plain list or none, which a change can't edit: it's replaced by a movable list.
      const whole = orderChanges(heardItems, next).result;
      written = { list: whole, stale: new Set([listKey, "null"]) };
      const cleared = await changing.attempt(n.act({ do: "set", scope: id, prop: "order", value: null }));
      out = cleared.ok ? await changing.attempt(n.act({ do: "change", scope: id, prop: "order", changes: whole.map((item) => ({ movableList: "ids", push: item })) })) : cleared;
    } else {
      const c = orderChanges(list, next);
      if (c.changes.length === 0) return true;
      written = { list: c.result, stale: new Set([listKey]) };
      out = await changing.attempt(n.act({ do: "change", scope: id, prop: "order", changes: c.changes }));
    }
    if (!out.ok) written = null;
    return out.ok;
  };

  /** Saves what `v` shows: new items first, then each changed item, joined items emptied and hidden, then the order. Answers whether the order was taken. */
  const write = async (v: EditorView): Promise<boolean> => {
    const segs = s.of(v.state).map((x) => ({ key: x.key, text: v.state.sliceDoc(x.from, x.to), shown: shownIn(v.state, x.key) }));
    for (const seg of segs) {
      if (itemOf.has(seg.key) || (segs.length === 1 && seg.text === "" && sameShown(seg.shown, PLAIN))) continue;
      making++;
      const made = await changing.attempt(n.act(make(o.kind, { in: id, props: blockProps({ ...seg.shown, text: seg.text }), readers: [`read@${id}`] })));
      making--;
      if (!made.ok || made.made === undefined) return false;
      itemOf.set(seg.key, made.made);
      held.set(made.made, { stored: { raw: seg.text, type: seg.shown.type, checked: seg.shown.checked }, saving: false, stale: null, listed: false });
    }
    const work: Promise<unknown>[] = [];
    for (const seg of segs) {
      const item = itemOf.get(seg.key);
      const h = item === undefined ? undefined : held.get(item);
      if (item === undefined || h === undefined) continue;
      if (hidden.has(item)) {
        hidden.delete(item);
        h.listed = false;
        work.push(changing.attempt(n.act({ do: "unrelate", scope: id, rel: "hides", to: item })));
      }
      const saving = save(item, h, seg.text, seg.shown);
      if (saving !== null) work.push(saving);
    }
    const kept = new Set(segs.map((x) => itemOf.get(x.key)));
    for (const item of order) {
      if (kept.has(item) || hidden.has(item)) continue;
      hidden.add(item);
      const h = held.get(item);
      const emptying = h === undefined ? null : save(item, h, "", decoded(h.stored).shown);
      if (emptying !== null) work.push(emptying);
      work.push(changing.attempt(n.act({ do: "relate", scope: id, rel: "hides", to: item })));
    }
    await Promise.all(work);
    order = segs.map((x) => itemOf.get(x.key)).filter((x): x is string => x !== undefined);
    return saveOrder(order);
  };

  /** Saves what `v` shows once any write under way is done; answers whether the order was taken. */
  const flush = (v: EditorView): Promise<boolean> => {
    clearTimeout(timer);
    waiting = false;
    if (running === null) {
      running = write(v).finally(() => {
        running = null;
        receive();
      });
      return running;
    }
    again ??= running.then(() => {
      again = null;
      return flush(v);
    });
    return again;
  };

  /** The segment being dragged, whose lines are marked so it can be drawn as lifted out. */
  const setDragged = StateEffect.define<string | undefined>();
  const dragged = StateField.define<string | undefined>({
    create: () => undefined,
    update: (key, tr) => tr.effects.reduce((k, e) => (e.is(setDragged) ? e.value : k), key),
  });

  const segmentAt = (state: EditorState, pos: number) => s.of(state).find((x) => x.from <= pos && pos <= x.to);
  const turnInto = (key: string, type: string) => d.change(key, { type, checked: false });

  const toggle = (v: EditorView, key: string) => {
    const now = shownIn(v.state, key);
    v.dispatch({ effects: d.change(key, { ...now, checked: !now.checked }), userEvent: "input.check" });
  };

  /** Each block's lines marked with its type, and a to-do's checkbox, a list item's marker and an empty typed block's placeholder drawn. */
  const drawn = StateField.define({
    create: (state) => blockDecorations(state),
    update: (deco, tr) => (tr.docChanged || tr.effects.length > 0 || tr.startState.field(dragged) !== tr.state.field(dragged) ? blockDecorations(tr.state) : deco),
    provide: (f) => EditorView.decorations.from(f),
  });
  function blockDecorations(state: EditorState) {
    const marks: Range<Decoration>[] = [];
    let number = 0;
    const lifted = state.field(dragged, false);
    for (const seg of s.of(state)) {
      const shown = shownIn(state, seg.key);
      const t = typeOf(shown.type);
      number = t?.numbered === true ? number + 1 : 0;
      for (let pos = seg.from; pos <= seg.to; ) {
        const line = state.doc.lineAt(pos);
        const firstLine = line.from === seg.from;
        const empty = seg.from === seg.to && t !== undefined && t.placeholder !== "";
        marks.push(Decoration.line({ ...(seg.key === lifted ? { class: "block-dragged" } : {}), attributes: { "data-block": shown.type, ...(firstLine ? { "data-block-first": "" } : {}), ...(t?.check === true && shown.checked ? { "data-checked": "" } : {}), ...(empty ? { "data-block-placeholder": t.placeholder } : {}) } }).range(line.from));
        pos = line.to + 1;
      }
      if (t?.check === true) marks.push(Decoration.widget({ widget: new CheckWidget(seg.key, shown.checked, toggle), side: -1 }).range(seg.from));
      else if (t?.numbered === true) marks.push(Decoration.widget({ widget: new MarkerWidget(`${String(number)}.`), side: -1 }).range(seg.from));
      else if (shown.type === "bulleted") marks.push(Decoration.widget({ widget: new MarkerWidget("•"), side: -1 }).range(seg.from));
    }
    return Decoration.set(marks, true);
  }

  /** Typing a type's shortcut at a block's start turns the block into that type, without the shortcut; a divider goes on to a new block. */
  const shortcuts = EditorView.inputHandler.of((v, from, to, text) => {
    const seg = segmentAt(v.state, from);
    if (seg === undefined || from !== to || typeOf(shownIn(v.state, seg.key).type)?.lines === true) return false;
    const typedNow = v.state.sliceDoc(seg.from, from) + text;
    const target = o.types.find((t) => t.shortcuts.includes(typedNow));
    if (target === undefined) return false;
    v.dispatch({ changes: { from: seg.from, to: from, insert: "" }, effects: turnInto(seg.key, target.type), selection: { anchor: seg.from }, userEvent: "input.type" });
    if (target.type === "divider") s.split(v);
    return true;
  });

  const blockKeys = Prec.high(
    keymap.of([
      {
        key: "Enter",
        run: (v) => {
          const range = v.state.selection.main;
          const seg = segmentAt(v.state, range.head);
          if (seg === undefined) return false;
          const t = typeOf(shownIn(v.state, seg.key).type);
          if (t?.lines === true) {
            v.dispatch(v.state.replaceSelection("\n"), { userEvent: "input", scrollIntoView: true });
            return true;
          }
          if (t?.ends === true && range.empty && seg.from === seg.to) {
            v.dispatch({ effects: turnInto(seg.key, TEXT), userEvent: "input" });
            return true;
          }
          return false;
        },
      },
      {
        key: "Backspace",
        run: (v) => {
          const range = v.state.selection.main;
          const seg = segmentAt(v.state, range.head);
          if (seg === undefined || !range.empty || range.head !== seg.from || shownIn(v.state, seg.key).type === TEXT) return false;
          v.dispatch({ effects: turnInto(seg.key, TEXT), userEvent: "delete" });
          return true;
        },
      },
    ]),
  );

  /** "Turn into" from what offers types (the "/" menu): the block at `from`, without what was typed from `from` to `to`. */
  const turning = turnBlock.of((v, from, to, type) => {
    const seg = segmentAt(v.state, from);
    if (seg === undefined) return false;
    v.dispatch({ changes: { from, to, insert: "" }, effects: turnInto(seg.key, type), userEvent: "input.type" });
    if (type === "divider") s.split(v);
    return true;
  });

  /** The segments' keys, heard as they change, and the key a drag holds, let go of when its segment goes. */
  const keysHeard = new Set<() => void>();
  let holding: string | undefined;
  const holdHeard = new Set<() => void>();
  const hold = (key: string | undefined) => {
    if (key === holding) return;
    holding = key;
    for (const l of holdHeard) l();
  };

  onMount(() => {
    const formatting = toolsWith(n.editor.icon).filter((tool) => tool.id !== "format.quote" && tool.id !== "format.list");
    let unprovide: (() => void)[] = [];
    const stopProviding = () => {
      for (const u of unprovide) u();
      unprovide = [];
    };
    const v: EditorView = new EditorView({
      parent: host,
      doc: s.doc,
      extensions: [
        blockKeys,
        s.extension,
        d.extension,
        invertedEffects.of(d.inverse),
        dragged,
        drawn,
        shortcuts,
        turning,
        extensions("Page", o.placeholder, "markdown"),
        placeholderLine(o.placeholder),
        ...(n.suggest.length === 0 ? [] : [suggestions(n.suggest)]),
        EditorView.updateListener.of((u) => {
          if (!u.transactions.some((t) => (t.docChanged && !fromElsewhere(t)) || d.changed(t).length > 0)) return;
          clearTimeout(timer);
          waiting = true;
          timer = setTimeout(() => void flush(v), o.wait);
        }),
        EditorView.domEventHandlers({
          focusin: () => {
            stopProviding();
            const checking = () => segmentAt(v.state, v.state.selection.main.head);
            unprovide = [
              ...formatting.map((tool) => n.editor.provide(tool.id, { run: () => tool.run(v) })),
              n.editor.provide("block.check", {
                when: () => {
                  const seg = checking();
                  return seg !== undefined && typeOf(shownIn(v.state, seg.key).type)?.check === true;
                },
                run: () => {
                  const seg = checking();
                  if (seg !== undefined) toggle(v, seg.key);
                },
              }),
            ];
          },
          focusout: (e) => {
            if (e.relatedTarget instanceof Node && v.dom.contains(e.relatedTarget)) return;
            stopProviding();
            void flush(v);
          },
          click: (e, view) => {
            if (e.button !== 0 || e.shiftKey || e.altKey || !view.state.selection.main.empty) return false;
            const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
            const url = pos === null ? null : linkAt(view.state, pos);
            if (url === null || url === "") return false;
            e.preventDefault();
            n.go(url);
            return true;
          },
        }),
      ],
    });
    let keys = s.of(v.state).map((x) => x.key).join(" ");
    const stopHearing = viewUpdates(v, (u) => {
      const now = s.of(u.state).map((x) => x.key);
      const joined = now.join(" ");
      if (joined === keys) return;
      keys = joined;
      if (holding !== undefined && !now.includes(holding)) hold(undefined);
      for (const l of keysHeard) l();
    });
    setView(v);
    onCleanup(() => {
      stopHearing();
      stopProviding();
      setView(null);
      void flush(v).finally(() => { v.destroy(); });
    });
  });

  createEffect(on(() => items(here()).map((b) => `${b.id} ${heardKey(storedOf(b))}`).join("\n"), receive, { defer: true }));
  createEffect(on(focusing, (k) => {
    const v = view();
    if (k === 0 || v === null) return;
    v.focus();
    v.dispatch({ selection: { anchor: 0 } });
  }, { defer: true }));

  const blockActions = (v: EditorView) => ({
    reorder: (key: string, target: string, after: boolean) => {
      s.move(v, key, target, after);
      return flush(v);
    },
    add: (key: string) => {
      const made = `+copy${String(++copies)}`;
      d.put(v, made, PLAIN);
      s.insert(v, key, made, "");
      const seg = s.of(v.state).find((x) => x.key === made);
      if (seg === undefined) return;
      v.focus();
      v.dispatch({ changes: { from: seg.from, insert: "/" }, selection: { anchor: seg.from + 1 }, userEvent: "input.type" });
      startCompletion(v);
    },
    duplicate: (key: string) => {
      const seg = s.of(v.state).find((x) => x.key === key);
      if (seg === undefined) return;
      const made = `+copy${String(++copies)}`;
      d.put(v, made, shownIn(v.state, key));
      s.insert(v, key, made, v.state.sliceDoc(seg.from, seg.to));
      void flush(v);
    },
    remove: (key: string) => {
      const all = s.of(v.state);
      const i = all.findIndex((x) => x.key === key);
      const seg = all[i];
      if (seg === undefined) return;
      const whole = all.length === 1 ? { from: seg.from, to: seg.to } : i === 0 ? { from: seg.from, to: seg.to + 1 } : { from: seg.from - 1, to: seg.to };
      v.dispatch({ changes: whole, userEvent: "delete" });
    },
    turn: (key: string, to: Turning) => {
      const seg = s.of(v.state).find((x) => x.key === key);
      if (seg === undefined) return;
      v.focus();
      v.dispatch({ effects: turnInto(key, to.type), selection: { anchor: seg.to }, userEvent: "input" });
      if (to.type === "divider") s.split(v);
    },
    move: async (key: string, page: string) => {
      const seg = s.of(v.state).find((x) => x.key === key);
      if (seg === undefined) return;
      const made = await changing.attempt(n.act(make(o.kind, { in: page, props: blockProps({ ...shownIn(v.state, key), text: v.state.sliceDoc(seg.from, seg.to) }), readers: [`read@${page}`] })));
      if (!made.ok) return;
      if (s.of(v.state).length === 1) {
        s.replace(v, key, [{ from: 0, to: seg.to - seg.from, insert: "" }]);
        d.put(v, key, PLAIN);
      } else s.remove(v, key);
      void flush(v);
    },
  });

  const day = () => {
    const t = props.page()?.typed;
    return t?.kind === "page" ? t.day : null;
  };
  return (
    <article class="page document">
      <Show when={o.title ? props.page() : null}>
        {(t) => (
          <h1 class="page-heading">
          <input
            class="page-title"
            aria-label="Title"
            placeholder="Untitled"
            value={titleOf(t())}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "ArrowDown") return;
              e.preventDefault();
              setFocusing((k) => k + 1);
            }}
            onChange={(e) => {
              const value = e.currentTarget.value;
              void saveField(changing.attempt, () => n.act({ do: "set", scope: id, prop: t().typed?.kind === "page" ? "title" : "name", value }), e.currentTarget, () => titleOf(t()));
            }}
          />
          </h1>
        )}
      </Show>
      <Show when={day() !== null}>
        <p class="page-day">Daily note</p>
      </Show>
      <div class="document-frame" ref={frame}>
        <div class="editor document-body" data-editor="document" data-language="markdown" ref={host} />
        <Show when={o.handles ? view() : null}>
          {(v) => (
            <BlockHandle
              view={v()}
              of={s.of}
              drawn={{ watch: (l) => { keysHeard.add(l); return () => { keysHeard.delete(l); }; } }}
              held={{ get: () => holding, set: hold, watch: (l) => { holdHeard.add(l); return () => { holdHeard.delete(l); }; } }}
              {...blockActions(v())}
              typeOf={(key) => shownIn(v().state, key).type}
              turnings={n.turnings()}
              pages={async (text) => (await n.pages(text)).filter((p) => p.id !== id)}
              dragging={(key) => { v().dispatch({ effects: setDragged.of(key) }); }}
              frame={frame}
              icon={n.icon}
            />
          )}
        </Show>
      </div>
      <div
        class="document-end"
        aria-hidden="true"
        onMouseDown={(e) => {
          const v = view();
          if (v === null) return;
          e.preventDefault();
          v.focus();
          v.dispatch({ selection: { anchor: v.state.doc.length } });
        }}
      />
      <Failed reason={changing.failed()} />
    </article>
  );
}

/** The change from one text to another, as one replacement of what differs. */
function between(was: string, now: string): ChangeSet {
  const c = splice(was, now);
  const spec: ChangeSpec = c === null ? [] : { from: c.index, to: c.index + c.deleteCount, insert: c.insert };
  return ChangeSet.of(spec, was.length);
}
