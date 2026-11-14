/** Spaces inside this one, of a kind; choosing one shows its items. Where it's offered, a new group conversation can be started here. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Avatar } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { nameIn } from "../people.ts";
import { useRead } from "../read.ts";
import { Modal } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";

export interface ChannelsOptions {
  kind: string;
  label: string;
  /** Channels are the spaces this one contains, or every space of the kind this person holds. */
  from: "contained" | "held";
  /** Offer starting a new one with people the viewer knows. */
  create: boolean;
}

export const channelsOptions = options({
  kind: opt.text("place.channel"),
  label: opt.text("Channels"),
  from: opt.choice(["contained", "held"] as const, "contained"),
  create: opt.bool(false),
});

export const decodeChannels = (o: Obj): ChannelsOptions => channelsOptions.decode(o);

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
  act: (action: Action) => Promise<Outcome>;
  /** The being the viewer acts as. */
  me: () => string;
  provide: Provide;
  go: (url: string) => void;
  space: () => Thing;
  shown: () => string | null;
  linkTo: (sub: string) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function channels(o: ChannelsOptions, n: ChannelsNeeds) {
  return { draw: () => <Channels o={o} n={n} /> };
}

function Channels(props: { o: ChannelsOptions; n: ChannelsNeeds }) {
  const { o, n } = props;
  const held = useRead(n.changes, n.held, o.from === "held" ? [o.kind, 2] : null);
  const [creating, setCreating] = useState(false);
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
      <h2 class="channels-label">
        <span>{o.label}</span>
        {o.create && (
          <button type="button" class="channels-create" onClick={() => { setCreating(true); }}>
            {n.icon("add", "Create DM")}
          </button>
        )}
      </h2>
      <ul>
        {list.map((c) => (
          <li key={c.id}>
            <a class="channel" data-kind={c.kind} href={n.linkTo(c.id)} aria-current={c.id === shown ? "page" : undefined}>
              {c.kind === "place.chat" ? <Avatar id={c.id} name={nameIn(c, n.me())} size={32} /> : n.icon("hash")}
              <span class="channel-name">{nameIn(c, n.me())}</span>
            </a>
          </li>
        ))}
      </ul>
      {creating && <NewConversation o={o} n={n} onClose={() => { setCreating(false); }} />}
    </nav>
  );
}

/** Picking people the viewer knows of for a new conversation with all of them. */
function NewConversation(props: { o: ChannelsOptions; n: ChannelsNeeds; onClose: () => void }) {
  const { o, n } = props;
  const beings = useRead(n.changes, n.held, ["being", 0]);
  const [picked, setPicked] = useState<string[]>([]);
  const starting = useFailure();
  const me = n.me();
  const people = beings.state === "ready" ? beings.value.filter((b) => b.id !== me && b.typed?.kind === "being") : [];
  const start = async () => {
    const all = [me, ...picked];
    const made = await starting.attempt(n.act(make(o.kind, { props: { name: "" }, readers: picked, writers: all })));
    if (!made.ok || made.made === undefined) return;
    props.onClose();
    n.go(n.linkTo(made.made));
  };
  return (
    <Modal label="Select friends" class="new-conversation" onClose={props.onClose}>
      <h2>Select friends</h2>
      <p class="new-conversation-note">You can add {String(9 - picked.length)} more friends.</p>
      <ul class="new-conversation-people">
        {people.map((b) => {
          const name = b.typed?.kind === "being" ? b.typed.name : "";
          return (
            <li key={b.id}>
              <label>
                <Avatar id={b.id} name={name} size={32} />
                <span>{name}</span>
                <input type="checkbox" checked={picked.includes(b.id)} disabled={!picked.includes(b.id) && picked.length >= 9} onChange={(e) => { setPicked(e.currentTarget.checked ? [...picked, b.id] : picked.filter((p) => p !== b.id)); }} />
              </label>
            </li>
          );
        })}
      </ul>
      <footer>
        <Failed reason={starting.failed} />
        <button type="submit" class="primary" disabled={picked.length === 0} onClick={() => void start()}>
          Create DM
        </button>
      </footer>
    </Modal>
  );
}
