/**
 * Making a channel inside the space, as one of the channel compositions the space allows, over the
 * page: a list of those types, each with its line of description, a name, optionally private. Which
 * types there are is data: the space's own list (its `prop`, where it carries one), else the
 * composition's `types`. A type is the parts its channel is made of, and the module knows no type:
 *
 * - `kind`, `props` and the principals reading, writing and managing it (`{space}` is the space);
 * - `composition`: the name of a composition the channel carries as its own (a forum's), resolved
 *   by whoever wires the module;
 * - `followers`: a container of follow records the channel names, which is what makes others able
 *   to follow it (`follow`, `publish`): its name (`{space}` and `{name}` in words), its readers and
 *   writers (`{channel}` is the new channel); and the space's picture attached to it again, which
 *   whatever posts the channel's copies shows them by.
 *
 * A private channel is read by `private.readers` in place of the type's readers.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import { titleOf, type Thing } from "../../things.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { Modal } from "../surface.tsx";

export interface ChannelType {
  label: string;
  description: string;
  icon: string;
  kind: string;
  props: Obj;
  composition: string | null;
  readers: string[];
  writers: string[];
  admins: string[];
  followers: { name: string; readers: string[]; writers: string[] } | null;
}

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const strs = (v: Json | undefined, fallback: string[]): string[] => (Array.isArray(v) && v.every((x): x is string => typeof x === "string") ? v : fallback);
const str = (v: Json | undefined, fallback: string): string => (typeof v === "string" ? v : fallback);

/** A list of channel types from stored JSON; an entry without a label is left out. */
export function decodeTypes(v: Json | undefined): ChannelType[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((t): ChannelType[] => {
    if (!isObj(t) || typeof t.label !== "string") return [];
    const f = t.followers;
    return [{
      label: t.label,
      description: str(t.description, ""),
      icon: str(t.icon, "hash"),
      kind: str(t.kind, "place.channel"),
      props: isObj(t.props) ? t.props : {},
      composition: typeof t.composition === "string" ? t.composition : null,
      readers: strs(t.readers, ["read@{space}"]),
      writers: strs(t.writers, ["write@{space}"]),
      admins: strs(t.admins, ["mod@{space}"]),
      followers: isObj(f) ? { name: str(f.name, "{space} #{name}"), readers: strs(f.readers, ["read@{channel}"]), writers: strs(f.writers, ["*"]) } : null,
    }];
  });
}

export const createChannelOptions = options({
  title: opt.text("Create Channel"),
  /** Under the title when opened from a list of channels: `{list}` is its name. */
  within: opt.text("in {list}"),
  typeLabel: opt.text("Channel Type"),
  nameLabel: opt.text("Channel Name"),
  placeholder: opt.text("new-channel"),
  /** Whether names are written as Discord's are: lower case, spaces as dashes. */
  slug: opt.bool(true),
  /** The switch making it private, and what it says; empty for none. */
  privateLabel: opt.text("Private Channel"),
  privateNote: opt.text("Only selected members and roles will be able to view this channel."),
  /** Who reads a private channel, besides its maker. */
  privateReaders: opt.texts(["mod@{space}"]),
  create: opt.text("Create Channel"),
  cancel: opt.text("Cancel"),
  /** The space's prop holding its own list of types, used in place of `types` where it holds one. */
  prop: opt.text("channelTypes"),
  types: opt.json<ChannelType[]>([], decodeTypes),
});

export type CreateChannelOptions = ReturnType<typeof createChannelOptions.decode>;
export const decodeCreateChannel = (o: Obj): CreateChannelOptions => createChannelOptions.decode(o);

export interface CreateChannelNeeds {
  space: () => Thing;
  act: (action: Action) => Promise<Outcome>;
  /** The bytes of `prop` on `scope` as the viewer may read them; null when they may not, or there are none. */
  bytes: (scope: string, prop: string) => Promise<Blob | null>;
  attach: (scope: string, prop: string, bytes: Blob) => Promise<Outcome>;
  /** A composition a channel can carry, by name, as stored; null for a name there's none of. */
  composition: (name: string) => Json | null;
  /** While the dialog is open: the list it was opened from, if any. */
  opened: () => { list: string } | null;
  close: () => void;
  goTo: (channel: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The types the space allows: its own list, where it carries one, else the composition's. */
export function typesOf(o: CreateChannelOptions, space: Thing): ChannelType[] {
  const own = decodeTypes(space.props?.[o.prop]);
  return own.length > 0 ? own : o.types;
}

/** A name as the options write it. */
export const nameFor = (o: Pick<CreateChannelOptions, "slug">, typed: string): string => (o.slug ? typed.toLowerCase().replace(/\s+/g, "-") : typed);

/** The acts making a channel of `type` named `name` in `space`, before its followers container. */
export function channelAction(o: CreateChannelOptions, n: Pick<CreateChannelNeeds, "composition">, type: ChannelType, space: string, name: string, priv: boolean): Action {
  const fill = (ps: readonly string[]) => ps.map((p) => p.replaceAll("{space}", space));
  const composition = type.composition === null ? null : n.composition(type.composition);
  return make(type.kind, {
    in: space,
    props: { topic: "", ...type.props, name, ...(composition === null ? {} : { composition }) },
    readers: fill(priv ? o.privateReaders : type.readers),
    writers: fill(type.writers),
    admins: fill(type.admins),
  });
}

/**
 * Makes the channel as `type` says, and, where the type has followers, the container it names and
 * the space's picture attached there. Answers the channel made, or the first refusal.
 */
export async function makeChannel(o: CreateChannelOptions, n: Pick<CreateChannelNeeds, "act" | "bytes" | "attach" | "composition">, type: ChannelType, space: Thing, name: string, priv: boolean): Promise<Outcome> {
  const made = await n.act(channelAction(o, n, type, space.id, name, priv));
  if (!made.ok || made.made === undefined || type.followers === null) return made;
  const channel = made.made;
  const f = type.followers;
  const fill = (ps: readonly string[]) => ps.map((p) => p.replaceAll("{channel}", channel).replaceAll("{space}", space.id));
  const container = await n.act(make("followers", { name: f.name.replaceAll("{space}", titleOf(space)).replaceAll("{name}", name), readers: fill(f.readers), writers: fill(f.writers) }));
  if (!container.ok || container.made === undefined) return container.ok ? { ok: false, reason: "The node made no place for its followers." } : container;
  const named = await n.act({ do: "set", scope: channel, prop: "followers", value: container.made });
  if (!named.ok) return named;
  const icon = await n.bytes(space.id, "icon");
  if (icon !== null) {
    const attached = await n.attach(container.made, "icon", icon);
    if (!attached.ok) return attached;
  }
  return made;
}

export function createChannel(o: CreateChannelOptions, n: CreateChannelNeeds) {
  return { draw: () => <Show when={n.opened()}>{(at) => <Dialog o={o} n={n} list={at().list} />}</Show> };
}

function Dialog(props: { o: CreateChannelOptions; n: CreateChannelNeeds; list: string }) {
  const { o, n } = props;
  const types = () => typesOf(o, n.space());
  const [chosen, setChosen] = createSignal(0);
  const [name, setName] = createSignal("");
  const [priv, setPriv] = createSignal(false);
  const making = useFailure();
  const type = () => types()[chosen()] ?? types()[0];
  const submit = async () => {
    const t = type();
    const named = name().trim().replace(/-+$/, "");
    if (t === undefined || named === "") return;
    const out = await making.attempt(makeChannel(o, n, t, n.space(), named, priv()));
    if (!out.ok || out.made === undefined) return;
    n.close();
    n.goTo(out.made);
  };
  return (
    <Modal label={o.title} class="create-channel-dialog" onClose={n.close}>
      <form class="create-channel" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <header class="create-channel-head">
          <h2>{o.title}</h2>
          <Show when={props.list !== "" && o.within !== ""}>
            <p class="create-channel-within">{o.within.replaceAll("{list}", props.list)}</p>
          </Show>
        </header>
        <fieldset class="create-channel-types">
          <legend>{o.typeLabel}</legend>
          <For each={types()}>
            {(t, i) => (
              <label class="create-channel-type" data-chosen={i() === chosen() ? "" : undefined}>
                <span class="create-channel-type-icon">{n.icon(t.icon)}</span>
                <span class="create-channel-type-words">
                  <span class="create-channel-type-label">{t.label}</span>
                  <Show when={t.description !== ""}>
                    <span class="create-channel-type-description">{t.description}</span>
                  </Show>
                </span>
                <input type="radio" name="create-channel-type" checked={i() === chosen()} onChange={() => { setChosen(i()); }} />
              </label>
            )}
          </For>
        </fieldset>
        <label class="create-channel-name">
          <span class="create-channel-field-label">{o.nameLabel}</span>
          <span class="create-channel-name-field">
            <span class="create-channel-name-icon">{n.icon(type()?.icon ?? "hash")}</span>
            <input name="name" value={name()} placeholder={o.placeholder} maxLength={100} ref={(el) => { queueMicrotask(() => { el.focus(); }); }} onInput={(e) => { setName(nameFor(o, e.currentTarget.value)); e.currentTarget.value = name(); }} />
          </span>
        </label>
        <Show when={o.privateLabel !== ""}>
          <label class="create-channel-private">
            <span class="create-channel-private-words">
              <span class="create-channel-private-label">
                {n.icon("lock")} {o.privateLabel}
              </span>
              <span class="create-channel-private-note">{o.privateNote}</span>
            </span>
            <input type="checkbox" role="switch" checked={priv()} onChange={(e) => { setPriv(e.currentTarget.checked); }} />
          </label>
        </Show>
        <Failed reason={making.failed()} />
        <footer class="create-channel-bar">
          <button type="button" class="secondary create-channel-cancel" onClick={() => { n.close(); }}>
            {o.cancel}
          </button>
          <button type="submit" class="primary create-channel-submit" disabled={name().trim() === "" || type() === undefined}>
            {o.create}
          </button>
        </footer>
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </form>
    </Modal>
  );
}
