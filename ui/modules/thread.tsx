/** Replies to an item: counted, with a way to them, or in full under an item opened on its own. */
import { createEffect, createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { sendDraft } from "../../public/space/draft.ts";
import { opt, options } from "../../public/space/options.ts";
import { Writer, type Drafts } from "../../public/space/writer.tsx";
import type { EditorCommands, Suggest } from "../../public/text/editor.tsx";
import { count } from "../item.ts";
import type { PlaceList } from "../live.ts";

export const threadOptions = options({
  /** How deep replies nest before they're only linked. */
  depth: opt.int(1),
  /** Say the count in words ("12 comments") rather than beside an icon. */
  words: opt.bool(false),
  order: opt.choice(["oldest", "top"] as const, "oldest"),
  /** Offer a reply field under the item itself (where the space has no composer placed in items for that). */
  reply: opt.bool(true),
  /** What Enter does while writing a reply. */
  enter: opt.choice(["submit", "newline"] as const, "newline"),
  /** Draw the count's icon. */
  icon: opt.bool(true),
  /** What a count says in place of its number, `{count}` the number ("View all {count} comments"); "" for nothing beside the icon; null for the number. With no icon, nothing is drawn while there are no replies. */
  label: opt.textOrNone(),
  /** What it says for one reply, where that differs ("View 1 comment"). */
  one: opt.textOrNone(),
});

export type ThreadOptions = ReturnType<typeof threadOptions.decode>;

/** The replies under an item opened on its own, and to those. */
export interface Discussion {
  /** Everything said there, whatever it answers. */
  all: PlaceList;
  /** Those that answer one of them, in the order they're shown. */
  to: (item: Key) => readonly Row[];
  reply: (to: Key, text: string) => Promise<Answered>;
}

export interface ThreadNeeds {
  /** Of the item opened on its own, whose replies are drawn in full; null where none is. */
  discussion: () => Discussion | null;
  linkTo: (item: Key) => string;
  /** Opens an item on its own over the page, where the site opens items so; null to follow its link. */
  open: ((item: Key) => void) | null;
  editor: EditorCommands;
  suggest: readonly Suggest[];
  drawItem: (row: Row, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function thread(o: ThreadOptions, n: ThreadNeeds) {
  return {
    item: (row: Row, depth: number) => (
      <Show when={depth < o.depth ? n.discussion() : null} fallback={<Counted o={o} n={n} row={row} />} keyed>
        {(talk) => <Nested o={o} n={n} talk={talk} item={row.thing} depth={depth} />}
      </Show>
    ),
  };
}

function Counted(props: { o: ThreadOptions; n: ThreadNeeds; row: Row }) {
  const { o, n } = props;
  const replies = () => count(props.row.item, "refers reply");
  return (
    <Show when={o.icon || replies() > 0}>
      <a
        class="thread-link"
        href={n.linkTo(props.row.thing)}
        aria-label={o.words || (o.label !== null && o.label !== "") ? undefined : `${String(replies())} replies`}
        data-words={o.words || o.label !== null ? "" : undefined}
        onClick={(e) => {
          if (n.open === null || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          n.open(props.row.thing);
        }}
      >
        <Show when={o.icon}>{n.icon("comment")}</Show>
        <span class="thread-count">{countText(o, replies())}</span>
      </a>
    </Show>
  );
}

function countText(o: ThreadOptions, count: number): string {
  if (o.label !== null) return (count === 1 && o.one !== null ? o.one : o.label).replace("{count}", String(count));
  if (o.words) return `${String(count)} ${count === 1 ? "comment" : "comments"}`;
  return count > 0 ? String(count) : "";
}

/** The item opened has its field open; replies deeper down open theirs on asking. */
function Nested(props: { o: ThreadOptions; n: ThreadNeeds; talk: Discussion; item: Key; depth: number }) {
  const { o, n, talk, depth } = props;
  const [open, setOpen] = createSignal(true);
  const [replying, setReplying] = createSignal(false);
  const replies = () => talk.to(props.item);
  // All of it is drawn, so all of it is asked for.
  if (depth === 0) createEffect(() => { if (talk.all.ready() && !talk.all.whole()) talk.all.older(200); });
  return (
    <div role="group" class="replies" aria-label="Replies">
      <Switch>
        <Match when={depth === 0 && o.reply}>
          <ReplyBox n={n} enter={o.enter} send={(text) => talk.reply(props.item, text)} onDone={() => undefined} autofocus={false} />
        </Match>
        <Match when={depth > 0}>
          <Show when={replies().length > 0}>
            <button type="button" class="replies-toggle" aria-expanded={open()} aria-label={open() ? "Collapse" : "Expand"} onClick={() => { setOpen(!open()); }} />
          </Show>
          <button type="button" class="reply-open" aria-expanded={replying()} onClick={() => { setReplying(!replying()); }}>
            Reply
          </button>
          <Show when={replying()}>
            <ReplyBox n={n} enter={o.enter} send={(text) => talk.reply(props.item, text)} onDone={() => { setReplying(false); }} autofocus />
          </Show>
        </Match>
      </Switch>
      <Show when={open() && replies().length > 0}>
        <ol class="items" data-depth={depth + 1}>
          <For each={replies()}>{(r) => <li>{n.drawItem(r, depth + 1)}</li>}</For>
        </ol>
      </Show>
    </div>
  );
}

function ReplyBox(props: { n: ThreadNeeds; enter: ThreadOptions["enter"]; send: (text: string) => Promise<Answered>; onDone: () => void; autofocus: boolean }) {
  const [text, setText] = createSignal("");
  const replying = useFailure();
  const send = async (d: Drafts) => {
    if (await sendDraft(d.text, (body) => replying.attempt(props.send(body.trim())))) props.onDone();
  };
  return (
    <>
      <Writer commands={props.n.editor} label="Reply" value={text()} onChange={setText} onSend={(d) => void send(d)} enter={props.enter} submit="Reply" suggest={props.n.suggest} autofocus={props.autofocus} />
      <Failed reason={replying.failed()} />
    </>
  );
}
