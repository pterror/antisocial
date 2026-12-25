/** The viewer at the foot of a site's navigation, switching to another of the account's people. */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { menuInPlace } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";
import type { Shown } from "../people.ts";

export const accountOptions = options({
  /** Drawn as a row with a "Switch" link (a side column), rather than a button that opens a menu. */
  compact: opt.bool(false),
});

export type AccountOptions = ReturnType<typeof accountOptions.decode>;

export interface AccountNeeds {
  /** The viewer; null for a visitor, for whom there's nothing to draw. */
  me: () => Shown | null;
  /** With its sign; empty while it isn't known. */
  handle: () => string;
  /** The account's other people, and being one of them instead. */
  others: () => readonly Shown[];
  switchTo: (id: Key) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function account(o: AccountOptions, n: AccountNeeds) {
  return { draw: () => <Show when={n.me()}>{(me) => <Account o={o} n={n} me={me()} />}</Show> };
}

function Account(props: { o: AccountOptions; n: AccountNeeds; me: Shown }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  let button: HTMLButtonElement | undefined;
  return (
    <section class="account" data-compact={o.compact ? "" : undefined}>
      <button ref={button} type="button" class="account-open" aria-haspopup="menu" aria-expanded={open()} onClick={() => { setOpen(!open()); }}>
        <Avatar id={props.me.id} name={props.me.name} size={o.compact ? 44 : 40} src={props.me.picture} />
        <span class="account-names">
          <span class="account-name">{props.me.name}</span>
          <span class="account-handle">{n.handle()}</span>
        </span>
        {o.compact ? <span class="account-switch">Switch</span> : n.icon("more")}
      </button>
      <Show when={open()}>
        <menu ref={(el) => { menuInPlace(el, button, () => setOpen(false)); }} class="account-menu" role="menu" aria-label="Accounts" data-surface="menu" data-state="open">
          <For each={n.others()}>
            {(a) => (
              <li role="none">
                <button type="button" role="menuitem" onClick={() => { setOpen(false); n.switchTo(a.id); }}>
                  <Avatar id={a.id} name={a.name} size={32} src={a.picture} /> Switch to {a.name}
                </button>
              </li>
            )}
          </For>
          <Show when={n.others().length === 0}>
            <li role="none" class="account-none"><span role="menuitem" aria-disabled="true">No other accounts on this device</span></li>
          </Show>
        </menu>
      </Show>
    </section>
  );
}
