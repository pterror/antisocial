/**
 * The markdown editor every composer uses: interact's `textEditor` over a draft the parent holds,
 * drawn by the same Look the reader uses, with formatting tools and keys from the command registry.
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
import { provide, type CommandId } from "../commands.ts";
import { keysOf, shown } from "../keys.ts";
import { grammar, look, TEXT_CLASS } from "./markdown.ts";

/** What Enter does in this editor: a new line (Ctrl+Enter submits), or submit (Shift+Enter is a new line). */
export type EnterDoes = "newline" | "submit";

export interface EditorProps {
  value: string;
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
}

type CommandTool = Tool & { id: CommandId };

const styleTool = (id: CommandId, label: string, glyph: string, style: Style): CommandTool => ({
  id,
  label,
  icon: () => glyphOf(glyph),
  run: toggleStyle(style),
  on: (state) => hasStyle(state, style),
});

function glyphOf(glyph: string): Element {
  const span = document.createElement("span");
  span.className = "tool-glyph";
  span.setAttribute("aria-hidden", "true");
  span.textContent = glyph;
  return span;
}

const TOOLS: readonly CommandTool[] = [
  styleTool("format.bold", "Bold", "B", "bold"),
  styleTool("format.italic", "Italic", "I", "italic"),
  styleTool("format.strike", "Strikethrough", "S", "strike"),
  styleTool("format.code", "Code", "</>", "code"),
  { id: "format.link", label: "Link", icon: () => glyphOf("🔗"), run: link, on: inLink },
  { id: "format.quote", label: "Quote", icon: () => glyphOf("❝"), run: quote, on: inQuote },
  { id: "format.list", label: "List", icon: () => glyphOf("•"), run: list, on: inList },
];

/** The editor being written in, which formatting keys act on. */
let focused: EditorView | null = null;

for (const tool of TOOLS) {
  provide(tool.id, { when: () => focused !== null, run: () => (focused === null ? false : tool.run(focused)) });
}

const held = typeof window === "undefined" ? undefined : modifierHeld({ modifier: navigator.platform.startsWith("Mac") ? "Meta" : "Control" });

const extensions = (label: string, placeholder: string): Extension[] => [
  grammarLanguage(grammar),
  lookDecorations(look),
  history(),
  keymap.of([...defaultKeymap, ...historyKeymap]),
  overtype(),
  markdownPaste(),
  EditorView.lineWrapping,
  EditorView.contentAttributes.of({ class: TEXT_CLASS, "aria-label": label, "aria-multiline": "true" }),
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
      extensions: extensions(props.label, props.placeholder ?? props.label),
    });
    editor.current = made;
    const view = made.view;
    let unprovide: (() => void)[] = [];
    const onFocus = () => {
      focused = view;
      unprovide.forEach((u) => {
        u();
      });
      const submit = () => {
        const p = latest.current;
        if (!p.onSubmit) return false;
        p.onSubmit();
        return true;
      };
      unprovide = [provide("compose.submit", { run: submit }), provide("compose.enter", { when: () => latest.current.enter === "submit", run: submit })];
    };
    const onBlur = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Node && view.dom.contains(e.relatedTarget)) return;
      if (focused === view) focused = null;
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
      const bar = toolbar({ view, tools: { get: () => TOOLS, watch: () => () => undefined } });
      bar.element.classList.add("editor-tools");
      parent.append(bar.element);
      stops.push(bar.stop);
      stops.push(
        keyHints({
          buttons: bar.buttons,
          keyOf: (id) => {
            const tool = TOOLS.find((t) => t.id === id);
            const first = tool === undefined ? undefined : keysOf(tool.id)[0];
            return first === undefined ? undefined : shown(first);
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
      if (focused === view) focused = null;
      stops.forEach((s) => {
        s();
      });
      made.stop();
      editor.current = null;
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

  return <div class="editor" data-editor={props.name} data-enter={props.enter ?? "newline"} ref={host} />;
}
