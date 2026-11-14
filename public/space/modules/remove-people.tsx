/** "Remove people", beside "Invite people" in a server's menu: the space's other members, each of whom can be removed (a kick, not a ban). */
import { createSignal, For, Show, type JSX } from "solid-js";
import { Modal } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";

export interface RemovePeopleNeeds {
  /** Those holding membership in the space, the viewer left out. */
  members: () => { id: string; name: string }[];
  /** Takes a member's membership away; the core decides whether the viewer may, and its reason comes back. `kept`: roles they still hold. */
  remove: (member: string) => Promise<{ ok: true; kept: string[] } | { ok: false; reason: string }>;
  name: () => string;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function removePeople(_o: unknown, n: RemovePeopleNeeds) {
  return {
    draw: () => (
      <Show when={n.isOpen()}>
        <RemovePeople n={n} />
      </Show>
    ),
  };
}

function RemovePeople(props: { n: RemovePeopleNeeds }) {
  const { n } = props;
  const [said, setSaid] = createSignal<{ who: string; text: string } | null>(null);
  const removing = useFailure();
  const [tried, setTried] = createSignal<string | null>(null);
  const remove = (m: { id: string; name: string }) => {
    setTried(m.id);
    setSaid({ who: m.id, text: "Removing…" });
    void removing.attempt(n.remove(m.id)).then((r) => {
      setSaid(r.ok ? { who: m.id, text: r.kept.length === 0 ? `Removed ${m.name}. A new invite lets them back.` : `Removed ${m.name} as a member; they still hold ${r.kept.join(", ")} here.` } : null);
    });
  };
  return (
    <Modal label={`Remove people from ${n.name()}`} class="remove-people-dialog" onClose={n.close}>
      <div class="remove-people-body">
        <h2>Remove people from {n.name()}</h2>
        <Show when={n.members().length === 0}>
          <p class="empty">Nobody else is a member.</p>
        </Show>
        <ul class="remove-people-list">
          <For each={n.members()}>
            {(m) => (
              <li data-member={m.name}>
                <span>{m.name}</span>
                <button type="button" onClick={() => { remove(m); }}>
                  Remove
                </button>
                <Show when={tried() === m.id}>
                  <Failed reason={removing.failed()} />
                </Show>
              </li>
            )}
          </For>
        </ul>
        <Show when={said()}>
          {(s) => (
            <p class="remove-people-note" role="status" data-said-for={s().who}>
              {s().text}
            </p>
          )}
        </Show>
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}
