/** Passing an item on to those who follow the viewer, as it is or with words of their own over it. */
import { createSignal, Show, type JSX } from "solid-js";
import type { Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { sendDraft } from "../../public/space/draft.ts";
import { opt, options } from "../../public/space/options.ts";
import { Writer, type Drafts } from "../../public/space/writer.tsx";
import type { EditorCommands, Suggest } from "../../public/text/editor.tsx";
import { count } from "../item.ts";

export const repostOptions = options({
  /** Whether it can be passed on with words over it. */
  quote: opt.bool(true),
});

export type RepostOptions = ReturnType<typeof repostOptions.decode>;

export interface RepostNeeds {
  /** Whether the viewer passed it on. */
  on: (row: Row) => boolean;
  repost: (row: Row, yes: boolean) => Promise<Answered>;
  quote: (row: Row, text: string) => Promise<Answered>;
  editor: EditorCommands;
  suggest: readonly Suggest[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function repost(o: RepostOptions, n: RepostNeeds) {
  return { item: (row: Row) => <Repost o={o} n={n} row={row} /> };
}

function Repost(props: { o: RepostOptions; n: RepostNeeds; row: Row }) {
  const { n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLSpanElement>();
  const [quoting, setQuoting] = createSignal(false);
  const [text, setText] = createSignal("");
  const reposting = useFailure();
  const on = () => n.on(props.row);
  const toggle = () => {
    menu.set(false);
    void reposting.attempt(n.repost(props.row, !on()));
  };
  const send = async (d: Drafts) => {
    if (await sendDraft(d.text, (words) => reposting.attempt(n.quote(props.row, words.trim())))) setQuoting(false);
  };
  const total = () => count(props.row.item, "repost") + count(props.row.item, "refers quote");
  return (
    <span class="repost">
      <button ref={menu.button} type="button" class="repost-open" aria-haspopup="menu" aria-expanded={menu.open()} data-on={on() ? "" : undefined} aria-label={total() === 0 ? "Repost" : `${String(total())} ${total() === 1 ? "repost" : "reposts"}. Repost`} onClick={() => { menu.toggle(); }}>
        {n.icon("repost")}
        <span class="repost-count">{total() > 0 ? total() : ""}</span>
      </button>
      <span ref={menu.panel} class="repost-menu" popover="manual" role="menu" aria-label="Repost" tabIndex={-1}>
        <Show when={menu.open()}>
          <button type="button" role="menuitem" onClick={toggle}>
            {on() ? "Undo repost" : "Repost"}
          </button>
          <Show when={props.o.quote}>
            <button type="button" role="menuitem" onClick={() => { setQuoting(true); menu.set(false); }}>
              Quote
            </button>
          </Show>
        </Show>
      </span>
      <Show when={quoting()}>
        <Writer commands={n.editor} label="Add a comment" value={text()} onChange={setText} onSend={(d) => void send(d)} enter="newline" submit="Quote" suggest={n.suggest} autofocus />
      </Show>
      <Failed reason={reposting.failed()} />
    </span>
  );
}
