/** Who reacted to an item: the people behind each emoji. */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar, Ready } from "../../public/common.tsx";
import type { CustomEmoji } from "../../public/emoji/emoji.ts";
import { roving } from "../../public/roving.ts";
import { Value } from "../../public/space/picker.tsx";
import type { Loaded } from "../../public/space/read.ts";
import { Modal } from "../../public/space/surface.tsx";
import type { Shown } from "../people.ts";

export interface Reacted {
  person: Key;
  emoji: string;
}

export interface WhoReactedNeeds {
  /** The item asked about, if this is open. */
  open: () => Key | null;
  close: () => void;
  /** Everybody who reacted to it, once for each emoji of theirs. */
  reacted: (item: Key) => () => Loaded<() => readonly Reacted[]>;
  who: (id: Key) => Shown;
  person: (id: Key) => void;
  /** The space's own emoji. */
  custom: () => readonly CustomEmoji[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function whoReacted(_o: unknown, n: WhoReactedNeeds) {
  return { draw: () => <Show when={n.open()} keyed>{(item) => <Opened n={n} item={item} />}</Show> };
}

function Opened(props: { n: WhoReactedNeeds; item: Key }) {
  const { n } = props;
  const list = n.reacted(props.item);
  const [tab, setTab] = createSignal<string | null>(null);
  return (
    <Modal label="Reactions" class="who-reacted" onClose={n.close}>
      <Ready load={list()}>
        {(all) => {
          const values = () => [...new Set(all().map((m) => m.emoji))];
          const current = () => {
            const t = tab();
            return t !== null && values().includes(t) ? t : (values()[0] ?? null);
          };
          return (
            <div class="who-reacted-body">
              <ul class="who-reacted-tabs" role="tablist" aria-label="Reactions" aria-orientation="vertical" ref={(el) => { onCleanup(roving(el, { items: '[role="tab"]', orientation: "vertical", select: true })); }}>
                <For each={values()}>
                  {(v, i) => (
                    <li role="none">
                      <button type="button" role="tab" id={`who-reacted-tab-${String(i())}`} aria-controls="who-reacted-panel" aria-selected={v === current()} onClick={() => { setTab(v); }}>
                        <span class="who-reacted-value"><Value v={v} custom={n.custom()} /></span> <span class="who-reacted-count">{all().filter((m) => m.emoji === v).length}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <div class="who-reacted-people" id="who-reacted-panel" role="tabpanel" aria-labelledby={`who-reacted-tab-${String(values().indexOf(current() ?? ""))}`}>
                <ul class="who-reacted-list">
                  <For each={all().filter((m) => m.emoji === current())}>
                    {(m) => (
                      <li>
                        <button type="button" class="who-reacted-person" onClick={() => { n.person(m.person); }}>
                          <Avatar id={m.person} name={n.who(m.person).name} size={32} src={n.who(m.person).picture} />
                          <span>{n.who(m.person).name}</span>
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              </div>
              <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
                {n.icon("close")}
              </button>
            </div>
          );
        }}
      </Ready>
    </Modal>
  );
}
