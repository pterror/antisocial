/** "Invite people", as a chat platform's server menu has it: a link to copy, saying how long it lasts. */
import { createSignal, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";

export const inviteOptions = options({
  /** How long a link lasts, and how many it lets in. */
  days: opt.int(7),
  uses: opt.int(1),
});

export type InviteOptions = ReturnType<typeof inviteOptions.decode>;

export interface InviteNeeds {
  /** Makes a link to the space, which the server refuses those who may not. */
  make: () => Promise<{ ok: true; link: string } | { ok: false; reason: string }>;
  name: () => string;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function invite(o: InviteOptions, n: InviteNeeds) {
  return { draw: () => <Show when={n.isOpen()}><Invite o={o} n={n} /></Show> };
}

function Invite(props: { o: InviteOptions; n: InviteNeeds }) {
  const { o, n } = props;
  const [made, setMade] = createSignal<Awaited<ReturnType<InviteNeeds["make"]>> | null>(null);
  const [copied, setCopied] = createSignal(false);
  let live = true;
  void n.make().then((r) => { if (live) setMade(r); });
  onCleanup(() => { live = false; });
  const link = () => { const m = made(); return m?.ok === true ? m.link : null; };
  const refused = () => { const m = made(); return m?.ok === false ? m.reason : null; };
  return (
    <Modal label={`Invite people to ${n.name()}`} class="invite-dialog" onClose={n.close}>
      <div class="invite-body">
        <h2>Invite people to {n.name()}</h2>
        <Switch fallback={<span class="loading" />}>
          <Match when={refused()}>{(reason) => <p class="problem">{reason()}</p>}</Match>
          <Match when={link()}>
            {(at) => (
              <>
                <span class="space-invite-row">
                  <input class="space-invite-link" aria-label="Invite link" readOnly value={at()} onFocus={(e) => { e.currentTarget.select(); }} />
                  <button type="button" class="primary" onClick={() => { void navigator.clipboard.writeText(at()).then(() => { setCopied(true); }, () => undefined); }}>
                    {copied() ? "Copied" : "Copy"}
                  </button>
                </span>
                <p class="space-invite-note">
                  Works {o.uses === 1 ? "once" : `${String(o.uses)} times`} and expires in {o.days} {o.days === 1 ? "day" : "days"}. Whoever opens it signs in, or makes an account if they need one, and joins {n.name()}.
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
