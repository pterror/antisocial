/** "Remove people", beside "Invite people" in a server's menu: the space's other members, each of whom can be removed (a kick, not a ban). */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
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
  return { draw: () => (n.isOpen() ? <RemovePeople n={n} /> : null) };
}

function RemovePeople(props: { n: RemovePeopleNeeds }) {
  const { n } = props;
  const [said, setSaid] = useState<{ who: string; text: string } | null>(null);
  const removing = useFailure();
  const members = n.members();
  const [tried, setTried] = useState<string | null>(null);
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
        {members.length === 0 && <p class="empty">Nobody else is a member.</p>}
        <ul class="remove-people-list">
          {members.map((m) => (
            <li key={m.id} data-member={m.name}>
              <span>{m.name}</span>
              <button type="button" onClick={() => { remove(m); }}>
                Remove
              </button>
              {tried === m.id && <Failed reason={removing.failed} />}
            </li>
          ))}
        </ul>
        {said !== null && (
          <p class="remove-people-note" role="status" data-said-for={said.who}>
            {said.text}
          </p>
        )}
        <button type="button" class="close" aria-label="Close" onClick={n.close}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}
