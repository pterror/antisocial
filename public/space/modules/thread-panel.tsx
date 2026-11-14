/** An item's replies beside the list, with their own writing: a thread opened from a message. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Show } from "../../common.tsx";
import type { EditorCommands } from "../../text/editor.tsx";
import { useRead } from "../read.ts";
import { Writer } from "../writer.tsx";
import { sendDraft } from "../draft.ts";
import { Failed, useFailure } from "../../failure.tsx";
import type { Drafts } from "../writer.tsx";

export const threadPanelCommands = [{ id: "panel.close", label: "Close panel", category: "General", keys: ["Escape"], typing: true, paletteHidden: true }] as const;

export interface ThreadPanelNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  provide: Provide;
  editor: EditorCommands;
  space: () => Thing;
  /** The item whose replies are open. */
  panel: { get: () => string | null; set: (item: string | null) => void };
  drawItem: (item: Thing, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadPanel(_o: unknown, n: ThreadPanelNeeds) {
  return { draw: () => <ThreadPanel n={n} /> };
}

function ThreadPanel(props: { n: ThreadPanelNeeds }) {
  const { n } = props;
  const panel = n.panel.get();
  const t = useRead(n.changes, n.thing, panel === null ? null : [panel, 2]);
  const [text, setText] = useState("");
  const replying = useFailure();
  useCommand(n.provide, "panel.close", () => { n.panel.set(null); }, () => n.panel.get() !== null);
  if (panel === null) return null;
  const space = n.space();
  const to = space.typed?.kind === "place" ? space.id : null;
  const send = async (on: string, d: Drafts) => {
    if (text.trim() === "") return;
    await sendDraft(d.text, (body) => replying.attempt(n.act(say(on, body.trim(), to === null ? {} : { openTo: to }))));
  };
  return (
    <aside class="thread-panel" aria-label="Thread" data-surface="panel">
      <header class="thread-panel-head">
        <h2>Thread</h2>
        <button type="button" class="close" aria-label="Close thread" onClick={() => { n.panel.set(null); }}>
          {n.icon("close")}
        </button>
      </header>
      <Show load={t}>
        {(root) => (
          <>
            {n.drawItem(root, 1)}
            <ol class="items" data-depth="1">
              {messages(root).map((m) => (
                <li key={m.id}>{n.drawItem(m, 1)}</li>
              ))}
            </ol>
            <Writer commands={n.editor} label="Reply…" value={text} onChange={setText} onSend={(d) => void send(root.id, d)} enter="submit" submit="Send" />
            <Failed reason={replying.failed} />
          </>
        )}
      </Show>
    </aside>
  );
}
