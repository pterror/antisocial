/**
 * Changing the words of an item one wrote, and showing that an item was changed: a marker, and the
 * versions it went through where the platform shows them, as the server keeps them.
 *
 * Placed once, it draws everything (the edit button, the marker, the field while editing, which the
 * stylesheet puts in place of the text). Placed twice, `tool` draws only the button (in a message's
 * hover tools, a post's header) and `mark` the rest; the two agree through the app's `editing` cell.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Time } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { sendDraft } from "../../public/space/draft.ts";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { Writer, type Drafts } from "../../public/space/writer.tsx";
import type { EditorCommands } from "../../public/text/editor.tsx";
import { Markdown } from "../../public/text/reader.tsx";
import { timeAgo } from "../../public/things.ts";
import { kindOf, when, words } from "../item.ts";

export const editOptions = options({
  part: opt.choice(["all", "tool", "mark"] as const, "all"),
  /** How a changed item says so: "(edited)", "Edited 2h ago", "Last edited 3:04 PM", or not at all. */
  marker: opt.choice(["edited", "edited-ago", "last-edited", "none"] as const, "edited"),
  /** Whether the marker opens the versions. */
  history: opt.bool(false),
  /** Minutes after it was made that an item can still be changed; none: always. */
  within: opt.intOrNone(),
  /** How many times an item can be changed; none: any number. */
  times: opt.intOrNone(),
  enter: opt.choice(["submit", "newline"] as const, "newline"),
});

export type EditOptions = ReturnType<typeof editOptions.decode>;

/** What an item said until it was changed. */
export interface Version {
  /** When these words stopped being what it says, in ms. */
  until: number;
  body: string;
}

export interface EditNeeds {
  change: (thing: Key, text: string) => Promise<Answered>;
  me: Key;
  /** The author's name. */
  nameOf: (person: Key) => string;
  /** What it said before, newest first, kept up to date while it's drawn. */
  versions: (thing: Key) => () => readonly Version[];
  /** The item being changed, shared by this module's parts. */
  editing: { get: () => Key | null; set: (id: Key | null) => void };
  editor: EditorCommands;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function edit(o: EditOptions, n: EditNeeds) {
  return {
    item: (row: Row, depth: number) => (
      <>
        <Show when={o.part !== "mark" && depth === 0}>
          <Tool o={o} n={n} row={row} />
        </Show>
        <Show when={o.part !== "tool"}>
          <Mark o={o} n={n} row={row} />
        </Show>
      </>
    ),
  };
}

/** When its words were last changed, in ms, or null. */
const editedAt = (row: Row): number | null => {
  const at = row.item?.is?.said?.edited_at;
  return typeof at === "string" ? Date.parse(at) : null;
};

/** Whether the viewer may still change an item's words, as the platform's limits put it. The server decides whether the change takes. */
function editable(o: EditOptions, n: EditNeeds, row: Row): boolean {
  const { item } = row;
  // A poll's question stays as it was when people answered it.
  if (kindOf(item) !== "message" || item?.is?.poll !== undefined || item?.author !== n.me || row.waiting !== undefined) return false;
  if (o.within !== null && Date.now() - when(item) > o.within * 60_000) return false;
  const times = item.is?.said?.version;
  return o.times === null || (typeof times === "number" ? times : 0) < o.times;
}

function Tool(props: { o: EditOptions; n: EditNeeds; row: Row }) {
  const editing = () => props.n.editing.get() === props.row.thing;
  return (
    <Show when={editable(props.o, props.n, props.row)}>
      <button type="button" class="edit-open" aria-pressed={editing()} onClick={() => { props.n.editing.set(editing() ? null : props.row.thing); }}>
        {props.n.icon("edit", "Edit")}
      </button>
    </Show>
  );
}

function Mark(props: { o: EditOptions; n: EditNeeds; row: Row }) {
  const { o, n } = props;
  const [shown, setShown] = createSignal(false);
  const marker = (at: number): string => (o.marker === "edited" ? "(edited)" : o.marker === "edited-ago" ? `Edited ${timeAgo(at)} ago` : "Last edited ");
  return (
    <>
      <Show when={n.editing.get() === props.row.thing}>
        <Editing o={o} n={n} row={props.row} />
      </Show>
      <Show when={o.marker !== "none" ? editedAt(props.row) : null}>
        {(at) => {
          const said = (): JSX.Element => (
            <>
              {marker(at())}
              <Show when={o.marker === "last-edited"}>
                <Time at={at()} as="clock" />
              </Show>
            </>
          );
          return (
            <Show when={o.history} fallback={<span class="edited" data-marker={o.marker} title={new Date(at()).toLocaleString()}>{said()}</span>}>
              <button type="button" class="edited" data-marker={o.marker} aria-haspopup="dialog" aria-expanded={shown()} onClick={() => { setShown(true); }}>
                {said()}
              </button>
            </Show>
          );
        }}
      </Show>
      <Show when={shown()}>
        <Versions n={n} row={props.row} onClose={() => { setShown(false); }} />
      </Show>
    </>
  );
}

function Editing(props: { o: EditOptions; n: EditNeeds; row: Row }) {
  const { n } = props;
  const [text, setText] = createSignal(words(props.row.item));
  const saving = useFailure(`edit:${props.row.thing}`);
  const save = async (d: Drafts) => {
    const was = words(props.row.item);
    const ok = await sendDraft(d.text, (body) => (body.trim() === was.trim() ? Promise.resolve({ ok: true }) : saving.attempt(n.change(props.row.thing, body.trim()))));
    if (ok) n.editing.set(null);
  };
  return (
    <div
      class="edit-form"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        n.editing.set(null);
      }}
    >
      <Writer commands={n.editor} label="Edit" value={text()} onChange={setText} onSend={(d) => void save(d)} enter={props.o.enter} submit="Save" autofocus tools={false} />
      <p class="edit-hint">
        <button type="button" class="edit-cancel" onClick={() => { n.editing.set(null); }}>
          Cancel
        </button>
      </p>
      <Failed reason={saving.failed()} />
    </div>
  );
}

function Versions(props: { n: EditNeeds; row: Row; onClose: () => void }) {
  const before = props.n.versions(props.row.thing);
  /** Each with when it was written, which is when the one before it stopped being so. */
  const versions = () => {
    const was = before();
    const from = (i: number) => was[i]?.until ?? when(props.row.item);
    return [{ at: from(0), body: words(props.row.item) }, ...was.map((v, i) => ({ at: from(i + 1), body: v.body }))];
  };
  return (
    <Modal label="Edit history" class="edit-history" onClose={props.onClose}>
      <header class="edit-history-head">
        <h2>Edit history</h2>
        <button type="button" class="edit-history-close" onClick={props.onClose}>
          {props.n.icon("close", "Close")}
        </button>
      </header>
      <ol class="edit-versions">
        <For each={versions()}>
          {(v, i) => (
            <li class="edit-version" data-state={i() === 0 ? "current" : undefined}>
              <p class="edit-version-when">
                {i() === 0 ? "Latest" : i() === versions().length - 1 ? "Original" : "Earlier"} · <Time at={v.at} as="day" /> · {props.n.nameOf(props.row.item?.author ?? "")}
              </p>
              <Markdown class="text" text={v.body} />
            </li>
          )}
        </For>
      </ol>
    </Modal>
  );
}
