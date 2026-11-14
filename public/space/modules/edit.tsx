/**
 * Changing the words of an item one wrote, and showing that an item was changed: a marker, and the
 * versions it went through where the platform shows them. Versions come from the core's own op
 * history (`edits`), so every reader sees the same ones, with who set each.
 *
 * Placed once, it draws everything (the edit button, the marker, the field while editing, which the
 * stylesheet puts in place of the text). Placed twice, `tool` draws only the button (in a message's
 * hover tools, a post's header) and `mark` the rest; the two agree through the app's `editing` cell.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Version } from "../../../src/views.ts";
import { textOf, timeAgo, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { Writer, type Drafts } from "../writer.tsx";
import { Modal } from "../surface.tsx";
import { createRead, readyValue } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Markdown } from "../../text/reader.tsx";
import { sendDraft } from "../draft.ts";
import { Time } from "../../common.tsx";

export interface EditOptions {
  part: "all" | "tool" | "mark";
  /** How a changed item says so: "(edited)", "Edited 2h ago", "Last edited 3:04 PM", or not at all. */
  marker: "edited" | "edited-ago" | "last-edited" | "none";
  /** Whether the marker opens the versions. */
  history: boolean;
  /** Minutes after it was made that an item can still be changed; none: always. */
  within: number | null;
  /** How many times an item can be changed; none: any number. */
  times: number | null;
  enter: "submit" | "newline";
}

export const editOptions = options({
  part: opt.choice(["all", "tool", "mark"] as const, "all"),
  marker: opt.choice(["edited", "edited-ago", "last-edited", "none"] as const, "edited"),
  history: opt.bool(false),
  within: opt.intOrNone(),
  times: opt.intOrNone(),
  enter: opt.choice(["submit", "newline"] as const, "newline"),
});

export const decodeEdit = (o: Obj): EditOptions => editOptions.decode(o);

export interface EditNeeds {
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  /** Every version of an item's prop, oldest first. */
  edits: (item: string, prop: string) => Promise<Version[]>;
  changes: (listener: () => void) => () => void;
  /** The item being changed, shared by this module's parts. */
  editing: { get: () => string | null; set: (id: string | null) => void };
  editor: EditorCommands;
  icon: (meaning: string, label?: string) => JSX.Element;
}

const PROP = "text";

export function edit(o: EditOptions, n: EditNeeds) {
  return {
    item: (item: Thing, _depth: number, via: Thing | null) => (
      <>
        <Show when={o.part !== "mark"}>
          <Tool o={o} n={n} item={item} via={via} />
        </Show>
        <Show when={o.part !== "tool"}>
          <Mark o={o} n={n} item={item} />
        </Show>
      </>
    ),
  };
}

/** Whether the viewer may still change `item`'s words, as the platform's limits put it. The core decides whether the change takes. */
function editable(o: EditOptions, n: EditNeeds, item: Thing): boolean {
  if (item.typed?.kind !== "message" || item.owner?.id !== n.me()) return false;
  if (o.within !== null && Date.now() - (item.at ?? 0) > o.within * 60_000) return false;
  return o.times === null || (item.edited?.[PROP]?.times ?? 0) < o.times;
}

function Tool(props: { o: EditOptions; n: EditNeeds; item: Thing; via: Thing | null }) {
  return (
    <Show when={props.via === null && editable(props.o, props.n, props.item)}>
      <button type="button" class="edit-open" aria-pressed={props.n.editing.get() === props.item.id} onClick={() => { props.n.editing.set(props.n.editing.get() === props.item.id ? null : props.item.id); }}>
        {props.n.icon("edit", "Edit")}
      </button>
    </Show>
  );
}

function Mark(props: { o: EditOptions; n: EditNeeds; item: Thing }) {
  const { o, n } = props;
  const [shown, setShown] = createSignal(false);
  const edited = () => props.item.edited?.[PROP] ?? null;
  const marker = (at: number): string => (o.marker === "edited" ? "(edited)" : o.marker === "edited-ago" ? `Edited ${timeAgo(at)} ago` : "Last edited ");
  return (
    <>
      <Show when={n.editing.get() === props.item.id}>
        <Editing o={o} n={n} item={props.item} />
      </Show>
      <Show when={o.marker !== "none" ? edited() : null}>
        {(e) => {
          const words = (): JSX.Element => (
            <>
              {marker(e().at)}
              <Show when={o.marker === "last-edited"}>
                <Time at={e().at} as="clock" />
              </Show>
            </>
          );
          return (
            <Show when={o.history} fallback={<span class="edited" data-marker={o.marker} title={new Date(e().at).toLocaleString()}>{words()}</span>}>
              <button type="button" class="edited" data-marker={o.marker} aria-haspopup="dialog" aria-expanded={shown()} onClick={() => { setShown(true); }}>
                {words()}
              </button>
            </Show>
          );
        }}
      </Show>
      <Show when={shown()}>
        <Versions n={n} item={props.item} onClose={() => { setShown(false); }} />
      </Show>
    </>
  );
}

function Editing(props: { o: EditOptions; n: EditNeeds; item: Thing }) {
  const { n } = props;
  const [text, setText] = createSignal(textOf(props.item));
  const saving = useFailure(`edit:${props.item.id}`);
  const save = async (d: Drafts) => {
    const was = textOf(props.item);
    const ok = await sendDraft(d.text, (body) => (body.trim() === was.trim() ? Promise.resolve({ ok: true }) : saving.attempt(n.act({ do: "set", scope: props.item.id, prop: PROP, value: body.trim() }))));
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

function Versions(props: { n: EditNeeds; item: Thing; onClose: () => void }) {
  const read = createRead(props.n.changes, props.n.edits, () => [props.item.id, PROP] as const);
  const versions = () => [...(readyValue(read()) ?? [])].reverse();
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
                {i() === 0 ? "Latest" : i() === versions().length - 1 ? "Original" : "Earlier"} · <Time at={v.at} as="day" /> · {v.by.name}
              </p>
              <Markdown class="text" text={typeof v.value === "string" ? v.value : ""} />
            </li>
          )}
        </For>
      </ol>
    </Modal>
  );
}
