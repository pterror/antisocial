/**
 * The markdown editor every composer uses: interact's `textEditor` over a draft the parent holds,
 * drawn by the same Look the reader uses, with formatting tools and the commands it brings.
 */
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { EditorView, keymap, placeholder as placeholderText } from "@codemirror/view";
import { Compartment, type Extension } from "@codemirror/state";
import { grammarLanguage, keyHints, lookDecorations, suggestions, textEditor, toolbar, toolbarKeys } from "@pterror/interact-editor";
import type { Suggest } from "@pterror/interact-editor/suggestions";
import type { Tool } from "@pterror/interact-editor/tool-buttons";
import { hasStyle, inLink, inList, inQuote, link, list, markdownPaste, overtype, quote, toggleStyle } from "@pterror/interact-markdown";
import type { Style } from "@pterror/interact-markdown/format";
import { modifierHeld } from "@pterror/interact-keybinds";
import { createEffect, on, onCleanup, onMount } from "solid-js";
import { cssGrammar, cssLook } from "./css.ts";
import { grammar, look, TEXT_CLASS } from "./markdown.ts";

/** What Enter does in this editor: a new line (Ctrl+Enter submits), or submit (Shift+Enter is a new line). */
export type EnterDoes = "newline" | "submit";

/** The commands an editor brings; each applies while an editor that offers it is focused. */
export const editorCommands = [
  { id: "compose.submit", label: "Send or post", category: "Writing", keys: ["$mod+Enter"], typing: true, paletteHidden: true },
  { id: "compose.enter", label: "Send (chat) or new block (notes)", category: "Writing", keys: ["Enter"], typing: true, paletteHidden: true },
  { id: "format.bold", label: "Bold", category: "Writing", keys: ["$mod+b"], typing: true, paletteHidden: true },
  { id: "format.italic", label: "Italic", category: "Writing", keys: ["$mod+i"], typing: true, paletteHidden: true },
  { id: "format.strike", label: "Strikethrough", category: "Writing", keys: ["$mod+shift+x"], typing: true, paletteHidden: true },
  { id: "format.code", label: "Inline code", category: "Writing", keys: ["$mod+e"], typing: true, paletteHidden: true },
  { id: "format.link", label: "Link", category: "Writing", keys: ["$mod+shift+u"], typing: true, paletteHidden: true },
  { id: "format.quote", label: "Quote", category: "Writing", keys: ["$mod+shift+period"], typing: true, paletteHidden: true },
  { id: "format.list", label: "List", category: "Writing", keys: ["$mod+shift+digit8"], typing: true, paletteHidden: true },
] as const;

/** What keeps keys pressed in it from the page's commands: keybinds' overlay rule. */
const OVERLAY = "[data-keybinds-modal][open], dialog[open], :popover-open";

/** Providing the editor's commands while it is focused, and the keys to show on its tools. */
export interface EditorCommands {
  provide: (id: string, provided: { run: (event?: Event) => unknown; when?: () => boolean }) => () => void;
  /** Hears these commands' keys in an element by itself, until the returned function is called: the page's own listening leaves out what's pressed in a dialog. */
  listen?: (element: HTMLElement, ids: readonly string[]) => () => void;
  /** A command's first binding as the keys to show, one string per key, if it has one. */
  keysOf: (id: string) => readonly string[] | undefined;
  /** Draws a tool's icon by meaning; without it, a tool shows its label. */
  icon?: (meaning: string, label?: string) => Element;
}

export interface EditorProps {
  value: string;
  commands: EditorCommands;
  onChange: (text: string) => void;
  /** The accessible name, also the placeholder unless one is given. */
  label: string;
  placeholder?: string;
  onSubmit?: () => void;
  enter?: EnterDoes;
  onBlur?: () => void;
  /** Formatting buttons under the text. */
  tools?: boolean;
  autofocus?: boolean;
  /** Focuses the editor each time it changes to a number above zero. */
  focusKey?: number;
  /** A stable hook for stylesheets and tests: `data-editor` on the wrapper. */
  name?: string;
  language?: Language;
  /** Hands over the editor's view once made, for tools that change the text as edits of their own (so undo covers them). */
  onView?: (view: EditorView | null) => void;
  /** What to suggest while typing (mentions, emoji by name), asked in order. */
  suggest?: readonly Suggest[];
}

export type { Suggest };

type CommandTool = Tool & { id: string };

const styleTool = (id: string, label: string, icon: () => Element, style: Style): CommandTool => ({
  id,
  label,
  icon,
  run: toggleStyle(style),
  on: (state) => hasStyle(state, style),
});

function labelOf(label: string): Element {
  const span = document.createElement("span");
  span.className = "tool-label";
  span.textContent = label;
  return span;
}

export function toolsWith(draw: EditorCommands["icon"]): readonly CommandTool[] {
  const icon = (meaning: string, label: string) => (draw === undefined ? labelOf(label) : draw(meaning));
  return [
    styleTool("format.bold", "Bold", () => icon("bold", "Bold"), "bold"),
    styleTool("format.italic", "Italic", () => icon("italic", "Italic"), "italic"),
    styleTool("format.strike", "Strikethrough", () => icon("strikethrough", "Strikethrough"), "strike"),
    styleTool("format.code", "Code", () => icon("code", "Code"), "code"),
    { id: "format.link", label: "Link", icon: () => icon("link", "Link"), run: link, on: inLink },
    { id: "format.quote", label: "Quote", icon: () => icon("quote", "Quote"), run: quote, on: inQuote },
    { id: "format.list", label: "List", icon: () => icon("list", "List"), run: list, on: inList },
  ];
}

const held = typeof window === "undefined" ? undefined : modifierHeld({ modifier: navigator.platform.startsWith("Mac") ? "Meta" : "Control" });

/** What the editor's text is written in: markdown for everything people say, CSS for stylesheets. */
export type Language = "markdown" | "css";

/** What an editor is called, to assistive technology and in words while it's empty. */
const naming = (label: string, placeholder: string): Extension => [EditorView.contentAttributes.of({ "aria-label": label }), placeholderText(placeholder)];

/** What every editor of people's text is made of: the grammar and its Look, overtype and paste for markdown, history, the keys, and what it's called, in `named` where that can change. */
export const extensions = (label: string, placeholder: string, language: Language, named = new Compartment()): Extension[] => [
  ...(language === "markdown" ? [grammarLanguage(grammar), lookDecorations(look), overtype(), markdownPaste()] : [grammarLanguage(cssGrammar), lookDecorations(cssLook)]),
  history(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  EditorView.lineWrapping,
  EditorView.contentAttributes.of({ class: language === "markdown" ? TEXT_CLASS : "css-source", "aria-multiline": "true", spellcheck: "false" }),
  named.of(naming(label, placeholder)),
];

/**
 * A controlled editor: `value` is the draft, and each edit goes out through `onChange`. A `value`
 * that differs from what was last written (a reset after sending, a save from elsewhere) is shown
 * as is.
 */
export function Editor(props: EditorProps) {
  let host!: HTMLDivElement;
  // `sent` holds the texts given to `onChange` that no `value` has echoed yet, oldest first: a value can come from before the latest keystroke, which is not a change from outside.
  const draft: { text: string; includes: string | undefined; listeners: Set<() => void>; sent: string[] } = { text: props.value, includes: undefined, listeners: new Set(), sent: [] };
  let made: ReturnType<typeof textEditor> | null = null;

  const named = new Compartment();

  onMount(() => {
    const d = draft;
    const editor = textEditor({
      parent: host,
      text: {
        get: () => ({ text: d.text, includes: d.includes }),
        watch: (l) => {
          d.listeners.add(l);
          return () => {
            d.listeners.delete(l);
          };
        },
      },
      edit: (changes, id) => {
        let text = d.text;
        // Positions are in the text before the edit, so later changes are applied first.
        for (const c of [...changes].sort((a, b) => b.from - a.from)) text = text.slice(0, c.from) + c.insert + text.slice(c.to);
        d.text = text;
        d.sent.push(text);
        d.includes = id;
        for (const l of d.listeners) l();
        props.onChange(text);
      },
      extensions: [...extensions(props.label, props.placeholder ?? props.label, props.language ?? "markdown", named), ...(props.suggest === undefined || props.suggest.length === 0 ? [] : [suggestions(props.suggest)])],
    });
    made = editor;
    props.onView?.(editor.view);
    const view = editor.view;
    // CodeMirror takes the document as its root when it's made before its place in a page is (a list's row), and in a shadow root it then can't tell it has the focus, nor style itself.
    const rooted = () => {
      const root = host.getRootNode();
      if ((root instanceof Document || root instanceof ShadowRoot) && root !== view.root) view.setRoot(root);
    };
    queueMicrotask(() => { if (made === editor) rooted(); });
    const formatTools = toolsWith(props.commands.icon);
    let unprovide: (() => void)[] = [];
    const onFocus = () => {
      rooted();
      const { provide } = props.commands;
      const tools = (props.language ?? "markdown") === "markdown" ? formatTools.map((tool) => provide(tool.id, { run: () => tool.run(view) })) : [];
      unprovide.forEach((u) => {
        u();
      });
      const submit = () => {
        const send = props.onSubmit;
        if (!send) return false;
        send();
        return true;
      };
      const own = view.dom.closest(OVERLAY) === null ? undefined : props.commands.listen?.(view.dom, editorCommands.map((c) => c.id));
      unprovide = [...tools, ...(own === undefined ? [] : [own]), provide("compose.submit", { run: submit }), provide("compose.enter", { when: () => props.enter === "submit", run: submit })];
    };
    const onBlur = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Node && view.dom.contains(e.relatedTarget)) return;
      unprovide.forEach((u) => {
        u();
      });
      unprovide = [];
      props.onBlur?.();
    };
    view.dom.addEventListener("focusin", onFocus);
    view.dom.addEventListener("focusout", onBlur);
    const stops: (() => void)[] = [];
    if (props.tools === true) {
      const bar = toolbar({ view, tools: { get: () => formatTools, watch: () => () => undefined } });
      bar.element.classList.add("editor-tools");
      bar.element.setAttribute("aria-label", "Formatting");
      host.append(bar.element);
      stops.push(bar.stop);
      stops.push(toolbarKeys({ element: bar.element, buttons: bar.buttons }));
      stops.push(
        keyHints({
          buttons: bar.buttons,
          keyOf: (id) => {
            const tool = formatTools.find((t) => t.id === id);
            return tool === undefined ? undefined : props.commands.keysOf(tool.id);
          },
          ...(held ? { held } : {}),
        }),
      );
    }
    if (props.autofocus === true) view.focus();
    onCleanup(() => {
      view.dom.removeEventListener("focusin", onFocus);
      view.dom.removeEventListener("focusout", onBlur);
      unprovide.forEach((u) => {
        u();
      });
      stops.forEach((s) => {
        s();
      });
      editor.stop();
      made = null;
      props.onView?.(null);
    });
  });

  // A name can come after the editor does: that of whoever a conversation is with.
  createEffect(
    on(
      () => [props.label, props.placeholder ?? props.label] as const,
      ([label, placeholder]) => { made?.view.dispatch({ effects: named.reconfigure(naming(label, placeholder)) }); },
      { defer: true },
    ),
  );

  createEffect(
    on(
      () => props.value,
      (value) => {
        const d = draft;
        const echoed = d.sent.indexOf(value);
        if (echoed >= 0) {
          d.sent.splice(0, echoed + 1);
          return;
        }
        d.sent = [];
        if (value === d.text) return;
        d.text = value;
        for (const l of d.listeners) l();
      },
      { defer: true },
    ),
  );

  createEffect(
    on(
      () => props.focusKey ?? 0,
      (key) => {
        if (key > 0) made?.view.focus();
      },
    ),
  );

  return <div class="editor" data-editor={props.name} data-language={props.language ?? "markdown"} data-enter={props.enter ?? "newline"} ref={host} />;
}
