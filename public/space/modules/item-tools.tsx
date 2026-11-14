/** The tools on a message under the pointer: react, reply, start a thread. */
import { For, onCleanup, Show, type JSX } from "solid-js";
import { createMenu } from "../../menu.ts";
import { roving } from "../../roving.ts";
import { mine, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { ReactionPicker, Value } from "../picker.tsx";
import type { CustomEmoji } from "../../emoji/emoji.ts";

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
  reacting: { values: readonly (string | number)[]; any: boolean; prop: string; toggle: (item: Thing, v: string | number) => void } | null;
  /** The space's own emoji, for the picker. */
  custom: () => readonly CustomEmoji[];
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
  const picker = createMenu<HTMLButtonElement, HTMLDivElement>();
  const r = n.reacting;
  const { reply, thread } = n;
  return (
    <menu class="message-tools" role="toolbar" aria-label="Message actions" ref={(el) => { onCleanup(roving(el, { items: ".item-tool", orientation: "horizontal" })); }} data-open={picker.open() ? "" : undefined}>
      {o.react && r !== null && (
        <>
          <For each={r.values.slice(0, 3)}>
            {(v) => (
              <li role="none">
                <button type="button" class="item-tool" data-tool="quick-react" aria-label={`React ${String(v)}`} onClick={() => { r.toggle(item, v); }}>
                  <Value v={v} custom={n.custom()} />
                </button>
              </li>
            )}
          </For>
          <li role="none" class="item-tool-anchor">
            <button ref={picker.button} type="button" class="item-tool" data-tool="react" aria-haspopup="dialog" aria-expanded={picker.open()} onClick={() => { picker.toggle(); }}>
              {n.icon("emoji", "Add reaction")}
            </button>
            <ReactionPicker panel={picker.panel} open={picker.open()} values={r.values} any={r.any} custom={n.custom()} mine={mine(item, r.prop)} onPick={(v) => { picker.set(false); r.toggle(item, v); }} />
          </li>
        </>
      )}
      <Show when={o.reply && reply !== null}>
        <li role="none">
          <button type="button" class="item-tool" data-tool="reply" onClick={() => { reply?.(item.id); }}>
            {n.icon("reply", "Reply")}
          </button>
        </li>
      </Show>
      <Show when={o.thread && thread !== null}>
        <li role="none">
          <button type="button" class="item-tool" data-tool="thread" onClick={() => { thread?.(item.id); }}>
            {n.icon("threads", "Create thread")}
          </button>
        </li>
      </Show>
    </menu>
  );
}
