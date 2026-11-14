/** Replies in an item: counted, nested in place, or opened beside the list. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { Show } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { sorted } from "../order.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { useRead } from "../read.ts";
import { Writer } from "../writer.tsx";
import { sendDraft } from "../draft.ts";
import { Failed, useFailure } from "../../failure.tsx";
import type { Drafts } from "../writer.tsx";

export interface ThreadOptions {
  show: "count" | "nested" | "panel";
  /** How deep replies nest before they're only linked. */
  depth: number;
  /** Say the count in words ("12 comments") rather than beside an icon. */
  words: boolean;
  /** Offer a reply field under the item itself (where the space has no composer placed in items for that). */
  reply: boolean;
}

export const threadOptions = options({
  show: opt.choice(["count", "nested", "panel"] as const, "count"),
  depth: opt.int(1),
  words: opt.bool(false),
  reply: opt.bool(true),
});

export const decodeThread = (o: Obj): ThreadOptions => threadOptions.decode(o);


export interface ThreadNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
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
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function thread(o: ThreadOptions, n: ThreadNeeds) {
  return { item: (item: Thing, depth: number) => <Replies o={o} n={n} item={item} depth={depth} /> };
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
      <a class="thread-link" href={n.linkTo(item.id)} aria-label={o.words ? undefined : `${String(replies.length)} replies`} data-words={o.words ? "" : undefined}>
        {n.icon("comment")}
        <span class="thread-count">{o.words ? `${String(replies.length)} ${replies.length === 1 ? "comment" : "comments"}` : replies.length > 0 ? replies.length : ""}</span>
      </a>
    );
  }
  if (o.show === "panel") {
    if (depth > 0 || replies.length === 0 || n.panel.get() === item.id) return null;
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
      {((depth === 0 && o.reply) || replying) && depth < o.depth && <ReplyBox n={n} on={item.id} openTo={openTo(n.space())} onDone={() => { setReplying(false); }} autofocus={depth > 0} />}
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
  const replying = useFailure();
  const send = async (d: Drafts) => {
    if (text.trim() === "") return;
    if (await sendDraft(d.text, (body) => replying.attempt(props.n.act(say(props.on, body.trim(), props.openTo === null ? {} : { openTo: props.openTo }))))) props.onDone();
  };
  return (
    <>
      <Writer commands={props.n.editor} label="Reply" value={text} onChange={setText} onSend={(d) => void send(d)} enter={props.n.enter} submit="Reply" autofocus={props.autofocus} />
      <Failed reason={replying.failed} />
    </>
  );
}

