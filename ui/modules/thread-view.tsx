/**
 * The thread open beside the list: its name, the message it's about, what was said in it, and
 * writing in it; a way to open it in full and to close it. A closed ("archived") thread says so over
 * the field, and writing in it opens it again.
 */
import { createEffect, createSignal, For, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Closed } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { sendDraft } from "../../public/space/draft.ts";
import { opt, options } from "../../public/space/options.ts";
import { Writer, type Drafts } from "../../public/space/writer.tsx";
import type { EditorCommands, Suggest } from "../../public/text/editor.tsx";
import { useCommand, type Provide } from "../../public/use-command.ts";
import { called } from "../item.ts";
import type { PlaceList } from "../live.ts";

export const threadViewOptions = options({
  /** The field's words; `{name}` is the thread's name. */
  label: opt.text("Message {name}"),
});

export type ThreadViewOptions = ReturnType<typeof threadViewOptions.decode>;

export const threadViewCommands = [{ id: "thread.close", label: "Close thread", category: "Chat", keys: ["Escape"], typing: true, paletteHidden: true }] as const;

/** A thread as it's open here. */
export interface OpenThread {
  thread: () => Row | null;
  refused: () => boolean;
  /** Whether it's closed: writing in it opens it. */
  closed: () => boolean;
  /** The message it's about, if it's about one. */
  about: () => Row | null;
  said: PlaceList;
}

export interface ThreadViewNeeds {
  /** The thread open beside the list. */
  panel: { get: () => Key | null; set: (thread: Key | null) => void };
  open: (thread: Key) => OpenThread;
  say: (thread: Key, text: string) => Promise<Answered>;
  provide: Provide;
  editor: EditorCommands;
  /** Where the thread is opened in full. */
  linkTo: (thread: Key) => string;
  suggest: readonly Suggest[];
  drawItem: (row: Row, depth: number) => JSX.Element;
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

function Opened(props: { o: ThreadViewOptions; n: ThreadViewNeeds; id: Key }) {
  const { o, n } = props;
  const t = n.open(props.id);
  const name = () => called(t.thread()?.item);
  const [text, setText] = createSignal("");
  const writing = useFailure();
  // All of it is drawn, so all of it is asked for.
  createEffect(() => { if (t.said.ready() && !t.said.whole()) t.said.older(200); });
  const said = () => t.said.rows().filter((r) => r.quiet !== true).toReversed();
  const send = (d: Drafts) => void sendDraft(d.text, (body) => writing.attempt(n.say(props.id, body.trim())));
  const close = () => (
    <button type="button" class="close" aria-label="Close thread" onClick={() => { n.panel.set(null); }}>
      {n.icon("close")}
    </button>
  );
  return (
    <aside class="thread-view" aria-label="Thread" data-surface="panel">
      <Show
        when={t.thread()?.item}
        fallback={
          <Show when={t.refused()} fallback={<div class="loading" aria-hidden="true" />}>
            <header class="thread-view-head">{n.icon("threads")}{close()}</header>
            <Closed what="thread" />
          </Show>
        }
      >
        <header class="thread-view-head">
          {n.icon("threads")}
          <h2 class="thread-view-name">{name()}</h2>
          <Show when={t.closed()}>
            <span class="thread-view-archived">Archived</span>
          </Show>
          <a class="thread-view-full" href={n.linkTo(props.id)} title="Open in full view">
            {n.icon("open-full", "Open in full view")}
          </a>
          {close()}
        </header>
        <div class="thread-view-body">
          <Show when={t.about()}>{(m) => <div class="thread-view-starter">{n.drawItem(m(), 1)}</div>}</Show>
          <Show when={t.said.ready()}>
            <Show when={said().length > 0} fallback={<p class="thread-view-empty">No one has said anything in this thread yet.</p>}>
              <ol class="items" data-depth="0">
                <For each={said()}>{(m) => <li>{n.drawItem(m, 0)}</li>}</For>
              </ol>
            </Show>
          </Show>
        </div>
        <Show when={t.closed()}>
          <p class="thread-view-note">This thread is archived. Sending a message will unarchive it.</p>
        </Show>
        <Writer commands={n.editor} label={o.label.replace("{name}", name())} value={text()} onChange={setText} onSend={send} enter="submit" submit="Send" suggest={n.suggest} />
        <Failed reason={writing.failed()} />
      </Show>
    </aside>
  );
}
