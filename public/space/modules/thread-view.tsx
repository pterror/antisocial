/**
 * The thread open beside the list: its name, the message it was started from, its messages, and
 * writing in it; a way to open it in full and to close it. An archived thread says so over the field,
 * and writing in it unarchives it, as readers see it.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import type { EditorCommands, Suggest } from "../../text/editor.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Writer, type Drafts } from "../writer.tsx";
import { sendDraft } from "../draft.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { isArchived, nameOf, said, STARTER } from "../threads.ts";

export const threadViewOptions = options({
  /** The field's words; `{name}` is the thread's name. */
  label: opt.text("Message {name}"),
});

export type ThreadViewOptions = ReturnType<typeof threadViewOptions.decode>;
export const decodeThreadView = (o: Obj): ThreadViewOptions => threadViewOptions.decode(o);

export const threadViewCommands = [{ id: "thread.close", label: "Close thread", category: "Chat", keys: ["Escape"], typing: true, paletteHidden: true }] as const;

export interface ThreadViewNeeds {
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  provide: Provide;
  editor: EditorCommands;
  /** The thread open beside the list. */
  panel: { get: () => string | null; set: (thread: string | null) => void };
  /** The place whose writers write in it. */
  openTo: () => string;
  /** Where the thread is opened in full. */
  linkTo: (thread: string) => string;
  suggest: readonly Suggest[];
  drawItem: (item: Thing, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadView(o: ThreadViewOptions, n: ThreadViewNeeds) {
  return { draw: () => <View o={o} n={n} /> };
}

function View(props: { o: ThreadViewOptions; n: ThreadViewNeeds }) {
  const { n } = props;
  useCommand(n.provide, "thread.close", () => { n.panel.set(null); }, () => n.panel.get() !== null);
  return (
    <Show when={n.panel.get()} keyed>
      {(id) => <Opened o={props.o} n={n} id={id} />}
    </Show>
  );
}

function Opened(props: { o: ThreadViewOptions; n: ThreadViewNeeds; id: string }) {
  const { o, n } = props;
  const thread = createRead(n.changes, n.thing, () => [props.id, 2]);
  const starterId = () => readyValue(thread())?.relations?.find((r) => r.rel === STARTER)?.to.id ?? null;
  const starter = createRead(n.changes, n.thing, () => {
    const s = starterId();
    return s === null ? null : [s, 2];
  });
  const [text, setText] = createSignal("");
  const writing = useFailure();
  const send = (d: Drafts) => void sendDraft(d.text, (body) => writing.attempt(n.act(say(props.id, body.trim(), { openTo: n.openTo() }))));
  return (
    <aside class="thread-view" aria-label="Thread" data-surface="panel">
      <Show when={readyValue(thread())} fallback={<div class="loading" aria-hidden="true" />}>
        {(t) => (
          <>
            <header class="thread-view-head">
              {n.icon("threads")}
              <h2 class="thread-view-name">{nameOf(t())}</h2>
              <Show when={isArchived(t(), Date.now())}>
                <span class="thread-view-archived">Archived</span>
              </Show>
              <a class="thread-view-full" href={n.linkTo(props.id)} title="Open in full view">
                {n.icon("open-full", "Open in full view")}
              </a>
              <button type="button" class="close" aria-label="Close thread" onClick={() => { n.panel.set(null); }}>
                {n.icon("close")}
              </button>
            </header>
            <div class="thread-view-body">
              <Show when={readyValue(starter())}>{(s) => <div class="thread-view-starter">{n.drawItem(s(), 1)}</div>}</Show>
              <Show when={said(t()).length > 0} fallback={<p class="thread-view-empty">No one has said anything in this thread yet.</p>}>
                <ol class="items" data-depth="0">
                  <For each={said(t())}>{(m) => <li>{n.drawItem(m, 0)}</li>}</For>
                </ol>
              </Show>
            </div>
            <Show when={isArchived(t(), Date.now())}>
              <p class="thread-view-note">This thread is archived. Sending a message will unarchive it.</p>
            </Show>
            <Writer commands={n.editor} label={o.label.replace("{name}", nameOf(t()))} value={text()} onChange={setText} onSend={send} enter="submit" submit="Send" suggest={n.suggest} />
            <Failed reason={writing.failed()} />
          </>
        )}
      </Show>
    </aside>
  );
}
