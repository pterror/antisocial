/** Reposting and quoting an item into your own posts, and drawing what an item reposts. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { useMenu } from "../../menu.ts";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { textOf, type Thing } from "../../things.ts";
import { Closed, owner, Show } from "../../common.tsx";
import { get, type Obj } from "../options.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { useRead } from "../read.ts";
import { Writer } from "../writer.tsx";
import { sendDraft } from "../draft.ts";
import type { Drafts } from "../writer.tsx";

export interface RepostOptions {
  quote: boolean;
}

export const decodeRepost = (o: Obj): RepostOptions => ({ quote: get.bool(o, "quote", true) });

export interface RepostNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  editor: EditorCommands;
  /** The viewer's own posts, where reposts go. */
  posts: () => string | null;
  drawItem: (item: Thing, depth: number) => JSX.Element;
}

export function repost(o: RepostOptions, n: RepostNeeds) {
  return {
    item: [
      { region: "foot" as const, draw: (item: Thing) => <Repost o={o} n={n} item={item} /> },
      { region: "body" as const, draw: (item: Thing, depth: number) => <Reposted n={n} item={item} depth={depth} /> },
    ],
  };
}

function Repost(props: { o: RepostOptions; n: RepostNeeds; item: Thing }) {
  const { n, item } = props;
  const menu = useMenu<HTMLButtonElement, HTMLSpanElement>();
  const [quoting, setQuoting] = useState(false);
  const [text, setText] = useState("");
  const posts = n.posts();
  if (posts === null) return null;
  const repost = (quote: string) => n.act(say(posts, quote, { openTo: posts, writers: [`read@${posts}`], relations: [{ rel: "reposts", to: item.id }] }));
  const send = async (d: Drafts | null) => {
    menu.set(false);
    setQuoting(false);
    if (d === null) await repost("");
    else await sendDraft(d.text, repost);
  };
  const count = item.refs?.reposts ?? 0;
  return (
    <span class="repost">
      <button ref={menu.button} type="button" class="repost-open" aria-haspopup="menu" aria-expanded={menu.open} aria-label="Repost" onClick={menu.toggle}>
        <span class="repost-count">{count > 0 ? count : ""}</span>
      </button>
      <span ref={menu.panel} class="repost-menu" popover="manual" role="menu" tabIndex={-1}>
        {menu.open && (
          <>
            <button type="button" role="menuitem" onClick={() => void send(null)}>
              Repost
            </button>
            {props.o.quote && (
              <button type="button" role="menuitem" onClick={() => { setQuoting(true); menu.set(false); }}>
                Quote
              </button>
            )}
          </>
        )}
      </span>
      {quoting && <Writer commands={n.editor} label="Add a comment" value={text} onChange={setText} onSend={(d) => void send(d)} enter="newline" submit="Quote" autofocus />}
    </span>
  );
}

/** What an item reposts, drawn inside it. A repost with no words of its own is drawn as what it reposts. */
function Reposted(props: { n: RepostNeeds; item: Thing; depth: number }) {
  const of = props.item.relations?.find((r) => r.rel === "reposts")?.to.id;
  const t = useRead(props.n.changes, props.n.thing, of === undefined ? null : [of, 2]);
  if (of === undefined || props.depth > 1) return null;
  return (
    <div class="quoted" data-bare={textOf(props.item) === "" ? "" : undefined}>
      {textOf(props.item) === "" && <p class="reposted-by">{owner(props.item).name} reposted</p>}
      <Show load={t}>{(q) => (q.held ? props.n.drawItem(q, props.depth + 1) : <Closed what="post" />)}</Show>
    </div>
  );
}
