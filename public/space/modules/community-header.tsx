/** A community's banner, icon, name, and what a member does there: join, post, and, for its owner, its mod tools. */
import { Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { beingsIn, titleOf, type Thing } from "../../things.ts";
import { Avatar, hueOf } from "../../common.tsx";

export interface CommunityHeaderNeeds {
  space: () => Thing;
  me: () => string;
  act: (action: Action) => Promise<Outcome>;
  /** Whether the viewer may change the community's settings. */
  owns: () => boolean;
  settings: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function communityHeader(_o: unknown, n: CommunityHeaderNeeds) {
  return { draw: () => <Header n={n} /> };
}

function Header(props: { n: CommunityHeaderNeeds }) {
  const { n } = props;
  const c = () => n.space();
  const name = () => titleOf(c());
  const joined = () => beingsIn(c()).some((b) => b.id === n.me());
  return (
    <header class="community-header">
      <div class="community-banner" style={{ "--banner": `hsl(${String(hueOf(c().id))} 50% 45%)` }} />
      <div class="community-row">
        <span class="community-icon">
          <Avatar id={c().id} name={name()} size={80} />
        </span>
        <h1 class="community-name">t/{name()}</h1>
        <span class="community-actions">
          <Show when={n.owns()}>
            <button type="button" class="community-mod" data-open="mod-tools" onClick={() => { n.settings(); }}>
              {n.icon("shield")} Mod tools
            </button>
          </Show>
          <button type="button" class="community-join" aria-pressed={joined()} disabled title={joined() ? "You're a member" : "Joining needs an invite from a moderator"}>
            {joined() ? "Joined" : "Join"}
          </button>
        </span>
      </div>
    </header>
  );
}
