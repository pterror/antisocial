/** Replies in an item: counted, nested in place, or opened beside the list. */
import { createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { Ready } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { sorted } from "../order.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { createRead } from "../read.ts";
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
  /** Draw the count's icon. */
  icon: boolean;
  /** What a count says in place of its number, `{count}` the number ("View all {count} comments"); "" for nothing beside the icon; null for the number. With no icon, nothing is drawn while there are no replies. */
  label: string | null;
  /** What it says for one reply, where that differs ("View 1 comment"). */
  one: string | null;
}

export const threadOptions = options({
  show: opt.choice(["count", "nested", "panel"] as const, "count"),
  depth: opt.int(1),
  words: opt.bool(false),
  reply: opt.bool(true),
  icon: opt.bool(true),
  label: opt.textOrNone(),
  one: opt.textOrNone(),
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
  /** Opens an item on its own over the page, where the space opens items so; null to follow its link. */
  open?: ((item: string) => void) | null;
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
  const replies = () => sorted(messages(item), n.replyOrder);
  const [open, setOpen] = createSignal(true);
  const [replying, setReplying] = createSignal(false);
  const count = () => replies().length;
  return (
    <Switch fallback={<Nested o={o} n={n} item={item} depth={depth} replies={replies()} open={open()} setOpen={setOpen} replying={replying()} setReplying={setReplying} />}>
      <Match when={o.show === "count" && n.focus() === null}>
        <Show when={o.icon || count() > 0}>
          <a
            class="thread-link"
            href={n.linkTo(item.id)}
            aria-label={o.words || (o.label !== null && o.label !== "") ? undefined : `${String(count())} replies`}
            data-words={o.words || o.label !== null ? "" : undefined}
            onClick={(e) => {
              const open = n.open ?? null;
              if (open === null || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              open(item.id);
            }}
          >
            <Show when={o.icon}>{n.icon("comment")}</Show>
            <span class="thread-count">{countText(o, count())}</span>
          </a>
        </Show>
      </Match>
      <Match when={o.show === "panel"}>
        <Show when={!(depth > 0 || count() === 0 || n.panel.get() === item.id)}>
          <button type="button" class="thread-link" data-thread={item.id} data-count={count()} aria-label={count() === 0 ? "Reply in thread" : undefined} onClick={() => { n.panel.set(item.id); }}>
            <span class="thread-count">{count() > 0 ? `${String(count())} ${count() === 1 ? "reply" : "replies"}` : ""}</span>
          </button>
        </Show>
      </Match>
    </Switch>
  );
}

function countText(o: ThreadOptions, count: number): string {
  if (o.label !== null) return (count === 1 && o.one !== null ? o.one : o.label).replace("{count}", String(count));
  if (o.words) return `${String(count)} ${count === 1 ? "comment" : "comments"}`;
  return count > 0 ? String(count) : "";
}

/** The item replied to has its field open; replies deeper down open theirs on asking. */
function Nested(props: { o: ThreadOptions; n: ThreadNeeds; item: Thing; depth: number; replies: Thing[]; open: boolean; setOpen: (v: boolean) => void; replying: boolean; setReplying: (v: boolean) => void }) {
  const { o, n, item, depth } = props;
  return (
    <div role="group" class="replies" aria-label="Replies">
      <Show when={depth > 0 && props.replies.length > 0}>
        <button type="button" class="replies-toggle" aria-expanded={props.open} aria-label={props.open ? "Collapse" : "Expand"} onClick={() => { props.setOpen(!props.open); }} />
      </Show>
      <Show when={depth > 0 && depth < o.depth}>
        <button type="button" class="reply-open" aria-expanded={props.replying} onClick={() => { props.setReplying(!props.replying); }}>
          Reply
        </button>
      </Show>
      <Show when={((depth === 0 && o.reply) || props.replying) && depth < o.depth}>
        <ReplyBox n={n} on={item.id} openTo={openTo(n.space())} onDone={() => { props.setReplying(false); }} autofocus={depth > 0} />
      </Show>
      <Show when={props.open && depth < o.depth && props.replies.length > 0}>
        <ol class="items" data-depth={depth + 1}>
          <For each={props.replies}>
            {(c) => (
              <li>
                <ReplyLoader n={n} id={c.id} depth={depth + 1} />
              </li>
            )}
          </For>
        </ol>
      </Show>
    </div>
  );
}

/** Each reply loads its own replies, so a deep thread costs what's open on screen. */
function ReplyLoader(props: { n: ThreadNeeds; id: string; depth: number }) {
  const t = createRead(props.n.changes, props.n.thing, () => [props.id, 2]);
  return (
    <Ready load={t()}>
      {(c) => (
        <Show when={c.held}>
          {props.n.drawItem(c, props.depth)}
        </Show>
      )}
    </Ready>
  );
}

function ReplyBox(props: { n: ThreadNeeds; on: string; openTo: string | null; onDone: () => void; autofocus: boolean }) {
  const [text, setText] = createSignal("");
  const replying = useFailure();
  const send = async (d: Drafts) => {
    if (text().trim() === "") return;
    const to = props.openTo;
    if (await sendDraft(d.text, (body) => replying.attempt(props.n.act(say(props.on, body.trim(), to === null ? {} : { openTo: to }))))) props.onDone();
  };
  return (
    <>
      <Writer commands={props.n.editor} label="Reply" value={text()} onChange={setText} onSend={(d) => void send(d)} enter={props.n.enter} submit="Reply" autofocus={props.autofocus} />
      <Failed reason={replying.failed()} />
    </>
  );
}
