/** The tools on a message under the pointer: react, reply, start a thread. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { mine, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { ReactionPicker } from "../picker.tsx";

export interface ItemToolsOptions {
  reply: boolean;
  react: boolean;
  thread: boolean;
}

export const itemToolsOptions = options({
  reply: opt.bool(true),
  react: opt.bool(true),
  thread: opt.bool(false),
});

export const decodeItemTools = (o: Obj): ItemToolsOptions => itemToolsOptions.decode(o);

export interface ItemToolsNeeds {
  /** Reacting to an item, if the space offers it: the values and the prop they mark. */
  reacting: { values: readonly (string | number)[]; prop: string; toggle: (item: Thing, v: string | number) => void } | null;
  /** Answering an item with the next message sent. */
  reply: ((item: string) => void) | null;
  /** Opening an item's thread beside the list. */
  thread: ((item: string) => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function itemTools(o: ItemToolsOptions, n: ItemToolsNeeds) {
  return { item: (item: Thing, depth: number) => (depth > 0 ? null : <Tools o={o} n={n} item={item} />) };
}

function Tools(props: { o: ItemToolsOptions; n: ItemToolsNeeds; item: Thing }) {
  const { o, n, item } = props;
  const [picking, setPicking] = useState(false);
  const r = n.reacting;
  return (
    <menu class="message-tools" aria-label="Message actions" data-open={picking ? "" : undefined}>
      {o.react && r !== null && (
        <>
          {r.values.slice(0, 3).map((v) => (
            <li key={v}>
              <button type="button" class="item-tool" data-tool="quick-react" aria-label={`React ${String(v)}`} onClick={() => { r.toggle(item, v); }}>
                {v}
              </button>
            </li>
          ))}
          <li class="item-tool-anchor">
            <button type="button" class="item-tool" data-tool="react" aria-expanded={picking} onClick={() => { setPicking(!picking); }}>
              {n.icon("emoji", "Add reaction")}
            </button>
            {picking && <ReactionPicker values={r.values} mine={mine(item, r.prop)} onPick={(v) => { setPicking(false); r.toggle(item, v); }} />}
          </li>
        </>
      )}
      {o.reply && n.reply !== null && (
        <li>
          <button type="button" class="item-tool" data-tool="reply" onClick={() => { n.reply?.(item.id); }}>
            {n.icon("reply", "Reply")}
          </button>
        </li>
      )}
      {o.thread && n.thread !== null && (
        <li>
          <button type="button" class="item-tool" data-tool="thread" onClick={() => { n.thread?.(item.id); }}>
            {n.icon("threads", "Create thread")}
          </button>
        </li>
      )}
    </menu>
  );
}
