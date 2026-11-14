/** Reposting an item into your own posts (an inclusion of it there: see `inclusion` in things.ts), and quoting it (a post of your own that quotes it). */
import { createSignal, Show, type JSX } from "solid-js";
import { createMenu } from "../../menu.ts";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { Writer } from "../writer.tsx";
import { sendDraft } from "../draft.ts";
import { Failed, useFailure } from "../../failure.tsx";
import type { Drafts } from "../writer.tsx";

export interface RepostOptions {
  quote: boolean;
}

export const repostOptions = options({
  quote: opt.bool(true),
});

export const decodeRepost = (o: Obj): RepostOptions => repostOptions.decode(o);

export interface RepostNeeds {
  act: (action: Action) => Promise<Outcome>;
  editor: EditorCommands;
  /** The viewer's own posts, where reposts go. */
  posts: () => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function repost(o: RepostOptions, n: RepostNeeds) {
  return { item: (item: Thing) => <Repost o={o} n={n} item={item} /> };
}

function Repost(props: { o: RepostOptions; n: RepostNeeds; item: Thing }) {
  return <Show when={props.n.posts()} keyed>{(posts) => <Reposting o={props.o} n={props.n} item={props.item} posts={posts} />}</Show>;
}

function Reposting(props: { o: RepostOptions; n: RepostNeeds; item: Thing; posts: string }) {
  const { n, item, posts } = props;
  const menu = createMenu<HTMLButtonElement, HTMLSpanElement>();
  const [quoting, setQuoting] = createSignal(false);
  const [text, setText] = createSignal("");
  const reposting = useFailure();
  const repost = (quote: string) => reposting.attempt(n.act(say(posts, quote, { openTo: posts, writers: [`read@${posts}`], relations: [{ rel: quote === "" ? "includes" : "reposts", to: item.id }] })));
  const send = async (d: Drafts | null) => {
    menu.set(false);
    if (d === null) await repost("");
    else if (await sendDraft(d.text, repost)) setQuoting(false);
  };
  const count = () => (item.refs?.reposts ?? 0) + (item.refs?.includes ?? 0);
  return (
    <span class="repost">
      <button ref={menu.button} type="button" class="repost-open" aria-haspopup="menu" aria-expanded={menu.open()} aria-label={count() === 0 ? "Repost" : `${String(count())} ${count() === 1 ? "repost" : "reposts"}. Repost`} onClick={() => { menu.toggle(); }}>
        {n.icon("repost")}
        <span class="repost-count">{count() > 0 ? count() : ""}</span>
      </button>
      <span ref={menu.panel} class="repost-menu" popover="manual" role="menu" aria-label="Repost" tabIndex={-1}>
        <Show when={menu.open()}>
          <button type="button" role="menuitem" onClick={() => void send(null)}>
            Repost
          </button>
          <Show when={props.o.quote}>
            <button type="button" role="menuitem" onClick={() => { setQuoting(true); menu.set(false); }}>
              Quote
            </button>
          </Show>
        </Show>
      </span>
      <Show when={quoting()}>
        <Writer commands={n.editor} label="Add a comment" value={text()} onChange={setText} onSend={(d) => void send(d)} enter="newline" submit="Quote" autofocus />
      </Show>
      <Failed reason={reposting.failed()} />
    </span>
  );
}
