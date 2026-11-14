/** Making a new space of a kind, owned by the viewer, with a first space inside it where the kind has one: a server with its #general, a community. */
import { createSignal, Show, type JSX } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { opt, options, type Obj } from "../options.ts";
import { Modal } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";

export interface CreateSpaceOptions {
  kind: string;
  /** The kind of the first space made inside it, if any, and its name. */
  child: string | null;
  childName: string;
  label: string;
}

export const createSpaceOptions = options({
  kind: opt.text("place.server"),
  child: opt.textOrNone(),
  childName: opt.text("general"),
  label: opt.text("Create"),
});

export const decodeCreateSpace = (o: Obj): CreateSpaceOptions => createSpaceOptions.decode(o);

export interface CreateSpaceNeeds {
  act: (action: Action) => Promise<Outcome>;
  /** The viewer's name, for the name a new space is offered. */
  myName: () => string;
  goTo: (space: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function createSpace(o: CreateSpaceOptions, n: CreateSpaceNeeds) {
  return { draw: () => <Create o={o} n={n} /> };
}

function Create(props: { o: CreateSpaceOptions; n: CreateSpaceNeeds }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  const [name, setName] = createSignal("");
  const [topic, setTopic] = createSignal("");
  const making = useFailure();
  const submit = async () => {
    if (name().trim() === "") return;
    const made = await making.attempt(n.act(make(o.kind, { props: { name: name().trim(), topic: topic().trim() } })));
    if (!made.ok || made.made === undefined) return;
    if (o.child !== null && !(await making.attempt(n.act(make(o.child, { in: made.made, props: { name: o.childName, topic: "" }, readers: [`read@${made.made}`], writers: [`write@${made.made}`] })))).ok) return;
    setOpen(false);
    n.goTo(made.made);
  };
  return (
    <>
      <button type="button" class="create-space" data-kind={o.kind} onClick={() => { setName(`${n.myName()}'s ${o.kind === "community" ? "community" : "server"}`); setOpen(true); }}>
        {n.icon("add", o.label)}
        <span class="create-space-label">{o.label}</span>
      </button>
      <Show when={open()}>
        <Modal label={o.label} class="create-space-dialog" onClose={() => { setOpen(false); }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <h2>{o.kind === "community" ? "Create a community" : "Create your server"}</h2>
            <p class="create-space-note">{o.kind === "community" ? "A name and a description. You can change both later in its settings." : "Give your new server a personality with a name. You can always change it later."}</p>
            <label>
              {o.kind === "community" ? "Community name" : "Server name"}
              <input name="name" value={name()} autofocus onInput={(e) => { setName(e.currentTarget.value); }} />
            </label>
            <Show when={o.kind === "community"}>
              <label>
                Description
                <textarea name="topic" value={topic()} onInput={(e) => { setTopic(e.currentTarget.value); }} />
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
