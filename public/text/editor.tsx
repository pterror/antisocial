/**
 * The markdown editor every composer uses: interact's `textEditor` over a draft the parent holds,
 * drawn by the same Look the reader uses, with formatting tools and the commands it brings.
 */
import { history, historyKeymap, defaultKeymap } from "@codemirror/commands";
import { EditorView, keymap, placeholder as placeholderText } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { grammarLanguage, keyHints, lookDecorations, textEditor, toolbar } from "@pterror/interact-editor";
import type { Tool } from "@pterror/interact-editor/tool-buttons";
import { hasStyle, inLink, inList, inQuote, link, list, markdownPaste, overtype, quote, toggleStyle } from "@pterror/interact-markdown";
import type { Style } from "@pterror/interact-markdown/format";
import { modifierHeld } from "@pterror/interact-keybinds";
import { useEffect, useRef } from "preact/hooks";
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

/** Providing the editor's commands while it is focused, and the keys to show on its tools. */
export interface EditorCommands {
  provide: (id: string, provided: { run: (event?: Event) => unknown; when?: () => boolean }) => () => void;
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
}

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

function toolsWith(draw: EditorCommands["icon"]): readonly CommandTool[] {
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

const extensions = (label: string, placeholder: string, language: Language): Extension[] => [
  ...(language === "markdown" ? [grammarLanguage(grammar), lookDecorations(look), overtype(), markdownPaste()] : [grammarLanguage(cssGrammar), lookDecorations(cssLook)]),
  history(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  EditorView.lineWrapping,
  EditorView.contentAttributes.of({ class: language === "markdown" ? TEXT_CLASS : "css-source", "aria-label": label, "aria-multiline": "true", spellcheck: "false" }),
  placeholderText(placeholder),
];

/**
 * A controlled editor: `value` is the draft, and each edit goes out through `onChange`. A `value`
 * that differs from what was last written (a reset after sending, a save from elsewhere) is shown
 * as is.
 */
export function Editor(props: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  // `sent` holds the texts given to `onChange` that no `value` has echoed yet, oldest first: a render can carry a value from before the latest keystroke, which is not a change from outside.
  const draft = useRef<{ text: string; includes: string | undefined; listeners: Set<() => void>; sent: string[] }>({ text: props.value, includes: undefined, listeners: new Set(), sent: [] });
  const editor = useRef<ReturnType<typeof textEditor> | null>(null);

  // Made once per mount; later props are read through `latest`.

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const d = draft.current;
    const made = textEditor({
      parent,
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
        latest.current.onChange(text);
      },
      extensions: extensions(props.label, props.placeholder ?? props.label, props.language ?? "markdown"),
    });
    editor.current = made;
    props.onView?.(made.view);
    const view = made.view;
    const formatTools = toolsWith(latest.current.commands.icon);
    let unprovide: (() => void)[] = [];
    const onFocus = () => {
      const { provide } = latest.current.commands;
      const tools = (latest.current.language ?? "markdown") === "markdown" ? formatTools.map((tool) => provide(tool.id, { run: () => tool.run(view) })) : [];
      unprovide.forEach((u) => {
        u();
      });
      const submit = () => {
        const p = latest.current;
        if (!p.onSubmit) return false;
        p.onSubmit();
        return true;
      };
      unprovide = [...tools, provide("compose.submit", { run: submit }), provide("compose.enter", { when: () => latest.current.enter === "submit", run: submit })];
    };
    const onBlur = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Node && view.dom.contains(e.relatedTarget)) return;
      unprovide.forEach((u) => {
        u();
      });
      unprovide = [];
      latest.current.onBlur?.();
    };
    view.dom.addEventListener("focusin", onFocus);
    view.dom.addEventListener("focusout", onBlur);
    const stops: (() => void)[] = [];
    if (props.tools === true) {
      const bar = toolbar({ view, tools: { get: () => formatTools, watch: () => () => undefined } });
      bar.element.classList.add("editor-tools");
      parent.append(bar.element);
      stops.push(bar.stop);
      stops.push(
        keyHints({
          buttons: bar.buttons,
          keyOf: (id) => {
            const tool = formatTools.find((t) => t.id === id);
            return tool === undefined ? undefined : latest.current.commands.keysOf(tool.id);
          },
          ...(held ? { held } : {}),
        }),
      );
    }
    if (props.autofocus === true) view.focus();
    return () => {
      view.dom.removeEventListener("focusin", onFocus);
      view.dom.removeEventListener("focusout", onBlur);
      unprovide.forEach((u) => {
        u();
      });
      stops.forEach((s) => {
        s();
      });
      made.stop();
      editor.current = null;
      latest.current.onView?.(null);
    };
  }, []);

  useEffect(() => {
    const d = draft.current;
    const echoed = d.sent.indexOf(props.value);
    if (echoed >= 0) {
      d.sent.splice(0, echoed + 1);
      return;
    }
    d.sent = [];
    if (props.value === d.text) return;
    d.text = props.value;
    for (const l of d.listeners) l();
  }, [props.value]);

  useEffect(() => {
    if ((props.focusKey ?? 0) > 0) editor.current?.view.focus();
  }, [props.focusKey]);

  return <div class="editor" data-editor={props.name} data-language={props.language ?? "markdown"} data-enter={props.enter ?? "newline"} ref={host} />;
}
