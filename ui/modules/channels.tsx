/**
 * The channels of the space, or the viewer's conversations; choosing one shows it. Where it's
 * offered, a new conversation can be started here. One with something unread is marked
 * `data-unread`, with how much of it mentions them.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { useCommand, type Provide } from "../../public/use-command.ts";

export const channelsOptions = options({
  label: opt.text("Channels"),
  /** The channels of the space, or the viewer's conversations. */
  of: opt.choice(["space", "talks"] as const, "space"),
  /** Offer starting a new conversation with people the viewer knows. */
  create: opt.bool(false),
  /** A channel's icon by its style, where it isn't the usual one. */
  icons: opt.json<{ style: string; icon: string }[]>([], (v) => (Array.isArray(v) ? v.flatMap((x) => (typeof x === "object" && x !== null && !Array.isArray(x) && typeof x.style === "string" && typeof x.icon === "string" ? [{ style: x.style, icon: x.icon }] : [])) : [])),
  /** What the button beside the list's name making a channel in it is called. */
  addLabel: opt.text("Create Channel"),
});

export type ChannelsOptions = ReturnType<typeof channelsOptions.decode>;

/** The icon a channel of this style is marked by. */
export const channelIcon = (o: Pick<ChannelsOptions, "icons">, style: string): string => o.icons.find((i) => i.style === style)?.icon ?? "hash";

export const channelsCommands = [
  { id: "chat.nextChannel", label: "Next channel", category: "Chat", keys: ["alt+ArrowDown"], typing: true },
  { id: "chat.previousChannel", label: "Previous channel", category: "Chat", keys: ["alt+ArrowUp"], typing: true },
] as const;

export interface Channel {
  id: Key;
  name: string;
  /** The word stylesheets know it by. */
  kind: string;
  /** What marks it before its name; null for one known by its picture. */
  icon: string | null;
  picture: string | null;
}

export interface ChannelsNeeds {
  list: () => readonly Channel[];
  provide: Provide;
  go: (url: string) => void;
  shown: () => Key | null;
  linkTo: (sub: Key) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
  unread: (channel: Key) => { n: number; mentions: number };
  /** What's drawn under a channel in the list (its threads). */
  under: ((channel: Key) => JSX.Element) | null;
  /** Opens making a channel, where the viewer may and the space offers it. */
  add: () => (() => void) | null;
  /** Starts looking for the people the viewer knows, once a conversation is being started. */
  known: () => () => readonly { id: Key; name: string; picture: string | null }[];
  /** Starts a conversation with these, or finds the one there is, and says which it is. */
  start: (people: readonly Key[]) => Promise<Answered & { thing?: Key | null }>;
}

export function channels(o: ChannelsOptions, n: ChannelsNeeds) {
  return { draw: () => <Channels o={o} n={n} /> };
}

function Channels(props: { o: ChannelsOptions; n: ChannelsNeeds }) {
  const { o, n } = props;
  const [creating, setCreating] = createSignal(false);
  const unread = (id: Key) => (id === n.shown() ? { n: 0, mentions: 0 } : n.unread(id));
  const step = (by: number) => {
    const l = n.list();
    const at = l.findIndex((c) => c.id === n.shown());
    const next = l[(at + by + l.length) % l.length];
    if (next) n.go(n.linkTo(next.id));
  };
  useCommand(n.provide, "chat.nextChannel", () => { step(1); }, () => n.list().length > 1);
  useCommand(n.provide, "chat.previousChannel", () => { step(-1); }, () => n.list().length > 1);
  return (
    <nav class="channels" aria-label={o.label}>
      <h2 class="channels-label">
        <span>{o.label}</span>
        <Show when={o.create}>
          <button type="button" class="channels-create" onClick={() => { setCreating(true); }}>
            {n.icon("add", "Create DM")}
          </button>
        </Show>
        <Show when={n.add()}>
          {(add) => (
            <button type="button" class="channels-add" onClick={() => { add()(); }}>
              {n.icon("add", o.addLabel)}
            </button>
          )}
        </Show>
      </h2>
      <ul>
        <For each={n.list()}>
          {(c) => (
            <li>
              <a class="channel" data-kind={c.kind} href={n.linkTo(c.id)} aria-current={c.id === n.shown() ? "page" : undefined} data-unread={unread(c.id).n === 0 ? undefined : ""}>
                <Show when={c.icon} keyed fallback={<Avatar id={c.id} name={c.name} size={32} src={c.picture} />}>{(m) => n.icon(m)}</Show>
                <span class="channel-name">{c.name}</span>
                <Show when={unread(c.id).mentions > 0}>
                  <span class="channel-mentions" aria-label={`${String(unread(c.id).mentions)} mentions`}>{unread(c.id).mentions}</span>
                </Show>
              </a>
              {n.under?.(c.id)}
            </li>
          )}
        </For>
      </ul>
      <Show when={creating()}>
        <NewConversation n={n} onClose={() => { setCreating(false); }} />
      </Show>
    </nav>
  );
}

/** How many others a conversation takes here. */
const MOST = 9;

/** Picking people the viewer knows of for a new conversation with all of them. */
function NewConversation(props: { n: ChannelsNeeds; onClose: () => void }) {
  const { n } = props;
  const known = n.known();
  const [picked, setPicked] = createSignal<string[]>([]);
  const starting = useFailure();
  const start = async () => {
    const made = await n.start(picked());
    await starting.attempt(Promise.resolve(made));
    if (!made.ok || made.thing == null) return;
    props.onClose();
    n.go(n.linkTo(made.thing));
  };
  return (
    <Modal label="Select friends" class="new-conversation" onClose={props.onClose}>
      <h2>Select friends</h2>
      <p class="new-conversation-note">You can add {String(MOST - picked().length)} more friends.</p>
      <ul class="new-conversation-people">
        <For each={known()}>
          {(b) => (
            <li>
              <label>
                <Avatar id={b.id} name={b.name} size={32} src={b.picture} />
                <span>{b.name}</span>
                <input type="checkbox" checked={picked().includes(b.id)} disabled={!picked().includes(b.id) && picked().length >= MOST} onChange={(e) => { setPicked(e.currentTarget.checked ? [...picked(), b.id] : picked().filter((p) => p !== b.id)); }} />
              </label>
            </li>
          )}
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
