/** "Invite people", as a chat platform's server menu has it: a link to copy, saying how long it lasts. */
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Modal } from "../surface.tsx";

export interface InviteNeeds {
  /** A new invite link to the space, and how long it lasts in ms; the node refuses those who may not invite. */
  invite: () => Promise<{ ok: true; link: string; lasts: number } | { ok: false; reason: string }>;
  name: () => string;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function invite(_o: unknown, n: InviteNeeds) {
  return { draw: () => (n.isOpen() ? <Invite n={n} /> : null) };
}

function Invite(props: { n: InviteNeeds }) {
  const { n } = props;
  const [made, setMade] = useState<{ link: string; lasts: number } | { reason: string } | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    void n.invite().then((r) => {
      if (live) setMade(r.ok ? { link: r.link, lasts: r.lasts } : { reason: r.reason });
    });
    return () => { live = false; };
  }, []);
  const days = made !== null && "lasts" in made ? Math.round(made.lasts / 86_400_000) : 0;
  return (
    <Modal label={`Invite people to ${n.name()}`} class="invite-dialog" onClose={n.close}>
      <div class="invite-body">
        <h2>Invite people to {n.name()}</h2>
        {made === null && <span class="loading" />}
        {made !== null && "reason" in made && <p class="problem">{made.reason}</p>}
        {made !== null && "link" in made && (
          <>
            <span class="space-invite-row">
              <input class="space-invite-link" readOnly value={made.link} onFocus={(e) => { e.currentTarget.select(); }} />
              <button type="button" class="primary" onClick={() => { void navigator.clipboard.writeText(made.link).then(() => { setCopied(true); }, () => undefined); }}>
                {copied ? "Copied" : "Copy"}
              </button>
            </span>
            <p class="space-invite-note">
              Works once and expires in {days} {days === 1 ? "day" : "days"}. Whoever opens it gets an account on this node if they need one, and joins {n.name()}.
            </p>
          </>
        )}
        <button type="button" class="close" aria-label="Close" onClick={n.close}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}
