/** The viewer at the foot of a site's navigation, switching to another of their accounts on this device. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { identityOf } from "../identity.tsx";
import { useRead } from "../read.ts";

export interface AccountOptions {
  /** Drawn as a row with a "Switch" link (a side column), rather than a button that opens a menu. */
  compact: boolean;
}

export const accountOptions = options({
  compact: opt.bool(false),
});

export const decodeAccount = (o: Obj): AccountOptions => accountOptions.decode(o);

export interface AccountNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  me: () => string;
  /** The accounts on this device, and switching to one. */
  accounts: () => readonly { id: string; name: string }[];
  switchTo: (id: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function account(o: AccountOptions, n: AccountNeeds) {
  return { draw: () => <Account o={o} n={n} /> };
}

function Account(props: { o: AccountOptions; n: AccountNeeds }) {
  const { o, n } = props;
  const [open, setOpen] = useState(false);
  const t = useRead(n.changes, n.thing, [n.me(), 0]);
  const p = t.state === "ready" ? identityOf(t.value) : null;
  const others = n.accounts().filter((a) => a.id !== n.me());
  return (
    <section class="account" data-compact={o.compact ? "" : undefined}>
      <button type="button" class="account-open" aria-haspopup="menu" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        <Avatar id={n.me()} name={p?.name ?? ""} size={o.compact ? 44 : 40} />
        <span class="account-names">
          <span class="account-name">{p?.name ?? ""}</span>
          <span class="account-handle">{p === null ? "" : handle({ id: p.id, handle: p.handle })}</span>
        </span>
        {o.compact ? <span class="account-switch">Switch</span> : n.icon("more")}
      </button>
      {open && (
        <menu class="account-menu" role="menu" data-surface="menu" data-state="open">
          {others.map((a) => (
            <li key={a.id}>
              <button type="button" role="menuitem" onClick={() => { setOpen(false); n.switchTo(a.id); }}>
                <Avatar id={a.id} name={a.name} size={32} /> Switch to {a.name}
              </button>
            </li>
          ))}
          {others.length === 0 && <li class="account-none">No other accounts on this device</li>}
        </menu>
      )}
    </section>
  );
}
