/** Who marked an item, by value: the people behind each reaction. */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { roving } from "../../roving.ts";
import { Avatar, Ready } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { createRead } from "../read.ts";
import { Modal } from "../surface.tsx";

export interface WhoReactedNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Each author who marked `item` with `prop`, once, with their value. */
  markers: (item: string, prop: string) => Promise<{ id: string; name: string; value: string; avatar?: Picture }[]>;
  /** The item and prop asked about, if this surface is open. */
  open: () => { item: string; prop: string } | null;
  close: () => void;
  person: (id: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function whoReacted(_o: unknown, n: WhoReactedNeeds) {
  return { draw: () => <WhoReacted n={n} /> };
}

function WhoReacted(props: { n: WhoReactedNeeds }) {
  const { n } = props;
  return (
    <Show when={n.open()} keyed>
      {(open) => <Opened n={n} item={open.item} prop={open.prop} />}
    </Show>
  );
}

function Opened(props: { n: WhoReactedNeeds; item: string; prop: string }) {
  const { n } = props;
  const list = createRead(n.changes, n.markers, () => [props.item, props.prop]);
  const [tab, setTab] = createSignal<string | null>(null);
  return (
    <Modal label="Reactions" class="who-reacted" onClose={n.close}>
      <Ready load={list()}>
        {(all) => {
          const values = () => [...new Set(all.map((m) => m.value))];
          const current = () => {
            const t = tab();
            return t !== null && values().includes(t) ? t : (values()[0] ?? null);
          };
          return (
            <div class="who-reacted-body">
              <ul class="who-reacted-tabs" role="tablist" aria-label="Reactions" aria-orientation="vertical" ref={(el) => { onCleanup(roving(el, { items: '[role="tab"]', orientation: "vertical", select: true })); }}>
                <For each={values()}>
                  {(v) => (
                    <li role="none">
                      <button type="button" role="tab" id={`who-reacted-tab-${String(values().indexOf(v))}`} aria-controls="who-reacted-panel" aria-selected={v === current()} onClick={() => { setTab(v); }}>
                        <span class="who-reacted-value">{v}</span> <span class="who-reacted-count">{all.filter((m) => m.value === v).length}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <div class="who-reacted-people" id="who-reacted-panel" role="tabpanel" aria-labelledby={`who-reacted-tab-${String(values().indexOf(current() ?? ""))}`}>
              <ul class="who-reacted-list">
                <For each={all.filter((m) => m.value === current())}>
                  {(m) => (
                    <li>
                      <button type="button" class="who-reacted-person" onClick={() => { n.person(m.id); }}>
                        <Avatar id={m.id} name={m.name} size={32} src={n.avatarOf(m)} />
                        <span>{m.name}</span>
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
