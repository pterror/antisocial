/**
 * The viewer, at the foot of a chat client's side column: picture, names, and the way to their
 * settings. Where the wiring hands a status, the picture carries it, and pressing the viewer opens
 * the statuses they can choose.
 */
import { For, Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import { createMenu } from "../../menu.ts";
import type { Picture } from "../../../src/kinds.ts";
import { identityOf } from "../identity.tsx";
import { createRead, readyValue } from "../read.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";

export interface UserPanelNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  me: () => string;
  settings: () => void;
  /** The viewer's status as others see it, and the ones they can choose, where the composition has them. */
  status: {
    shown: () => string;
    chosen: () => string;
    choices: readonly { status: string; label: string; note: string }[];
    choose: (status: string) => Promise<Answered>;
  } | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function userPanel(_o: unknown, n: UserPanelNeeds) {
  return { draw: () => <Panel n={n} /> };
}

function Panel(props: { n: UserPanelNeeds }) {
  const { n } = props;
  const t = createRead(n.changes, n.thing, () => [n.me(), 0]);
  const p = () => {
    const v = readyValue(t());
    return v === null ? null : identityOf(v);
  };
  const handleText = () => {
    const q = p();
    return q === null ? "" : handle({ id: q.id, handle: q.handle });
  };
  const who = () => (
    <>
      <Avatar id={n.me()} name={p()?.name ?? ""} size={32} src={n.avatarOf(p() ?? { id: n.me() })} presence={n.status?.shown() ?? null} />
      <span class="user-panel-names">
        <span class="user-panel-name">{p()?.name ?? ""}</span>
        <span class="user-panel-handle">{handleText()}</span>
      </span>
    </>
  );
  return (
    <section class="user-panel" aria-label="You">
      <Show when={n.status} fallback={<span class="user-panel-who">{who()}</span>}>
        {(status) => <StatusMenu status={status()}>{who()}</StatusMenu>}
      </Show>
      <button type="button" class="user-panel-tool" data-tool="settings" onClick={n.settings}>
        {n.icon("settings", "User settings")}
      </button>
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
