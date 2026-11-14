/** The viewer at the foot of a site's navigation, switching to another of their accounts on this device. */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { identityOf } from "../identity.tsx";
import { createRead, readyValue } from "../read.ts";
import { menuInPlace } from "../../menu.ts";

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
  accounts: () => readonly { id: string; name: string; avatar?: Picture }[];
  switchTo: (id: string) => void;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function account(o: AccountOptions, n: AccountNeeds) {
  return { draw: () => <Account o={o} n={n} /> };
}

function Account(props: { o: AccountOptions; n: AccountNeeds }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  let button: HTMLButtonElement | undefined;
  const t = createRead(n.changes, n.thing, () => [n.me(), 0]);
  const p = () => {
    const v = readyValue(t());
    return v === null ? null : identityOf(v);
  };
  const others = () => n.accounts().filter((a) => a.id !== n.me());
  return (
    <section class="account" data-compact={o.compact ? "" : undefined}>
      <button ref={button} type="button" class="account-open" aria-haspopup="menu" aria-expanded={open()} onClick={() => { setOpen(!open()); }}>
        <Avatar id={n.me()} name={p()?.name ?? ""} size={o.compact ? 44 : 40} src={n.avatarOf(p() ?? { id: n.me() })} />
        <span class="account-names">
          <span class="account-name">{p()?.name ?? ""}</span>
          <span class="account-handle">{(() => {
            const i = p();
            return i === null ? "" : handle({ id: i.id, handle: i.handle });
          })()}</span>
        </span>
        {o.compact ? <span class="account-switch">Switch</span> : n.icon("more")}
      </button>
      <Show when={open()}>
        <menu ref={(el) => { menuInPlace(el, button, () => setOpen(false)); }} class="account-menu" role="menu" aria-label="Accounts" data-surface="menu" data-state="open">
          <For each={others()}>
            {(a) => (
              <li role="none">
                <button type="button" role="menuitem" onClick={() => { setOpen(false); n.switchTo(a.id); }}>
                  <Avatar id={a.id} name={a.name} size={32} src={n.avatarOf(a)} /> Switch to {a.name}
                </button>
              </li>
            )}
          </For>
          <Show when={others().length === 0}>
            <li role="none" class="account-none"><span role="menuitem" aria-disabled="true">No other accounts on this device</span></li>
          </Show>
        </menu>
      </Show>
    </section>
  );
}
