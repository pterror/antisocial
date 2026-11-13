/** Spaces inside this one, of a kind; choosing one shows its items. */
import { useProjection, type Session, type Thing } from "../../api.ts";
import { useCommand } from "../../commands.ts";
import { Avatar } from "../../common.tsx";
import { go } from "../../urls.ts";
import { get, type Obj } from "../options.ts";
import { nameIn } from "../people.ts";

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

export interface ChannelsNeeds {
  s: Session;
  space: () => Thing;
  shown: () => string | null;
  linkTo: (sub: string) => string;
}

export function channels(o: ChannelsOptions, n: ChannelsNeeds) {
  return { space: [{ region: "nav" as const, draw: () => <Channels o={o} n={n} /> }] };
}

function Channels(props: { o: ChannelsOptions; n: ChannelsNeeds }) {
  const { o, n } = props;
  const held = useProjection(n.s, "held", o.from === "held" ? { kind: o.kind } : null, 2);
  const list = o.from === "held" ? (held.state === "ready" ? held.value.things.filter((t) => t.held) : []) : (n.space().contains ?? []).filter((c) => c.kind === o.kind);
  const shown = n.shown();
  const at = list.findIndex((c) => c.id === shown);
  const step = (by: number) => {
    const next = list[(at + by + list.length) % list.length];
    if (next) go(n.linkTo(next.id));
  };
  useCommand("chat.nextChannel", () => { step(1); }, () => list.length > 1);
  useCommand("chat.previousChannel", () => { step(-1); }, () => list.length > 1);
  return (
    <nav class="channels" aria-label={o.label}>
      <h2 class="channels-label">{o.label}</h2>
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <a class="channel" data-kind={c.kind} href={n.linkTo(c.id)} aria-current={c.id === shown ? "page" : undefined}>
              {c.kind === "place.chat" && <Avatar id={c.id} name={nameIn(c, n.s.as)} size={24} />}
              <span class="channel-name">{nameIn(c, n.s.as)}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
