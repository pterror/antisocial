/** Writing something: the markdown editor, an optional title and length limit, and the button that sends it. */
import { Show, type JSX } from "solid-js";
import type { EditorView } from "@codemirror/view";
import { Editor, type EditorCommands, type EnterDoes, type Suggest } from "../text/editor.tsx";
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
  suggest?: readonly Suggest[];
  /** Whether there's something to send besides the text (attached files), so it may be sent without words. */
  more?: boolean;
  /** Controls of the composer's own at the start of the bar (choosing files). */
  bar?: JSX.Element;
  /** Why it can't be sent yet, said on the send button, or null. */
  hold?: string | null;
  /** What goes between the field and the bar (a poll's answers). */
  under?: JSX.Element;
}

export function Writer(props: WriterProps) {
  let form!: HTMLFormElement;
  let view: EditorView | null = null;
  let titleInput: HTMLInputElement | undefined;
  const left = () => (props.limit === undefined || props.limit === null ? null : props.limit - props.value.length);
  const blocked = () => {
    const empty = props.title ? props.title.value.trim() === "" : props.value.trim() === "" && props.more !== true;
    const l = left();
    return empty || (l !== null && l < 0) || (props.hold ?? null) !== null;
  };
  return (
    <form
      ref={form}
      class="composer"
      data-enter={props.enter}
      onSubmit={(e) => {
        e.preventDefault();
        if (blocked() || view === null) return;
        const title = props.title;
        props.onSend({ text: editorDraft(view), title: title ? inputDraft(titleInput ?? null, title.onChange) : null });
      }}
    >
      <Show when={props.title}>
        {(title) => (
          <input
            ref={titleInput}
            class="composer-title"
            aria-label="Title"
            placeholder="Title"
            value={title().value}
            onInput={(e) => {
              title().onChange(e.currentTarget.value);
            }}
          />
        )}
      </Show>
      <Editor
        name="composer"
        commands={props.commands}
        label={props.label}
        value={props.value}
        onChange={(text) => {
          props.onChange(text);
        }}
        onView={(v) => {
          view = v;
        }}
        enter={props.enter}
        onSubmit={() => {
          form.requestSubmit();
        }}
        autofocus={props.autofocus === true}
        focusKey={props.focusKey ?? 0}
        tools={props.tools ?? props.enter === "newline"}
        suggest={props.suggest}
      />
      {props.under}
      <footer class="composer-bar">
        {props.bar}
        <Show when={left() !== null}>
          <output class="composer-count" data-state={(left() ?? 0) < 0 ? "over" : (left() ?? 0) < 20 ? "near" : undefined}>
            {props.value.length > 0 ? left() : ""}
          </output>
        </Show>
        <button class="composer-submit" type="submit" disabled={blocked()} title={props.hold ?? undefined}>
          {props.submit}
        </button>
      </footer>
    </form>
  );
}
