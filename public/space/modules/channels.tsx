/**
 * Spaces inside this one, of a kind; choosing one shows its items. Where it's offered, a new group
 * conversation can be started here. Where the wiring hands what the viewer hasn't read, a channel
 * with unread items is marked `data-unread`, with how many mention them.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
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
  /** A channel's icon by the preset of the composition it carries as its own (a forum channel's), where it isn't the usual one. */
  icons: readonly { preset: string; icon: string }[];
  /** The icon of a channel others can follow (one naming its followers); empty for the usual. */
  followed: string;
  addLabel: string;
}

export const channelsOptions = options({
  kind: opt.text("place.channel"),
  label: opt.text("Channels"),
  from: opt.choice(["contained", "held"] as const, "contained"),
  create: opt.bool(false),
  icons: opt.json<{ preset: string; icon: string }[]>([], (v) => (Array.isArray(v) ? v.flatMap((x) => (typeof x === "object" && x !== null && !Array.isArray(x) && typeof x.preset === "string" && typeof x.icon === "string" ? [{ preset: x.preset, icon: x.icon }] : [])) : [])),
  followed: opt.text(""),
  /** What the button beside the list's name making a channel in it is called. */
  addLabel: opt.text("Create Channel"),
});

/** The preset named by the composition a channel carries as its own, if it carries one. */
const presetOf = (c: Thing): string | null => {
  const comp = c.typed?.kind === "place" ? c.typed.look.composition : null;
  return typeof comp === "object" && comp !== null && !Array.isArray(comp) && typeof comp.preset === "string" ? comp.preset : null;
};

/** The icon a channel is marked by: one others can follow by `followed`, one carrying its own composition by that preset's, else "#"; a conversation by none (its picture). */
export function channelIcon(o: Pick<ChannelsOptions, "followed" | "icons">, c: Thing): string | null {
  if (c.kind === "place.chat") return null;
  if (typeof c.props?.followers === "string" && o.followed !== "") return o.followed;
  return o.icons.find((i) => i.preset === presetOf(c))?.icon ?? "hash";
}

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
  /** What the viewer hasn't read in each of `scopes` (a JSON list), where the composition shows it. */
  unreads: ((scopes: string) => Promise<{ unreads: Readonly<Record<string, Count>> }>) | null;
  /** What's drawn under a channel in the list (its threads), where the space has anything. */
  under: ((channel: Thing) => JSX.Element) | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** Where the picture a place is shown by is served (a conversation's), or null for its initial. */
  pictureOf: (place: Thing) => string | null;
  /** Opens making a channel in this list, as the space offers it (the list's name handed on), or null where it doesn't. */
  add: ((list: string) => void) | null;
  /** The space's places the viewer chose not to see; the one shown is listed anyway. */
  hidden: () => ReadonlySet<string>;
}

/** What a channel list shows of what's unread. */
export interface Count {
  unread: number;
  mentions: number;
}

const NONE: { unreads: Readonly<Record<string, Count>> } = { unreads: {} };

export function channels(o: ChannelsOptions, n: ChannelsNeeds) {
  return { draw: () => <Channels o={o} n={n} /> };
}

function Channels(props: { o: ChannelsOptions; n: ChannelsNeeds }) {
  const { o, n } = props;
  const held = createRead(n.changes, n.held, () => (o.from === "held" ? [o.kind, 2] : null));
  const [creating, setCreating] = createSignal(false);
  const list = () => (o.from === "held" ? (readyValue(held()) ?? []).filter((t) => t.held) : (n.space().contains ?? []).filter((c) => c.kind === o.kind && (!n.hidden().has(c.id) || c.id === n.shown())));
  const { unreads } = n;
  const counts = createRead(n.changes, (scopes: string) => (unreads === null ? Promise.resolve(NONE) : unreads(scopes)), () => (unreads === null ? null : [JSON.stringify(list().map((c) => c.id))] as const));
  const countOf = (id: string): Count | null => {
    const c = readyValue(counts())?.unreads[id];
    return c === undefined || c.unread === 0 || id === n.shown() ? null : c;
  };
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
        <Show when={n.add}>
          {(add) => (
            <button type="button" class="channels-add" onClick={() => { add()(o.label); }}>
              {n.icon("add", o.addLabel)}
            </button>
          )}
        </Show>
      </h2>
      <ul>
        <For each={list()}>
          {(c) => (
            <li>
              <a class="channel" data-kind={c.kind} href={n.linkTo(c.id)} aria-current={c.id === n.shown() ? "page" : undefined} data-unread={countOf(c.id) === null ? undefined : ""}>
                <Show when={channelIcon(o, c)} keyed fallback={<Avatar id={c.id} name={nameIn(c, n.me())} size={32} src={n.pictureOf(c)} />}>{(m) => n.icon(m)}</Show>
                <span class="channel-name">{nameIn(c, n.me())}</span>
                <Show when={(countOf(c.id)?.mentions ?? 0) > 0}>
                  <span class="channel-mentions" aria-label={`${String(countOf(c.id)?.mentions ?? 0)} mentions`}>{countOf(c.id)?.mentions}</span>
                </Show>
              </a>
              {n.under?.(c)}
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
