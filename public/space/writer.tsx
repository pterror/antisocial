/** Writing something: the markdown editor, an optional title and length limit, and the button that sends it. */
import { useRef } from "preact/hooks";
import type { EditorView } from "@codemirror/view";
import { Editor, type EditorCommands, type EnterDoes } from "../text/editor.tsx";
import { inputDraft, type Draft } from "./draft.ts";

/** What a send takes from: the text, and the title when there is one. */
export interface Drafts {
  text: Draft;
  title: Draft | null;
}

/** The editor's text as a draft; taking and putting back are edits in the editor, like keystrokes. */
function editorDraft(view: EditorView): Draft {
  return {
    take() {
      const doc = view.state.doc;
      const text = doc.toString();
      view.dispatch({ changes: { from: 0, to: doc.length, insert: "" } });
      return text;
    },
    putBack(text) {
      view.dispatch({ changes: { from: 0, insert: view.state.doc.length === 0 ? text : `${text}\n` } });
    },
  };
}

export interface WriterProps {
  commands: EditorCommands;
  label: string;
  value: string;
  onChange: (text: string) => void;
  onSend: (drafts: Drafts) => void;
  enter: EnterDoes;
  submit: string;
  autofocus?: boolean;
  focusKey?: number;
  limit?: number | null;
  /** A title field above the text, as a forum post has. */
  title?: { value: string; onChange: (v: string) => void } | null;
  tools?: boolean;
}

export function Writer(props: WriterProps) {
  const form = useRef<HTMLFormElement>(null);
  const view = useRef<EditorView | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const left = props.limit === undefined || props.limit === null ? null : props.limit - props.value.length;
  const empty = props.title ? props.title.value.trim() === "" : props.value.trim() === "";
  const blocked = empty || (left !== null && left < 0);
  return (
    <form
      ref={form}
      class="composer"
      data-enter={props.enter}
      onSubmit={(e) => {
        e.preventDefault();
        if (blocked || view.current === null) return;
        const title = props.title;
        props.onSend({ text: editorDraft(view.current), title: title ? inputDraft(titleInput.current, title.onChange) : null });
      }}
    >
      {props.title && (
        <input
          ref={titleInput}
          class="composer-title"
          aria-label="Title"
          placeholder="Title"
          value={props.title.value}
          onInput={(e) => {
            props.title?.onChange(e.currentTarget.value);
          }}
        />
      )}
      <Editor
        name="composer"
        commands={props.commands}
        label={props.label}
        value={props.value}
        onChange={props.onChange}
        onView={(v) => {
          view.current = v;
        }}
        enter={props.enter}
        onSubmit={() => {
          form.current?.requestSubmit();
        }}
        autofocus={props.autofocus === true}
        focusKey={props.focusKey ?? 0}
        tools={props.tools ?? props.enter === "newline"}
      />
      <footer class="composer-bar">
        {left !== null && (
          <output class="composer-count" data-state={left < 0 ? "over" : left < 20 ? "near" : undefined}>
            {props.value.length > 0 ? left : ""}
          </output>
        )}
        <button class="composer-submit" type="submit" disabled={blocked}>
          {props.submit}
        </button>
      </footer>
    </form>
  );
}
