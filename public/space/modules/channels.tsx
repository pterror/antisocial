/** Spaces inside this one, of a kind; choosing one shows its items. */
import type { Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Avatar } from "../../common.tsx";
import { get, type Obj } from "../options.ts";
import { nameIn } from "../people.ts";
import { useRead } from "../read.ts";

export interface ChannelsOptions {
  kind: string;
  label: string;
  /** Channels are the spaces this one contains, or every space of the kind this person holds. */
  from: "contained" | "held";
}

export const decodeChannels = (o: Obj): ChannelsOptions => ({
  kind: get.str(o, "kind", "place.channel"),
  label: get.str(o, "label", "Channels"),
  from: get.oneOf(o, "from", ["contained", "held"] as const, "contained"),
});

/** The channel shown: the one the route chose, else the first contained one. */
export function channelTarget(o: ChannelsOptions, at: { space: Thing; sub: string | null }): string | null {
  if (at.sub !== null) return at.sub;
  if (o.from === "held") return null;
  return (at.space.contains ?? []).find((c) => c.kind === o.kind)?.id ?? null;
}

export const channelsCommands = [
  { id: "chat.nextChannel", label: "Next channel", category: "Chat", keys: ["alt+ArrowDown"], typing: true },
  { id: "chat.previousChannel", label: "Previous channel", category: "Chat", keys: ["alt+ArrowUp"], typing: true },
] as const;

export interface ChannelsNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  /** The being the viewer acts as. */
  me: () => string;
  provide: Provide;
  go: (url: string) => void;
  space: () => Thing;
  shown: () => string | null;
  linkTo: (sub: string) => string;
}

export function channels(o: ChannelsOptions, n: ChannelsNeeds) {
  return { space: [{ region: "nav" as const, draw: () => <Channels o={o} n={n} /> }] };
}

function Channels(props: { o: ChannelsOptions; n: ChannelsNeeds }) {
  const { o, n } = props;
  const held = useRead(n.changes, n.held, o.from === "held" ? [o.kind, 2] : null);
  const list = o.from === "held" ? (held.state === "ready" ? held.value.filter((t) => t.held) : []) : (n.space().contains ?? []).filter((c) => c.kind === o.kind);
  const shown = n.shown();
  const at = list.findIndex((c) => c.id === shown);
  const step = (by: number) => {
    const next = list[(at + by + list.length) % list.length];
    if (next) n.go(n.linkTo(next.id));
  };
  useCommand(n.provide, "chat.nextChannel", () => { step(1); }, () => list.length > 1);
  useCommand(n.provide, "chat.previousChannel", () => { step(-1); }, () => list.length > 1);
  return (
    <nav class="channels" aria-label={o.label}>
      <h2 class="channels-label">{o.label}</h2>
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <a class="channel" data-kind={c.kind} href={n.linkTo(c.id)} aria-current={c.id === shown ? "page" : undefined}>
              {c.kind === "place.chat" && <Avatar id={c.id} name={nameIn(c, n.me())} size={24} />}
              <span class="channel-name">{nameIn(c, n.me())}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
