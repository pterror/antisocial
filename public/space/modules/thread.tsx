/** Replies in an item: counted, nested in place, or opened beside the list. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Show } from "../../common.tsx";
import { get, type Obj } from "../options.ts";
import { sorted } from "../order.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { useRead } from "../read.ts";
import { Writer } from "../writer.tsx";
import { sendDraft } from "../draft.ts";
import type { Drafts } from "../writer.tsx";

export interface ThreadOptions {
  show: "count" | "nested" | "panel";
  /** How deep replies nest before they're only linked. */
  depth: number;
}

export const decodeThread = (o: Obj): ThreadOptions => ({ show: get.oneOf(o, "show", ["count", "nested", "panel"] as const, "count"), depth: get.int(o, "depth", 1) });

export const threadCommands = [{ id: "panel.close", label: "Close panel", category: "General", keys: ["Escape"], typing: true, paletteHidden: true }] as const;

export interface ThreadNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  provide: Provide;
  editor: EditorCommands;
  space: () => Thing;
  focus: () => string | null;
  /** The item whose replies are open beside the list. */
  panel: { get: () => string | null; set: (item: string | null) => void };
  linkTo: (item: string) => string;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  /** What Enter does while writing a reply. */
  enter: "submit" | "newline";
  replyOrder: "oldest" | "top";
}

export function thread(o: ThreadOptions, n: ThreadNeeds) {
  return {
    item: [{ region: "foot" as const, draw: (item: Thing, depth: number) => <Replies o={o} n={n} item={item} depth={depth} /> }],
    space: o.show === "panel" ? [{ region: "aside" as const, draw: () => <ThreadPanel n={n} /> }] : [],
  };
}

/** Replies are opened to the space's writers where the space is a place people write in; elsewhere only to the item's own. */
const openTo = (space: Thing) => (space.typed?.kind === "place" ? space.id : null);

function Replies(props: { o: ThreadOptions; n: ThreadNeeds; item: Thing; depth: number }) {
  const { o, n, item, depth } = props;
  const replies = sorted(messages(item), n.replyOrder);
  const [open, setOpen] = useState(true);
  const [replying, setReplying] = useState(false);
  if (o.show === "count" && n.focus() === null) {
    return (
      <a class="thread-link" href={n.linkTo(item.id)} aria-label={`${String(replies.length)} replies`}>
        <span class="thread-count">{replies.length > 0 ? replies.length : ""}</span>
      </a>
    );
  }
  if (o.show === "panel") {
    if (depth > 0 || n.panel.get() === item.id) return null;
    return (
      <button type="button" class="thread-link" data-thread={item.id} data-count={replies.length} aria-label={replies.length === 0 ? "Reply in thread" : undefined} onClick={() => { n.panel.set(item.id); }}>
        <span class="thread-count">{replies.length > 0 ? `${String(replies.length)} ${replies.length === 1 ? "reply" : "replies"}` : ""}</span>
      </button>
    );
  }
  // The item replied to has its field open; replies deeper down open theirs on asking.
  return (
    <section class="replies" aria-label="Replies">
      {depth > 0 && replies.length > 0 && <button type="button" class="replies-toggle" aria-expanded={open} aria-label={open ? "Collapse" : "Expand"} onClick={() => { setOpen(!open); }} />}
      {depth > 0 && depth < o.depth && (
        <button type="button" class="reply-open" aria-expanded={replying} onClick={() => { setReplying(!replying); }}>
          Reply
        </button>
      )}
      {(depth === 0 || replying) && depth < o.depth && <ReplyBox n={n} on={item.id} openTo={openTo(n.space())} onDone={() => { setReplying(false); }} autofocus={depth > 0} />}
      {open && depth < o.depth && replies.length > 0 && (
        <ol class="items" data-depth={depth + 1}>
          {replies.map((c) => (
            <li key={c.id}>
              <ReplyLoader n={n} id={c.id} depth={depth + 1} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Each reply loads its own replies, so a deep thread costs what's open on screen. */
function ReplyLoader(props: { n: ThreadNeeds; id: string; depth: number }) {
  const t = useRead(props.n.changes, props.n.thing, [props.id, 2]);
  return <Show load={t}>{(c) => (c.held ? props.n.drawItem(c, props.depth) : null)}</Show>;
}

function ReplyBox(props: { n: ThreadNeeds; on: string; openTo: string | null; onDone: () => void; autofocus: boolean }) {
  const [text, setText] = useState("");
  const send = async (d: Drafts) => {
    if (text.trim() === "") return;
    if (await sendDraft(d.text, (body) => props.n.act(say(props.on, body.trim(), props.openTo === null ? {} : { openTo: props.openTo })))) props.onDone();
  };
  return <Writer commands={props.n.editor} label="Reply" value={text} onChange={setText} onSend={(d) => void send(d)} enter={props.n.enter} submit="Reply" autofocus={props.autofocus} />;
}

/** An item's replies beside the list, with their own writing. */
function ThreadPanel(props: { n: ThreadNeeds }) {
  const { n } = props;
  const panel = n.panel.get();
  const t = useRead(n.changes, n.thing, panel === null ? null : [panel, 2]);
  const [text, setText] = useState("");
  useCommand(n.provide, "panel.close", () => { n.panel.set(null); }, () => n.panel.get() !== null);
  if (panel === null) return null;
  const to = openTo(n.space());
  const send = async (on: string, d: Drafts) => {
    if (text.trim() === "") return;
    await sendDraft(d.text, (body) => n.act(say(on, body.trim(), to === null ? {} : { openTo: to })));
  };
  return (
    <aside class="thread-panel" aria-label="Thread">
      <header class="thread-panel-head">
        <h2>Thread</h2>
        <button type="button" class="close" aria-label="Close thread" onClick={() => { n.panel.set(null); }} />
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
          </>
        )}
      </Show>
    </aside>
  );
}
