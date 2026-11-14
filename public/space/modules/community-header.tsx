/**
 * A community's banner, icon (each its picture where it has one), name, and what a member does there:
 * join, and, for its owner, its mod tools. Each is a part the composition names (`parts`), drawn in
 * its order, so the parts can be placed apart (the actions in a row with the parts of other modules, as a bell).
 */
import { For, Match, Show, Switch, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { beingsIn, titleOf, type Thing } from "../../things.ts";
import { Avatar, Banner, hueOf, pictureUrl } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";

const PARTS = ["banner", "name", "mod", "join"] as const;
type Part = (typeof PARTS)[number];

export const communityHeaderOptions = options({
  /** Which parts it draws, in order: the banner, the icon with the name, the mod tools button, Join. */
  parts: opt.choices(PARTS, [...PARTS]),
});

export type CommunityHeaderOptions = ReturnType<typeof communityHeaderOptions.decode>;
export const decodeCommunityHeader = (o: Obj): CommunityHeaderOptions => communityHeaderOptions.decode(o);

export interface CommunityHeaderNeeds {
  space: () => Thing;
  me: () => string;
  act: (action: Action) => Promise<Outcome>;
  /** Whether the viewer may change the community's settings. */
  owns: () => boolean;
  settings: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
}

export function communityHeader(o: CommunityHeaderOptions, n: CommunityHeaderNeeds) {
  return { draw: () => <Header o={o} n={n} /> };
}

function Header(props: { o: CommunityHeaderOptions; n: CommunityHeaderNeeds }) {
  const { o, n } = props;
  const c = () => n.space();
  const name = () => titleOf(c());
  const joined = () => beingsIn(c()).some((b) => b.id === n.me());
  const place = () => { const t = c().typed; return t?.kind === "place" ? t : null; };
  const part = (p: Part) => (
    <Switch>
      <Match when={p === "banner"}>
        <Banner class="community-banner" colour={`hsl(${String(hueOf(c().id))} 50% 45%)`} src={pictureUrl(n.picture, place()?.bannerImage)} />
      </Match>
      <Match when={p === "name"}>
        <span class="community-icon">
          <Avatar id={c().id} name={name()} size={80} src={pictureUrl(n.picture, place()?.icon)} />
        </span>
        <h1 class="community-name">t/{name()}</h1>
      </Match>
      <Match when={p === "mod" && n.owns()}>
        <button type="button" class="community-mod" data-open="mod-tools" onClick={() => { n.settings(); }}>
          {n.icon("shield")} Mod tools
        </button>
      </Match>
      <Match when={p === "join"}>
        <button type="button" class="community-join" aria-pressed={joined()} disabled title={joined() ? "You're a member" : "Joining needs an invite from a moderator"}>
          {joined() ? "Joined" : "Join"}
        </button>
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
