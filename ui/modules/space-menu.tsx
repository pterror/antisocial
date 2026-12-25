/** The space's name over its side column, opening what the viewer can do with it. */
import { createSignal, For, Show, type JSX } from "solid-js";
import { menuInPlace } from "../../public/menu.ts";

export interface MenuEntry {
  /** What stylesheets and tests know it by. */
  what: string;
  label: string;
  icon: string;
  run: () => void;
}

export interface SpaceMenuNeeds {
  name: () => string;
  /** What the viewer may do here. */
  entries: () => readonly MenuEntry[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function spaceMenu(n: SpaceMenuNeeds) {
  return { draw: () => <Menu n={n} /> };
}

function Menu(props: { n: SpaceMenuNeeds }) {
  const { n } = props;
  const [open, setOpen] = createSignal(false);
  let button: HTMLButtonElement | undefined;
  return (
    <header class="space-menu">
      <button ref={button} type="button" class="space-menu-open" aria-haspopup="menu" aria-expanded={open()} onClick={() => { setOpen(!open()); }}>
        <span class="space-menu-name">{n.name()}</span>
        {open() ? n.icon("close") : n.icon("chevron-down")}
      </button>
      <Show when={open()}>
        <menu ref={(el) => { menuInPlace(el, button, () => setOpen(false)); }} class="space-menu-list" role="menu" aria-label={n.name()} data-surface="menu" data-state="open">
          <For each={n.entries()}>
            {(e) => (
              <li role="none">
                <button type="button" role="menuitem" data-menu={e.what} onClick={() => { setOpen(false); e.run(); }}>
                  {e.label} {n.icon(e.icon)}
                </button>
              </li>
            )}
          </For>
        </menu>
      </Show>
    </header>
  );
}
