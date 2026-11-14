/** The space's name over its side column, opening what can be done to it: settings for its owner, a new channel. */
import { createSignal, Show, type JSX } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { titleOf, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { menuInPlace } from "../../menu.ts";

export interface SpaceMenuOptions {
  /** The kind of space "Create channel" makes inside this one. */
  child: string;
}

export const spaceMenuOptions = options({
  child: opt.text("place.channel"),
});

export const decodeSpaceMenu = (o: Obj): SpaceMenuOptions => spaceMenuOptions.decode(o);

export interface SpaceMenuNeeds {
  space: () => Thing;
  /** Whether the viewer may change the space's settings. */
  owns: () => boolean;
  act: (action: Action) => Promise<Outcome>;
  settings: () => void;
  /** Opens an invite to the space, where the viewer may make one. */
  invite: () => (() => void) | null;
  /** Opens removing people from the space, under the same condition as `invite`. */
  removePeople: () => (() => void) | null;
  /** Opens the viewer's own profile in this space, where the space offers one. */
  profile: () => (() => void) | null;
  goTo: (sub: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function spaceMenu(o: SpaceMenuOptions, n: SpaceMenuNeeds) {
  return { draw: () => <Menu o={o} n={n} /> };
}

function Menu(props: { o: SpaceMenuOptions; n: SpaceMenuNeeds }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  const [naming, setNaming] = createSignal(false);
  let button: HTMLButtonElement | undefined;
  const creating = useFailure();
  const create = (name: string) => {
    const space = n.space();
    void creating.attempt(n.act(make(o.child, { in: space.id, props: { name, topic: "" }, readers: [`read@${space.id}`], writers: [`write@${space.id}`], admins: [`mod@${space.id}`] }))).then((out) => {
      if (out.ok && out.made !== undefined) n.goTo(out.made);
    });
  };
  return (
    <header class="space-menu">
      <button ref={button} type="button" class="space-menu-open" aria-haspopup="menu" aria-expanded={open()} onClick={() => { setOpen(!open()); }}>
        <span class="space-menu-name">{titleOf(n.space())}</span>
        {open() ? n.icon("close") : n.icon("chevron-down")}
      </button>
      <Show when={open()}>
        <menu ref={(el) => { menuInPlace(el, button, () => setOpen(false)); }} class="space-menu-list" role="menu" aria-label={titleOf(n.space())} data-surface="menu" data-state="open">
          <Show when={n.owns()}>
            <li role="none">
              <button type="button" role="menuitem" data-menu="settings" onClick={() => { setOpen(false); n.settings(); }}>
                Server settings {n.icon("settings")}
              </button>
            </li>
          </Show>
          <Show when={n.invite()}>
            {(invite) => (
              <li role="none">
                <button type="button" role="menuitem" data-menu="invite" onClick={() => { setOpen(false); invite()(); }}>
                  Invite people {n.icon("user-plus")}
                </button>
              </li>
            )}
          </Show>
          <Show when={n.removePeople()}>
            {(remove) => (
              <li role="none">
                <button type="button" role="menuitem" data-menu="remove-people" onClick={() => { setOpen(false); remove()(); }}>
                  Remove people {n.icon("members")}
                </button>
              </li>
            )}
          </Show>
          <Show when={n.profile()}>
            {(edit) => (
              <li role="none">
                <button type="button" role="menuitem" data-menu="profile" onClick={() => { setOpen(false); edit()(); }}>
                  Edit your profile here {n.icon("settings")}
                </button>
              </li>
            )}
          </Show>
          <li role="none">
            <button type="button" role="menuitem" data-menu="create-channel" onClick={() => { setOpen(false); setNaming(true); }}>
              Create channel {n.icon("add")}
            </button>
          </li>
        </menu>
      </Show>
      <Show when={naming()}>
        <form
          class="space-menu-create"
          onSubmit={(e) => {
            e.preventDefault();
            const name = new FormData(e.currentTarget).get("name");
            setNaming(false);
            if (typeof name === "string" && name.trim() !== "") create(name.trim().toLowerCase().replace(/\s+/g, "-"));
          }}
        >
          <label>
            Channel name
            <input name="name" autofocus ref={(el) => { queueMicrotask(() => { el.focus(); }); }} placeholder="new-channel" onKeyDown={(e) => { if (e.key === "Escape") setNaming(false); }} />
          </label>
        </form>
      </Show>
      <Failed reason={creating.failed()} />
    </header>
  );
}
