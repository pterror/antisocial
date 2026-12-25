/** The tools on a message under the pointer: react, reply, start a thread. */
import { For, onCleanup, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import type { CustomEmoji } from "../../public/emoji/emoji.ts";
import { createMenu } from "../../public/menu.ts";
import { roving } from "../../public/roving.ts";
import { opt, options } from "../../public/space/options.ts";
import { ReactionPicker, Value } from "../../public/space/picker.tsx";
import { mine } from "../item.ts";

export const itemToolsOptions = options({
  reply: opt.bool(true),
  react: opt.bool(true),
  thread: opt.bool(false),
});

export type ItemToolsOptions = ReturnType<typeof itemToolsOptions.decode>;

export interface ItemToolsNeeds {
  /** Reacting to an item, if there's more than one way to: the values offered first, and whether any emoji may be chosen beyond them. */
  reacting: { values: readonly string[]; any: boolean; toggle: (row: Row, v: string) => void } | null;
  /** The space's own emoji, for the picker. */
  custom: () => readonly CustomEmoji[];
  /** Answering an item with the next message sent. */
  reply: ((item: Key) => void) | null;
  /** Starting a thread from an item, or opening the one it has. */
  thread: ((item: Key) => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function itemTools(o: ItemToolsOptions, n: ItemToolsNeeds) {
  return { item: (row: Row, depth: number) => (depth > 0 ? null : <Tools o={o} n={n} row={row} />) };
}

/** How many of the values are buttons of their own. */
const QUICK = 3;

function Tools(props: { o: ItemToolsOptions; n: ItemToolsNeeds; row: Row }) {
  const { o, n } = props;
  const picker = createMenu<HTMLButtonElement, HTMLDivElement>();
  const { reply, thread, reacting: r } = n;
  const chosen = () => { const e = mine(props.row.item, "reaction")[0]?.emoji; return typeof e === "string" ? e : null; };
  return (
    <menu class="message-tools" role="toolbar" aria-label="Message actions" ref={(el) => { onCleanup(roving(el, { items: ".item-tool", orientation: "horizontal" })); }} data-open={picker.open() ? "" : undefined}>
      {o.react && r !== null && (
        <>
          <For each={r.values.slice(0, QUICK)}>
            {(v) => (
              <li role="none">
                <button type="button" class="item-tool" data-tool="quick-react" aria-label={`React ${v}`} onClick={() => { r.toggle(props.row, v); }}>
                  <Value v={v} custom={n.custom()} />
                </button>
              </li>
            )}
          </For>
          <li role="none" class="item-tool-anchor">
            <button ref={picker.button} type="button" class="item-tool" data-tool="react" aria-haspopup="dialog" aria-expanded={picker.open()} onClick={() => { picker.toggle(); }}>
              {n.icon("emoji", "Add reaction")}
            </button>
            <ReactionPicker panel={picker.panel} open={picker.open()} values={r.values} any={r.any} custom={n.custom()} mine={chosen()} onPick={(v) => { picker.set(false); r.toggle(props.row, String(v)); }} />
          </li>
        </>
      )}
      <Show when={o.reply && reply !== null}>
        <li role="none">
          <button type="button" class="item-tool" data-tool="reply" onClick={() => { reply?.(props.row.thing); }}>
            {n.icon("reply", "Reply")}
          </button>
        </li>
      </Show>
      <Show when={o.thread && thread !== null}>
        <li role="none">
          <button type="button" class="item-tool" data-tool="thread" onClick={() => { thread?.(props.row.thing); }}>
            {n.icon("threads", "Create thread")}
          </button>
        </li>
      </Show>
    </menu>
  );
}
