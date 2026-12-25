/**
 * A page as one document of typed blocks, which several people can write in at once (`blocks/`):
 * writing moves across blocks as it does in a document, Enter starts a new one, and deleting the
 * line break between two joins them.
 *
 * A block's type and whether it's done are drawn over its lines (a heading's size, a checkbox, a
 * number); its text holds only its words. Markdown is an input shortcut: typing a type's shortcut at
 * a block's start turns the block into that type and isn't kept.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, untrack, type JSX } from "solid-js";
import { startCompletion } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { Compartment, EditorState, Prec, StateEffect, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { grammarLanguage, suggestions } from "@pterror/interact-editor";
import type * as Y from "yjs";
import type { Json } from "../../client/index.ts";
import { Closed, Skeleton } from "../../public/common.tsx";
import { Failed, saveField, useFailure, type Answered } from "../../public/failure.tsx";
import { BlockHandle, type Turning } from "../../public/space/block-handle.tsx";
import { Bad, opt, options } from "../../public/space/options.ts";
import { turnBlock } from "../../public/text/block-types.ts";
import { extensions, toolsWith, type EditorCommands, type Suggest } from "../../public/text/editor.tsx";
import { grammar } from "../../public/text/markdown.ts";
import { PLAIN, TEXT, type Block, type Shown } from "../blocks/blocks.ts";
import { blocksEditor, hearCursor, indexAt, insertAfter, moveBlock, removeBlock, sameBlocks, segmentAt, segmentOf, segmentsOf, split, turn } from "../blocks/editor.ts";

/**
 * A type a block can have, as parts: what typed at a block's start turns it into this type, the
 * type a block Enter splits off this one takes (this one when absent), whether Enter in an empty
 * one turns it into text instead (a list item's), whether it's numbered within its run, whether it
 * draws a checkbox, whether Enter is a line inside it (code), what it's marked with, and what an
 * empty one shows.
 */
export interface BlockType {
  type: string;
  shortcuts: readonly string[];
  next?: string;
  ends: boolean;
  numbered: boolean;
  check: boolean;
  lines: boolean;
  marker: string;
  placeholder: string;
}

const kind = (type: string, shortcuts: readonly string[], more: Partial<BlockType> = {}): BlockType => ({ type, shortcuts, ends: false, numbered: false, check: false, lines: false, marker: "", placeholder: "", ...more });

/**
 * What's written on a page is read a line at a time, tables apart: read as one text, a mark in a block
 * would pair with one in the next, and thousands of blocks be one paragraph that's read again at each key.
 */
const pageGrammar = grammar.configure({ parseBlock: [{ name: "EachLine", endLeaf: (_, __, leaf) => !leaf.content.includes("|") }], remove: ["IndentedCode"] });

/** Notion's block types and markdown shortcuts (`>` is Notion's toggle, which isn't here). */
const BLOCK_TYPES: readonly BlockType[] = [
  kind(TEXT, []),
  kind("heading-1", ["# "], { next: TEXT, placeholder: "Heading 1" }),
  kind("heading-2", ["## "], { next: TEXT, placeholder: "Heading 2" }),
  kind("heading-3", ["### "], { next: TEXT, placeholder: "Heading 3" }),
  kind("bulleted", ["- ", "* ", "+ "], { ends: true, marker: "•", placeholder: "List" }),
  kind("numbered", ["1. ", "a. ", "i. "], { ends: true, numbered: true, placeholder: "List" }),
  kind("to-do", ["[] "], { ends: true, check: true, placeholder: "To-do" }),
  kind("quote", ["\" "], { next: TEXT, placeholder: "Empty quote" }),
  kind("code", ["```"], { next: TEXT, lines: true }),
  kind("divider", ["---"], { next: TEXT }),
];

const text = (v: Json | undefined, what: string): string => {
  if (v !== undefined && typeof v !== "string") throw new Bad(`${what} must be a string`);
  return v ?? "";
};
const flag = (v: Json | undefined, what: string): boolean => {
  if (v !== undefined && typeof v !== "boolean") throw new Bad(`${what} must be true or false`);
  return v === true;
};

function blockType(v: Json): BlockType {
  if (typeof v !== "object" || v === null || Array.isArray(v) || typeof v.type !== "string") throw new Bad("each type must be an object with a type");
  const shortcuts = v.shortcuts ?? [];
  if (!Array.isArray(shortcuts) || !shortcuts.every((x): x is string => typeof x === "string")) throw new Bad("shortcuts must be a list of strings");
  return { type: v.type, shortcuts, ...(v.next === undefined ? {} : { next: text(v.next, "next") }), ends: flag(v.ends, "ends"), numbered: flag(v.numbered, "numbered"), check: flag(v.check, "check"), lines: flag(v.lines, "lines"), marker: text(v.marker, "marker"), placeholder: text(v.placeholder, "placeholder") };
}

export const documentOptions = options({
  /** Whether the page's title is edited at the top of the document. */
  title: opt.bool(true),
  /** Shown in the empty block that holds the cursor. */
  placeholder: opt.text("Write, or press Enter for a new block"),
  /** Whether the block under the pointer shows a handle to add a block, drag it and open its menu. */
  handles: opt.bool(false),
  /** The types a block can have; a type not listed is drawn as text with its name. */
  types: opt.json(BLOCK_TYPES as unknown as Json, (v) => {
    if (!Array.isArray(v)) throw new Bad("types must be a list");
    return v.map(blockType);
  }),
});

export type DocumentOptions = ReturnType<typeof documentOptions.decode>;

/** The commands a document brings while it is focused: Notion's Ctrl+Enter on a to-do. */
export const documentCommands = [
  { id: "block.check", label: "Check or uncheck a to-do", category: "Notes", keys: ["$mod+Enter"], typing: true },
] as const;

export interface DocumentPage {
  id: string;
  name: string;
  /** Whether it's a day's page in a journal. */
  daily: boolean;
  /** Whether the viewer may change its title and write on it, as far as is known: also while it isn't. */
  writable: boolean;
}

/** What's written on a page, open. */
export interface Writing {
  readonly doc: Y.Doc;
  /** Settled once the words are there. */
  readonly ready: Promise<void>;
  /** Why the words can't be read, or the last of what was written couldn't be taken. */
  readonly refusal: { why: string } | null;
  onRefusal: (fn: () => void) => () => void;
  /** Settled once what was written here won't be on the page, which is then to be opened again to show it as it is. */
  readonly over: Promise<void>;
  /** Tells right before what others wrote is put in. */
  onComing: (fn: () => void) => () => void;
  close: () => void;
}

export interface DocumentNeeds {
  /** The page shown, where one is. */
  page: () => DocumentPage | null;
  open: (page: string) => Writing;
  rename: (page: string, name: string) => Promise<Answered>;
  editor: EditorCommands;
  /** What to suggest while writing, asked in order. */
  suggest: readonly Suggest[];
  /** The types a block's menu can turn it into. */
  turnings: () => readonly Turning[];
  /** Pages a block can be moved to whose title holds `text`, best first. */
  pages: (text: string) => readonly { id: string; title: string }[];
  /** Puts a block at the end of another page. */
  append: (page: string, block: Block) => Promise<Answered>;
  /** Follows a link: an address of this app's, or one outside it. */
  go: (url: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function document(o: DocumentOptions, n: DocumentNeeds) {
  return { draw: () => <Document o={o} n={n} /> };
}

/** The page drawn stays until the next one's words are there, so that going to a page doesn't show an empty one. */
function Document(props: { o: DocumentOptions; n: DocumentNeeds }) {
  const { n } = props;
  const [drawn, setDrawn] = createSignal<{ id: string; writing: Writing } | null>(null);
  const [closed, setClosed] = createSignal(false);
  let coming: { id: string; writing: Writing; stop: () => void } | null = null;
  const drop = () => {
    coming?.stop();
    coming?.writing.close();
    coming = null;
  };
  const show = (next: { id: string; writing: Writing } | null, isClosed: boolean) => {
    const last = drawn();
    setClosed(isClosed);
    setDrawn(next);
    last?.writing.close();
  };
  const open = (id: string) => {
    drop();
    const writing = n.open(id);
    const refused = () => {
      if (writing.refusal === null || coming?.writing !== writing) return;
      drop();
      show(null, true);
    };
    coming = { id, writing, stop: writing.onRefusal(refused) };
    refused();
    void writing.ready.then(() => {
      if (coming?.writing !== writing) return;
      coming.stop();
      coming = null;
      show({ id, writing }, false);
      void writing.over.then(() => { if (drawn()?.writing === writing && coming === null) untrack(() => { open(id); }); });
    });
  };
  createEffect(on(() => n.page()?.id ?? null, (id) => {
    if (id !== null && id === drawn()?.id) drop();
    else if (id === null) {
      drop();
      show(null, false);
    } else if (id !== coming?.id) open(id);
  }));
  onCleanup(() => {
    drop();
    drawn()?.writing.close();
  });
  return (
    <Show when={drawn()} keyed fallback={<Show when={closed()} fallback={<Show when={n.page()}><Skeleton /></Show>}><Closed what="page" /></Show>}>
      {(d) => <Page o={props.o} n={n} id={d.id} writing={d.writing} />}
    </Show>
  );
}

/** A to-do's checkbox. */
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

/** The empty block holding the cursor shows what to do there. */
const placeholderLine = (words: string) =>
  EditorView.decorations.compute(["doc", "selection"], (state) => {
    const line = state.doc.lineAt(state.selection.main.head);
    return state.doc.length === 0 || line.length > 0 ? Decoration.none : Decoration.set([Decoration.line({ attributes: { "data-placeholder": words } }).range(line.from)]);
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

/** The block being dragged, whose lines are marked so it can be drawn as lifted out. */
const setLifted = StateEffect.define<string | undefined>();
const lifted = StateField.define<string | undefined>({
  create: () => undefined,
  update: (key, tr) => tr.effects.reduce((k, e) => (e.is(setLifted) ? e.value : k), key),
});

const toggle = (view: EditorView, key: string) => {
  const s = segmentOf(view.state, key);
  if (s !== undefined && !view.state.readOnly) turn(view, key, { type: s.type, checked: !s.checked }, { userEvent: "input.check" });
};

/** Each block's lines marked with its type, and a to-do's checkbox, a list item's marker and an empty typed block's placeholder. Only those on the screen, as a page can have thousands. */
function drawing(typeOf: (type: string) => BlockType | undefined) {
  const draw = (view: EditorView): DecorationSet => {
    const { state } = view;
    const all = segmentsOf(state);
    const held = state.field(lifted);
    const marks: Range<Decoration>[] = [];
    // There are none in an empty page.
    for (const { from, to } of view.visibleRanges.length === 0 ? [view.viewport] : view.visibleRanges) {
      const start = indexAt(state, from);
      let number = 0;
      for (let i = start - 1; i >= 0 && typeOf(all[i]?.type ?? "")?.numbered === true; i--) number++;
      for (let i = start; i < all.length; i++) {
        const s = all[i];
        if (s === undefined || s.from > to) break;
        const t = typeOf(s.type);
        number = t?.numbered === true ? number + 1 : 0;
        const empty = s.from === s.to;
        for (let pos = s.from; pos <= s.to; ) {
          const line = state.doc.lineAt(pos);
          const first = line.from === s.from;
          marks.push(Decoration.line({
            ...(s.key === held ? { class: "block-dragged" } : {}),
            attributes: { "data-block": s.type, ...(first ? { "data-segment": empty ? "empty" : "", "data-block-first": "" } : {}), ...(t?.check === true && s.checked ? { "data-checked": "" } : {}), ...(empty && t !== undefined && t.placeholder !== "" ? { "data-block-placeholder": t.placeholder } : {}) },
          }).range(line.from));
          pos = line.to + 1;
        }
        const widget = t?.check === true ? new CheckWidget(s.key, s.checked, toggle) : t?.numbered === true ? new MarkerWidget(`${String(number)}.`) : t !== undefined && t.marker !== "" ? new MarkerWidget(t.marker) : null;
        if (widget !== null) marks.push(Decoration.widget({ widget, side: -1 }).range(s.from));
      }
    }
    return Decoration.set(marks, true);
  };
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = draw(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || !sameBlocks(u.startState, u.state) || u.startState.field(lifted) !== u.state.field(lifted)) this.decorations = draw(u.view);
    }
  }, { decorations: (p) => p.decorations });
}

function Page(props: { o: DocumentOptions; n: DocumentNeeds; id: string; writing: Writing }) {
  const { o, n, id, writing } = props;
  const changing = useFailure();
  const [refused, setRefused] = createSignal<string | null>(null);
  onCleanup(writing.onRefusal(() => { setRefused(writing.refusal?.why ?? null); }));
  /** The page while it is the one shown, and as it last was after that. */
  let last: DocumentPage = { id, name: "", daily: false, writable: false };
  const page = (): DocumentPage => {
    const p = n.page();
    // While another page is on its way this one is still drawn, and what's typed then isn't meant for it.
    if (p?.id !== id) last = { ...last, writable: false };
    // What's written after something was refused would go the same way.
    else last = { id, name: p.name, daily: p.daily, writable: p.writable && refused() === null };
    return last;
  };
  // Only when it's another name, as it's put in the field over what's being typed there.
  const name = createMemo(() => page().name);
  const typeOf = (type: string) => o.types.find((t) => t.type === type);
  const [view, setView] = createSignal<EditorView | null>(null);
  let host!: HTMLDivElement;
  let frame!: HTMLDivElement;
  const [focusing, setFocusing] = createSignal(0);

  const next = (was: Shown): Shown => ({ type: typeOf(was.type)?.next ?? was.type, checked: false });
  const into = (type: string): Shown => ({ type, checked: false });
  /** A block become a divider is done, so writing goes on in one after it. */
  const goOn = (v: EditorView, type: string) => { if (type === "divider") split(v, next); };

  /** Typing a type's shortcut at a block's start turns the block into that type, without the shortcut. */
  const shortcuts = EditorView.inputHandler.of((v, from, to, typed) => {
    const s = segmentAt(v.state, from);
    if (from !== to || typeOf(s.type)?.lines === true) return false;
    // None is longer than a few letters, so what's before in a long block isn't read.
    if (from - s.from > 8) return false;
    const now = v.state.sliceDoc(s.from, from) + typed;
    const target = o.types.find((t) => t.shortcuts.includes(now));
    if (target === undefined) return false;
    turn(v, s.key, into(target.type), { without: { from: s.from, to: from }, userEvent: "input.type" });
    goOn(v, target.type);
    return true;
  });

  const blockKeys = Prec.high(
    keymap.of([
      {
        key: "Enter",
        run: (v) => {
          if (v.state.readOnly) return false;
          const range = v.state.selection.main;
          const s = segmentAt(v.state, range.head);
          const t = typeOf(s.type);
          if (t?.lines === true) v.dispatch(v.state.replaceSelection("\n"), { userEvent: "input", scrollIntoView: true });
          else if (t?.ends === true && range.empty && s.from === s.to) turn(v, s.key, PLAIN);
          else split(v, next);
          return true;
        },
      },
      {
        key: "Backspace",
        run: (v) => {
          const range = v.state.selection.main;
          const s = segmentAt(v.state, range.head);
          if (v.state.readOnly || !range.empty || range.head !== s.from || s.type === TEXT) return false;
          turn(v, s.key, PLAIN, { userEvent: "delete" });
          return true;
        },
      },
    ]),
  );

  /** "Turn into" from what offers types (the "/" menu): the block at `from`, without what was typed from `from` to `to`. */
  const turning = turnBlock.of((v, from, to, type) => {
    turn(v, segmentAt(v.state, from).key, into(type), { without: { from, to }, userEvent: "input.type" });
    goOn(v, type);
    return true;
  });

  /** Those who hear the blocks change, and the one a drag holds, let go of when it goes. */
  const blocksHeard = new Set<() => void>();
  let holding: string | undefined;
  const holdHeard = new Set<() => void>();
  const hold = (key: string | undefined) => {
    if (key === holding) return;
    holding = key;
    for (const l of holdHeard) l();
  };

  const writable = new Compartment();
  /** Whether the text was clicked on while it couldn't be written in. */
  let clicked = false;
  const permitted = (yes: boolean) => [EditorState.readOnly.of(!yes), EditorView.editable.of(yes)];

  onMount(() => {
    const formatting = toolsWith(n.editor.icon).filter((tool) => tool.id !== "format.quote" && tool.id !== "format.list");
    let unprovide: (() => void)[] = [];
    const stopProviding = () => {
      for (const u of unprovide) u();
      unprovide = [];
    };
    const at = blocksEditor(writing.doc);
    const v: EditorView = new EditorView({
      parent: host,
      doc: at.doc,
      extensions: [
        blockKeys,
        at.extension,
        lifted,
        drawing(typeOf),
        shortcuts,
        turning,
        writable.of(permitted(page().writable)),
        // Ahead of the one every editor has, as the first language given is the one used.
        grammarLanguage(pageGrammar),
        extensions("Page", o.placeholder, "markdown"),
        placeholderLine(o.placeholder),
        ...(n.suggest.length === 0 ? [] : [suggestions(n.suggest)]),
        EditorView.updateListener.of((u) => {
          if (sameBlocks(u.startState, u.state)) return;
          if (holding !== undefined && segmentOf(u.state, holding) === undefined) hold(undefined);
          for (const l of blocksHeard) l();
        }),
        EditorView.domEventObservers({ mousedown: (_, view) => { clicked = view.state.readOnly; } }),
        EditorView.domEventHandlers({
          focusin: () => {
            stopProviding();
            const here = () => segmentAt(v.state, v.state.selection.main.head);
            unprovide = [
              ...formatting.map((tool) => n.editor.provide(tool.id, { run: () => tool.run(v) })),
              n.editor.provide("block.check", { when: () => typeOf(here().type)?.check === true, run: () => { toggle(v, here().key); } }),
            ];
          },
          focusout: (e) => {
            if (!(e.relatedTarget instanceof Node && v.dom.contains(e.relatedTarget))) stopProviding();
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
    setView(v);
    onCleanup(writing.onComing(() => { hearCursor(v); }));
    onCleanup(() => {
      stopProviding();
      setView(null);
      v.destroy();
    });
  });

  const mayWrite = createMemo(() => page().writable);
  createEffect(on(mayWrite, (yes) => {
    const v = view();
    if (v === null) return;
    hearCursor(v);
    v.dispatch({ effects: writable.reconfigure(permitted(yes)) });
    // Clicked into before it was known that they may write, which gives no focus.
    if (yes && clicked && v.root.activeElement === null) v.focus();
    clicked = false;
  }, { defer: true }));
  createEffect(on(focusing, () => {
    const v = view();
    if (v === null) return;
    v.focus();
    v.dispatch({ selection: { anchor: 0 } });
  }, { defer: true }));

  const blockActions = (v: EditorView) => ({
    reorder: (key: string, target: string, after: boolean) => {
      moveBlock(v, key, target, after);
      return Promise.resolve(true);
    },
    add: (key: string) => {
      const s = insertAfter(v, key, PLAIN, "/");
      if (s === undefined) return;
      v.focus();
      v.dispatch({ selection: { anchor: s.to } });
      startCompletion(v);
    },
    duplicate: (key: string) => {
      const s = segmentOf(v.state, key);
      if (s !== undefined) insertAfter(v, key, s, v.state.sliceDoc(s.from, s.to));
    },
    remove: (key: string) => { removeBlock(v, key); },
    turn: (key: string, to: Turning) => {
      const s = segmentOf(v.state, key);
      if (s === undefined) return;
      v.focus();
      turn(v, key, into(to.type), { at: "end" });
      goOn(v, to.type);
    },
    move: async (key: string, target: string) => {
      const s = segmentOf(v.state, key);
      if (s === undefined) return;
      const block = { type: s.type, checked: s.checked, text: v.state.sliceDoc(s.from, s.to) };
      if ((await changing.attempt(n.append(target, block))).ok) removeBlock(v, key);
    },
  });

  return (
    <article class="page document">
      <Show when={o.title}>
        <h1 class="page-heading">
          <input
            class="page-title"
            aria-label="Title"
            placeholder="Untitled"
            value={name()}
            readOnly={!page().writable}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "ArrowDown") return;
              e.preventDefault();
              setFocusing((k) => k + 1);
            }}
            onChange={(e) => {
              const { value } = e.currentTarget;
              void saveField(changing.attempt, () => n.rename(id, value), e.currentTarget, () => page().name);
            }}
          />
        </h1>
      </Show>
      <Show when={page().daily}>
        <p class="page-day">Daily note</p>
      </Show>
      <div class="document-frame" ref={frame}>
        <div class="editor document-body" data-editor="document" data-language="markdown" ref={host} />
        <Show when={o.handles && page().writable ? view() : null}>
          {(v) => (
            <BlockHandle
              view={v()}
              of={segmentsOf}
              drawn={{ watch: (l) => { blocksHeard.add(l); return () => { blocksHeard.delete(l); }; } }}
              held={{ get: () => holding, set: hold, watch: (l) => { holdHeard.add(l); return () => { holdHeard.delete(l); }; } }}
              {...blockActions(v())}
              typeOf={(key) => segmentOf(v().state, key)?.type ?? TEXT}
              turnings={n.turnings()}
              pages={(text) => Promise.resolve(n.pages(text).filter((p) => p.id !== id))}
              dragging={(key) => { v().dispatch({ effects: setLifted.of(key) }); }}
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
      <Failed reason={changing.failed() ?? refused()} />
    </article>
  );
}
