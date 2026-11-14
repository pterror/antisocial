/** The viewer, at the foot of a chat client's side column: picture, names, and the way to their settings. */
import type { JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { identityOf } from "../identity.tsx";
import { createRead, readyValue } from "../read.ts";

export interface UserPanelNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  me: () => string;
  settings: () => void;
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
  return (
    <section class="user-panel" aria-label="You">
      <span class="user-panel-who">
        <Avatar id={n.me()} name={p()?.name ?? ""} size={32} src={n.avatarOf(p() ?? { id: n.me() })} />
        <span class="user-panel-names">
          <span class="user-panel-name">{p()?.name ?? ""}</span>
          <span class="user-panel-handle">{handleText()}</span>
        </span>
      </span>
      <button type="button" class="user-panel-tool" data-tool="settings" onClick={n.settings}>
        {n.icon("settings", "User settings")}
      </button>
    </section>
  );
}
