/**
 * Lists of people, as feeds: a list is a thing of the viewer's that people are put on, for everyone
 * to see or only for them. Placed in the layout it draws, as its options say: the viewer's lists with
 * a way to make one (`index`), the heading of the list shown (`header`), or adding and removing a
 * person from the viewer's lists (`dialog`, over the page).
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import type { List } from "../parts/lists.ts";

export const listsOptions = options({
  part: opt.choice(["index", "header", "dialog"] as const, "index"),
  title: opt.text("Your Lists"),
  create: opt.text("New List"),
  name: opt.text("Name"),
  description: opt.text("Description"),
  private: opt.text("Make private"),
  done: opt.text("Create"),
  /** The dialog's title, `{name}` for the person. */
  add: opt.text("Pick a List"),
  /** What opens the dialog in the menu on a person, `{name}` for them. */
  entry: opt.text("Add/remove {name} from Lists"),
  empty: opt.text("You haven't created any Lists yet. When you do, they'll show up here."),
  members: opt.text("{n} Members"),
});

export type ListsOptions = ReturnType<typeof listsOptions.decode>;

/** The list the page shows. */
export interface ShownList {
  name: string;
  about: string;
  open: boolean;
  /** Whose it is. */
  by: string;
  things: number;
}

export interface ListsNeeds {
  /** The viewer's lists of people, and whether the person being added is on each. */
  mine: () => readonly List[];
  /** Whether those are in. */
  ready: () => boolean;
  /** Null where the page shows none. */
  shown: () => ShownList | null;
  /** The person the dialog adds to lists, while it's open. */
  adding: () => { id: Key; name: string } | null;
  close: () => void;
  /** Answers with its key. */
  make: (list: { name: string; about: string; open: boolean }) => Promise<{ ok: true; list: Key } | { ok: false; reason: string }>;
  put: (list: Key, who: Key, yes: boolean) => Promise<Answered>;
  linkTo: (list: Key) => string;
  go: (url: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function lists(o: ListsOptions, n: ListsNeeds) {
  return {
    draw: () => (o.part === "header" ? <Header o={o} n={n} /> : o.part === "dialog" ? <Show when={n.adding()}>{(p) => <Dialog o={o} n={n} who={p()} />}</Show> : <Index o={o} n={n} />),
  };
}

function Private(props: { n: ListsNeeds }) {
  return <span class="lists-private">{props.n.icon("lock", "Private")}</span>;
}

function Index(props: { o: ListsOptions; n: ListsNeeds }) {
  const { o, n } = props;
  const [making, setMaking] = createSignal(false);
  return (
    <section class="lists" aria-label={o.title}>
      <header class="lists-head">
        <h2 class="lists-title">{o.title}</h2>
        <button type="button" class="lists-new" onClick={() => setMaking(true)}>
          {n.icon("add", o.create)}
        </button>
      </header>
      <Show when={n.mine().length > 0} fallback={<Show when={n.ready()}><p class="empty lists-empty">{o.empty}</p></Show>}>
        <ul class="lists-list">
          <For each={n.mine()}>
            {(l) => (
              <li class="lists-item">
                <a class="lists-link" href={n.linkTo(l.list)}>
                  <span class="lists-icon" aria-hidden="true">{n.icon("list")}</span>
                  <span class="lists-name">{l.name}</span>
                  <Show when={!l.open}><Private n={n} /></Show>
                  <span class="lists-count">{o.members.replaceAll("{n}", String(l.things))}</span>
                </a>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={making()}>
        <Make o={o} n={n} close={() => setMaking(false)} made={(list) => { n.go(n.linkTo(list)); }} />
      </Show>
    </section>
  );
}

function Make(props: { o: ListsOptions; n: ListsNeeds; close: () => void; made: (list: Key) => void }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [hidden, setHidden] = createSignal(false);
  const making = useFailure();
  const make = async () => {
    const made = await making.attempt(n.make({ name: name().trim(), about: description().trim(), open: !hidden() }));
    if (!made.ok) return;
    props.close();
    props.made(made.list);
  };
  return (
    <Modal label={o.create} class="lists-make" onClose={props.close}>
      <form class="lists-make-form" onSubmit={(e) => { e.preventDefault(); void make(); }}>
        <h2>{o.create}</h2>
        <label class="lists-field">
          <span>{o.name}</span>
          <input type="text" maxLength={25} value={name()} onInput={(e) => setName(e.currentTarget.value)} required />
        </label>
        <label class="lists-field">
          <span>{o.description}</span>
          <textarea maxLength={100} value={description()} onInput={(e) => setDescription(e.currentTarget.value)} />
        </label>
        <label class="lists-private-row">
          <span>{o.private}</span>
          <input type="checkbox" checked={hidden()} onChange={(e) => setHidden(e.currentTarget.checked)} />
        </label>
        <Failed reason={making.failed()} />
        <footer>
          <button type="submit" class="primary" disabled={name().trim() === ""}>
            {o.done}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

function Header(props: { o: ListsOptions; n: ListsNeeds }) {
  const { o, n } = props;
  return (
    <Show when={n.shown()}>
      {(l) => (
        <header class="list-header">
          <h1 class="list-name">
            {l().name}
            <Show when={!l().open}><Private n={n} /></Show>
          </h1>
          <Show when={l().about !== ""}>
            <p class="list-description">{l().about}</p>
          </Show>
          <p class="list-owner">{l().by}</p>
          <p class="list-count">{o.members.replaceAll("{n}", String(l().things))}</p>
        </header>
      )}
    </Show>
  );
}

function Dialog(props: { o: ListsOptions; n: ListsNeeds; who: { id: Key; name: string } }) {
  const { o, n } = props;
  const changing = useFailure();
  const [making, setMaking] = createSignal(false);
  const title = () => o.add.replaceAll("{name}", props.who.name);
  return (
    <Modal label={title()} class="lists-dialog" onClose={n.close}>
      <div class="lists-dialog-body">
        <header class="lists-dialog-head">
          <h2>{title()}</h2>
          <button type="button" class="lists-dialog-done" onClick={() => { n.close(); }}>
            Done
          </button>
        </header>
        <button type="button" class="lists-dialog-new" onClick={() => setMaking(true)}>
          {o.create}
        </button>
        <ul class="lists-list">
          <For each={n.mine()}>
            {(l) => (
              <li class="lists-item">
                <label class="lists-pick">
                  <span class="lists-name">{l.name}</span>
                  <span class="lists-count">{o.members.replaceAll("{n}", String(l.things))}</span>
                  <input type="checkbox" checked={l.has} onChange={(e) => { void changing.attempt(n.put(l.list, props.who.id, e.currentTarget.checked)); }} />
                </label>
              </li>
            )}
          </For>
        </ul>
        <Show when={n.ready() && n.mine().length === 0}>
          <p class="empty lists-empty">{o.empty}</p>
        </Show>
        <Failed reason={changing.failed()} />
        <Show when={making()}>
          <Make o={o} n={n} close={() => setMaking(false)} made={() => undefined} />
        </Show>
      </div>
    </Modal>
  );
}
