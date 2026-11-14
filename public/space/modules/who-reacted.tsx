/** Who marked an item, by value: the people behind each reaction. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { Avatar, Show } from "../../common.tsx";
import { useRead } from "../read.ts";
import { Modal } from "../surface.tsx";

export interface WhoReactedNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Each author who marked `item` with `prop`, once, with their value. */
  markers: (item: string, prop: string) => Promise<{ id: string; name: string; value: string }[]>;
  /** The item and prop asked about, if this surface is open. */
  open: () => { item: string; prop: string } | null;
  close: () => void;
  person: (id: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function whoReacted(_o: unknown, n: WhoReactedNeeds) {
  return { draw: () => <WhoReacted n={n} /> };
}

function WhoReacted(props: { n: WhoReactedNeeds }) {
  const { n } = props;
  const open = n.open();
  const list = useRead(n.changes, n.markers, open === null ? null : [open.item, open.prop]);
  const [tab, setTab] = useState<string | null>(null);
  if (open === null) return null;
  return (
    <Modal label="Reactions" class="who-reacted" onClose={n.close}>
      <Show load={list}>
        {(all) => {
          const values = [...new Set(all.map((m) => m.value))];
          const current = tab !== null && values.includes(tab) ? tab : (values[0] ?? null);
          return (
            <div class="who-reacted-body">
              <ul class="who-reacted-tabs" role="tablist" aria-label="Reactions">
                {values.map((v) => (
                  <li key={v}>
                    <button type="button" role="tab" aria-selected={v === current} onClick={() => { setTab(v); }}>
                      <span class="who-reacted-value">{v}</span> <span class="who-reacted-count">{all.filter((m) => m.value === v).length}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <ul class="who-reacted-people" role="tabpanel">
                {all
                  .filter((m) => m.value === current)
                  .map((m) => (
                    <li key={m.id}>
                      <button type="button" class="who-reacted-person" onClick={() => { n.person(m.id); }}>
                        <Avatar id={m.id} name={m.name} size={32} />
                        <span>{m.name}</span>
                      </button>
                    </li>
                  ))}
              </ul>
              <button type="button" class="close" aria-label="Close" onClick={n.close}>
                {n.icon("close")}
              </button>
            </div>
          );
        }}
      </Show>
    </Modal>
  );
}
