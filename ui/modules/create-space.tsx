/** Making a new space, the viewer's own: a server with its first channels, a community. */
import { createSignal, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";

export const createSpaceOptions = options({
  label: opt.text("Create"),
  title: opt.text("Create your server"),
  note: opt.text("Give your new server a personality with a name. You can always change it later."),
  nameLabel: opt.text("Server name"),
  /** What it's called until they say; `{name}` is theirs. */
  offered: opt.text("{name}'s server"),
  /** The channels it starts with. */
  channels: opt.texts(["general"]),
  /** Whether a description is asked for. */
  about: opt.bool(false),
  /** The orders it's kept in from the start, by the server's names for them (`hot`, `top`), for a site that lists what's in it by those. */
  ranked: opt.texts([]),
});

export type CreateSpaceOptions = ReturnType<typeof createSpaceOptions.decode>;

export interface CreateSpaceNeeds {
  make: (name: string, about: string) => Promise<Answered & { thing?: Key | null }>;
  myName: () => string;
  goTo: (space: Key) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function createSpace(o: CreateSpaceOptions, n: CreateSpaceNeeds) {
  return { draw: () => <Create o={o} n={n} /> };
}

function Create(props: { o: CreateSpaceOptions; n: CreateSpaceNeeds }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  const [name, setName] = createSignal("");
  const [about, setAbout] = createSignal("");
  const making = useFailure();
  const submit = async () => {
    if (name().trim() === "") return;
    const made = await n.make(name().trim(), about().trim());
    await making.attempt(Promise.resolve(made));
    if (!made.ok || made.thing == null) return;
    setOpen(false);
    n.goTo(made.thing);
  };
  return (
    <>
      <button type="button" class="create-space" onClick={() => { setName(o.offered.replaceAll("{name}", n.myName())); setAbout(""); setOpen(true); }}>
        {n.icon("add", o.label)}
        <span class="create-space-label">{o.label}</span>
      </button>
      <Show when={open()}>
        <Modal label={o.label} class="create-space-dialog" onClose={() => { setOpen(false); }}>
          <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <h2>{o.title}</h2>
            <p class="create-space-note">{o.note}</p>
            <label>
              {o.nameLabel}
              <input name="name" value={name()} autofocus onInput={(e) => { setName(e.currentTarget.value); }} />
            </label>
            <Show when={o.about}>
              <label>
                Description
                <textarea name="topic" value={about()} onInput={(e) => { setAbout(e.currentTarget.value); }} />
              </label>
            </Show>
            <Failed reason={making.failed()} />
            <footer>
              <button type="button" onClick={() => { setOpen(false); }}>
                Back
              </button>
              <button type="submit" class="primary" disabled={name().trim() === ""}>
                Create
              </button>
            </footer>
          </form>
        </Modal>
      </Show>
    </>
  );
}
