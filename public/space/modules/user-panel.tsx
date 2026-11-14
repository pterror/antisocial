/** The viewer, at the foot of a chat client's side column: picture, names, and the way to their settings. */
import type { JSX } from "preact";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import { identityOf } from "../identity.tsx";
import { useRead } from "../read.ts";

export interface UserPanelNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  me: () => string;
  settings: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function userPanel(_o: unknown, n: UserPanelNeeds) {
  return { draw: () => <Panel n={n} /> };
}

function Panel(props: { n: UserPanelNeeds }) {
  const { n } = props;
  const t = useRead(n.changes, n.thing, [n.me(), 0]);
  const p = t.state === "ready" ? identityOf(t.value) : null;
  return (
    <section class="user-panel" aria-label="You">
      <span class="user-panel-who">
        <Avatar id={n.me()} name={p?.name ?? ""} size={32} />
        <span class="user-panel-names">
          <span class="user-panel-name">{p?.name ?? ""}</span>
          <span class="user-panel-handle">{p === null ? "" : handle({ id: p.id, handle: p.handle })}</span>
        </span>
      </span>
      <button type="button" class="user-panel-tool" data-tool="settings" onClick={n.settings}>
        {n.icon("settings", "User settings")}
      </button>
    </section>
  );
}
