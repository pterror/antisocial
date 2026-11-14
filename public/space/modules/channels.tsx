/** Spaces inside this one, of a kind; choosing one shows its items. Where it's offered, a new group conversation can be started here. */
import { createSignal, For, Show, type JSX } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { beingsIn, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Avatar, asPerson } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { nameIn } from "../people.ts";
import { createRead, readyValue } from "../read.ts";
import { Modal } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";

export interface ChannelsOptions {
  kind: string;
  label: string;
  /** Channels are the spaces this one contains, or every space of the kind this person holds. */
  from: "contained" | "held";
  /** Offer starting a new one with people the viewer knows. */
  create: boolean;
  /** The icon of a channel others can follow (one naming its followers); empty for the usual. */
  followed: string;
}

export const channelsOptions = options({
  kind: opt.text("place.channel"),
  label: opt.text("Channels"),
  from: opt.choice(["contained", "held"] as const, "contained"),
  create: opt.bool(false),
  followed: opt.text(""),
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
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

/** A conversation's picture: the other person's, in one with one other person; none for a group. */
function chatPicture(c: Thing, n: Pick<ChannelsNeeds, "me" | "avatarOf">): string | null {
  const others = beingsIn(c).filter((b) => b.id !== n.me());
  const [other] = others;
  return others.length === 1 && other !== undefined ? n.avatarOf(other) : null;
}

export function channels(o: ChannelsOptions, n: ChannelsNeeds) {
  return { draw: () => <Channels o={o} n={n} /> };
}

function Channels(props: { o: ChannelsOptions; n: ChannelsNeeds }) {
  const { o, n } = props;
  const held = createRead(n.changes, n.held, () => (o.from === "held" ? [o.kind, 2] : null));
  const [creating, setCreating] = createSignal(false);
  const list = () => (o.from === "held" ? (readyValue(held()) ?? []).filter((t) => t.held) : (n.space().contains ?? []).filter((c) => c.kind === o.kind));
  const step = (by: number) => {
    const l = list();
    const at = l.findIndex((c) => c.id === n.shown());
    const next = l[(at + by + l.length) % l.length];
    if (next) n.go(n.linkTo(next.id));
  };
  useCommand(n.provide, "chat.nextChannel", () => { step(1); }, () => list().length > 1);
  useCommand(n.provide, "chat.previousChannel", () => { step(-1); }, () => list().length > 1);
  return (
    <nav class="channels" aria-label={o.label}>
      <h2 class="channels-label">
        <span>{o.label}</span>
        <Show when={o.create}>
          <button type="button" class="channels-create" onClick={() => { setCreating(true); }}>
            {n.icon("add", "Create DM")}
          </button>
        </Show>
      </h2>
      <ul>
        <For each={list()}>
          {(c) => (
            <li>
              <a class="channel" data-kind={c.kind} href={n.linkTo(c.id)} aria-current={c.id === n.shown() ? "page" : undefined}>
                {c.kind === "place.chat" ? <Avatar id={c.id} name={nameIn(c, n.me())} size={32} src={chatPicture(c, n)} /> : c.typed?.kind === "place" && c.typed.followers !== undefined && o.followed !== "" ? n.icon(o.followed) : n.icon("hash")}
                <span class="channel-name">{nameIn(c, n.me())}</span>
              </a>
            </li>
          )}
        </For>
      </ul>
      <Show when={creating()}>
        <NewConversation o={o} n={n} onClose={() => { setCreating(false); }} />
      </Show>
    </nav>
  );
}

/** Picking people the viewer knows of for a new conversation with all of them. */
function NewConversation(props: { o: ChannelsOptions; n: ChannelsNeeds; onClose: () => void }) {
  const { o, n } = props;
  const beings = createRead(n.changes, n.held, () => ["being", 0]);
  const [picked, setPicked] = createSignal<string[]>([]);
  const starting = useFailure();
  const people = () => {
    const me = n.me();
    return (readyValue(beings()) ?? []).filter((b) => b.id !== me && b.typed?.kind === "being");
  };
  const start = async () => {
    const all = [n.me(), ...picked()];
    const made = await starting.attempt(n.act(make(o.kind, { props: { name: "" }, readers: picked(), writers: all })));
    if (!made.ok || made.made === undefined) return;
    props.onClose();
    n.go(n.linkTo(made.made));
  };
  return (
    <Modal label="Select friends" class="new-conversation" onClose={props.onClose}>
      <h2>Select friends</h2>
      <p class="new-conversation-note">You can add {String(9 - picked().length)} more friends.</p>
      <ul class="new-conversation-people">
        <For each={people()}>
          {(b) => {
            const name = () => b.name ?? "";
            return (
              <li>
                <label>
                  <Avatar id={b.id} name={name()} size={32} src={n.avatarOf(asPerson(b))} />
                  <span>{name()}</span>
                  <input type="checkbox" checked={picked().includes(b.id)} disabled={!picked().includes(b.id) && picked().length >= 9} onChange={(e) => { setPicked(e.currentTarget.checked ? [...picked(), b.id] : picked().filter((p) => p !== b.id)); }} />
                </label>
              </li>
            );
          }}
        </For>
      </ul>
      <footer>
        <Failed reason={starting.failed()} />
        <button type="submit" class="primary" disabled={picked().length === 0} onClick={() => void start()}>
          Create DM
        </button>
      </footer>
    </Modal>
  );
}
