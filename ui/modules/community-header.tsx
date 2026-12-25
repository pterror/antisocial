/**
 * A community's banner, icon (each its picture where it has one), name, and what somebody does there:
 * join, and, for those who may, bring others in and open its mod tools. Each is a part the composition
 * names (`parts`), drawn in its order, so the parts can be placed apart (the actions in a row with the
 * parts of other modules, as a bell).
 */
import { For, Match, Show, Switch, type JSX } from "solid-js";
import { Avatar, Banner, hueOf } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";

const PARTS = ["banner", "name", "mod", "invite", "join"] as const;
type Part = (typeof PARTS)[number];

export const communityHeaderOptions = options({
  /** Which parts it draws, in order: the banner, the icon with the name, the mod tools button, inviting people, Join. */
  parts: opt.choices(PARTS, [...PARTS]),
});

export type CommunityHeaderOptions = ReturnType<typeof communityHeaderOptions.decode>;

export interface CommunityHeaderNeeds {
  community: () => { id: string; name: string; icon: string | null; banner: string | null };
  joined: () => boolean;
  /** Joins it; null where only an invitation lets the viewer in. */
  join: () => (() => Promise<Answered>) | null;
  /** Opens its settings, and a way to bring people in; null for whoever may not. */
  settings: () => (() => void) | null;
  invite: () => (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function communityHeader(o: CommunityHeaderOptions, n: CommunityHeaderNeeds) {
  return { draw: () => <Header o={o} n={n} /> };
}

function Header(props: { o: CommunityHeaderOptions; n: CommunityHeaderNeeds }) {
  const { o, n } = props;
  const joining = useFailure();
  const part = (p: Part) => (
    <Switch>
      <Match when={p === "banner"}>
        <Banner class="community-banner" colour={`hsl(${String(hueOf(n.community().id))} 50% 45%)`} src={n.community().banner} />
      </Match>
      <Match when={p === "name"}>
        <span class="community-icon">
          <Avatar id={n.community().id} name={n.community().name} size={80} src={n.community().icon} />
        </span>
        <h1 class="community-name">t/{n.community().name}</h1>
      </Match>
      <Match when={p === "mod" ? n.settings() : null}>
        {(open) => (
          <button type="button" class="community-mod" data-open="mod-tools" onClick={() => { open()(); }}>
            {n.icon("shield")} Mod tools
          </button>
        )}
      </Match>
      <Match when={p === "invite" ? n.invite() : null}>
        {(open) => (
          <button type="button" class="community-mod" data-open="invite" onClick={() => { open()(); }}>
            {n.icon("invite")} Invite people
          </button>
        )}
      </Match>
      <Match when={p === "join"}>
        <button
          type="button"
          class="community-join"
          aria-pressed={n.joined()}
          disabled={n.joined() || n.join() === null}
          title={n.joined() ? "You're a member" : n.join() === null ? "Joining needs an invite from a moderator" : undefined}
          onClick={() => { const join = n.join(); if (join !== null) void joining.attempt(join()); }}
        >
          {n.joined() ? "Joined" : "Join"}
        </button>
        <Failed reason={joining.failed()} />
      </Match>
    </Switch>
  );
  return (
    <Show when={o.parts.length > 0}>
      <header class="community-header" data-parts={o.parts.join(" ")}>
        <For each={o.parts}>{part}</For>
      </header>
    </Show>
  );
}
