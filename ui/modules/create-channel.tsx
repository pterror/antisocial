/**
 * Making a channel in the space, over the page: one of the types the composition offers, each with
 * its line of description, a name, and whether it's private.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Json, Key } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";

export interface ChannelType {
  label: string;
  description: string;
  icon: string;
  /** What the channel is as its place keeps it, which is what it's drawn by. */
  style: string;
  /** Whether only those who keep order in the space put things in it. */
  kept: boolean;
}

const typesOf = (v: Json | undefined): ChannelType[] =>
  Array.isArray(v) ? v.flatMap((t) => (typeof t === "object" && t !== null && !Array.isArray(t) && typeof t.label === "string"
    ? [{ label: t.label, description: typeof t.description === "string" ? t.description : "", icon: typeof t.icon === "string" ? t.icon : "hash", style: typeof t.style === "string" ? t.style : "chat", kept: t.kept === true }] : [])) : [];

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
  create: opt.text("Create Channel"),
  cancel: opt.text("Cancel"),
  types: opt.json<ChannelType[]>([{ label: "Text" }], typesOf),
});

export type CreateChannelOptions = ReturnType<typeof createChannelOptions.decode>;

export interface CreateChannelNeeds {
  /** The list it was opened from, by its name (empty for none), while the dialog is open. */
  opened: () => { list: string } | null;
  make: (type: ChannelType, name: string, hidden: boolean) => Promise<Answered & { thing?: Key | null }>;
  /** Whether the viewer may make a channel that's only for some: a private one, one that only some put things in. */
  mayKeep: () => boolean;
  close: () => void;
  goTo: (channel: Key) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** A name as the options write it. */
export const nameFor = (o: Pick<CreateChannelOptions, "slug">, typed: string): string => (o.slug ? typed.toLowerCase().replace(/\s+/g, "-") : typed);

export function createChannel(o: CreateChannelOptions, n: CreateChannelNeeds) {
  return { draw: () => <Show when={n.opened()}>{(at) => <Dialog o={o} n={n} list={at().list} />}</Show> };
}

function Dialog(props: { o: CreateChannelOptions; n: CreateChannelNeeds; list: string }) {
  const { o, n } = props;
  const [chosen, setChosen] = createSignal(0);
  const [name, setName] = createSignal("");
  const [hidden, setHidden] = createSignal(false);
  const making = useFailure();
  const types = () => o.types.filter((t) => !t.kept || n.mayKeep());
  const type = () => types()[chosen()];
  const named = () => (o.slug ? name().trim().replace(/-+$/, "") : name().trim());
  const submit = async () => {
    const t = type();
    if (t === undefined || named() === "") return;
    const out = await n.make(t, named(), hidden());
    await making.attempt(Promise.resolve(out));
    if (!out.ok || out.thing == null) return;
    n.close();
    n.goTo(out.thing);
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
        <Show when={o.privateLabel !== "" && n.mayKeep()}>
          <label class="create-channel-private">
            <span class="create-channel-private-words">
              <span class="create-channel-private-label">
                {n.icon("lock")} {o.privateLabel}
              </span>
              <span class="create-channel-private-note">{o.privateNote}</span>
            </span>
            <input type="checkbox" role="switch" checked={hidden()} onChange={(e) => { setHidden(e.currentTarget.checked); }} />
          </label>
        </Show>
        <Failed reason={making.failed()} />
        <footer class="create-channel-bar">
          <button type="button" class="secondary create-channel-cancel" onClick={() => { n.close(); }}>
            {o.cancel}
          </button>
          <button type="submit" class="primary create-channel-submit" disabled={named() === "" || type() === undefined}>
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
