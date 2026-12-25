/**
 * The viewer, at the foot of a chat client's side column: picture, names, and the way to their
 * settings. Where statuses are shown, the picture carries theirs, and pressing it opens the ones
 * they can choose.
 */
import { For, Show, type JSX } from "solid-js";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import type { Shown } from "../people.ts";

export interface UserPanelNeeds {
  me: () => Shown;
  handle: () => string;
  /** Opens their settings, where the composition has them. */
  settings: (() => void) | null;
  /** The viewer's status as others see it, and the ones they can choose. */
  status: {
    shown: () => string;
    chosen: () => string;
    choices: readonly { status: string; label: string; note: string }[];
    choose: (status: string) => Promise<Answered>;
  } | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function userPanel(n: UserPanelNeeds) {
  return { draw: () => <Panel n={n} /> };
}

function Panel(props: { n: UserPanelNeeds }) {
  const { n } = props;
  const who = () => (
    <>
      <Avatar id={n.me().id} name={n.me().name} size={32} src={n.me().picture} presence={n.status?.shown() ?? null} />
      <span class="user-panel-names">
        <span class="user-panel-name">{n.me().name}</span>
        <span class="user-panel-handle">{n.handle()}</span>
      </span>
    </>
  );
  return (
    <section class="user-panel" aria-label="You">
      <Show when={n.status} fallback={<span class="user-panel-who">{who()}</span>}>
        {(status) => <StatusMenu status={status()}>{who()}</StatusMenu>}
      </Show>
      <Show when={n.settings}>
        {(open) => (
          <button type="button" class="user-panel-tool" data-tool="settings" onClick={() => { open()(); }}>
            {n.icon("settings", "User settings")}
          </button>
        )}
      </Show>
    </section>
  );
}

function StatusMenu(props: { status: NonNullable<UserPanelNeeds["status"]>; children: JSX.Element }) {
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const saving = useFailure();
  return (
    <>
      <button ref={menu.button} type="button" class="user-panel-who" aria-haspopup="menu" aria-expanded={menu.open()} title="Set status" onClick={() => { menu.toggle(); }}>
        {props.children}
      </button>
      <div ref={menu.panel} class="user-panel-status" popover="manual" role="menu" aria-label="Status">
        <Show when={menu.open()}>
          <For each={props.status.choices}>
            {(c) => (
              <button
                type="button"
                role="menuitemradio"
                class="user-panel-choice"
                data-status={c.status}
                aria-checked={props.status.chosen() === c.status}
                onClick={() => {
                  menu.set(false);
                  void saving.attempt(props.status.choose(c.status));
                }}
              >
                <span class="user-panel-dot" data-presence={c.status === "invisible" ? "offline" : c.status} aria-hidden="true" />
                <span class="user-panel-choice-label">{c.label}</span>
                <Show when={c.note !== ""}>
                  <span class="user-panel-choice-note">{c.note}</span>
                </Show>
              </button>
            )}
          </For>
          <Failed reason={saving.failed()} />
        </Show>
      </div>
    </>
  );
}
