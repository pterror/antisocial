/** "Invite people", as a chat platform's server menu has it: a link to copy, saying how long it lasts. */
import { createSignal, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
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
  return {
    draw: () => (
      <Show when={n.isOpen()}>
        <Invite n={n} />
      </Show>
    ),
  };
}

function Invite(props: { n: InviteNeeds }) {
  const { n } = props;
  const [made, setMade] = createSignal<{ link: string; lasts: number } | { reason: string } | null>(null);
  const [copied, setCopied] = createSignal(false);
  let live = true;
  void n.invite().then((r) => {
    if (live) setMade(r.ok ? { link: r.link, lasts: r.lasts } : { reason: r.reason });
  });
  onCleanup(() => { live = false; });
  const link = () => {
    const m = made();
    return m !== null && "link" in m ? m : null;
  };
  const days = () => Math.round((link()?.lasts ?? 0) / 86_400_000);
  return (
    <Modal label={`Invite people to ${n.name()}`} class="invite-dialog" onClose={n.close}>
      <div class="invite-body">
        <h2>Invite people to {n.name()}</h2>
        <Switch>
          <Match when={made() === null}>
            <span class="loading" />
          </Match>
          <Match when={(() => { const m = made(); return m !== null && "reason" in m ? m : null; })()}>{(m) => <p class="problem">{m().reason}</p>}</Match>
          <Match when={link()}>
            {(m) => (
              <>
                <span class="space-invite-row">
                  <input class="space-invite-link" aria-label="Invite link" readOnly value={m().link} onFocus={(e) => { e.currentTarget.select(); }} />
                  <button type="button" class="primary" onClick={() => { void navigator.clipboard.writeText(m().link).then(() => { setCopied(true); }, () => undefined); }}>
                    {copied() ? "Copied" : "Copy"}
                  </button>
                </span>
                <p class="space-invite-note">
                  Works once and expires in {days()} {days() === 1 ? "day" : "days"}. Whoever opens it gets an account on this node if they need one, and joins {n.name()}.
                </p>
              </>
            )}
          </Match>
        </Switch>
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}
