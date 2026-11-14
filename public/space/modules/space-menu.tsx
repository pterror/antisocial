/** The space's name over its side column, opening what can be done to it: settings for its owner, inviting, one's profile here, a new channel. */
import { createSignal, Show, type JSX } from "solid-js";
import { titleOf, type Thing } from "../../things.ts";
import { menuInPlace } from "../../menu.ts";

export interface SpaceMenuNeeds {
  space: () => Thing;
  /** Whether the viewer may change the space's settings. */
  owns: () => boolean;
  settings: () => void;
  /** Opens an invite to the space, where the viewer may make one. */
  invite: () => (() => void) | null;
  /** Opens removing people from the space, under the same condition as `invite`. */
  removePeople: () => (() => void) | null;
  /** Opens the viewer's own profile in this space, where the space offers one. */
  profile: () => (() => void) | null;
  /** Opens making a channel in the space, where the space offers it. */
  createChannel: () => (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function spaceMenu(_o: object, n: SpaceMenuNeeds) {
  return { draw: () => <Menu n={n} /> };
}

function Menu(props: { n: SpaceMenuNeeds }) {
  const { n } = props;
  const [open, setOpen] = createSignal(false);
  const entry = (what: string, label: string, icon: string, run: () => void) => (
    <li role="none">
      <button type="button" role="menuitem" data-menu={what} onClick={() => { setOpen(false); run(); }}>
        {label} {n.icon(icon)}
      </button>
    </li>
  );
  let button: HTMLButtonElement | undefined;
  return (
    <header class="space-menu">
      <button ref={button} type="button" class="space-menu-open" aria-haspopup="menu" aria-expanded={open()} onClick={() => { setOpen(!open()); }}>
        <span class="space-menu-name">{titleOf(n.space())}</span>
        {open() ? n.icon("close") : n.icon("chevron-down")}
      </button>
      <Show when={open()}>
        <menu ref={(el) => { menuInPlace(el, button, () => setOpen(false)); }} class="space-menu-list" role="menu" aria-label={titleOf(n.space())} data-surface="menu" data-state="open">
          <Show when={n.owns()}>{entry("settings", "Server settings", "settings", n.settings)}</Show>
          <Show when={n.invite()}>{(invite) => entry("invite", "Invite people", "user-plus", invite())}</Show>
          <Show when={n.removePeople()}>{(remove) => entry("remove-people", "Remove people", "members", remove())}</Show>
          <Show when={n.profile()}>{(edit) => entry("profile", "Edit your profile here", "settings", edit())}</Show>
          <Show when={n.createChannel()}>{(create) => entry("create-channel", "Create Channel", "add", create())}</Show>
        </menu>
      </Show>
    </header>
  );
}
