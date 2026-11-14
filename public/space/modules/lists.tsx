/**
 * Lists of people, as feeds: a list is a thing of the viewer's (kind `people-list`, in their lists
 * place, which their being names as `lists`) relating to each member by `member`; anyone may read a
 * public list, and a private one only its maker, as the core decides. A list's feed is a source like
 * any other: the members' places the options name, read as what's followed is (`listKey`).
 *
 * Placed in the layout it draws, as its options say: the viewer's lists with a way to make one
 * (`index`, where the viewer's own space is shown), a list's header (`header`, where a list is
 * shown), or adding and removing a person from the viewer's lists (`dialog`, over the page).
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import { Failed, useFailure } from "../../failure.tsx";
import type { Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Modal } from "../surface.tsx";

export const LIST_KIND = "people-list";

export const listsOptions = options({
  part: opt.choice(["index", "header", "dialog"] as const, "index"),
  /** The relation from a list to each person on it. */
  rel: opt.text("member"),
  /** A member's places, by the being's props naming them, that a list's feed reads. */
  places: opt.texts(["posts"]),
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
export const decodeLists = (o: Obj): ListsOptions => listsOptions.decode(o);

export interface ListsNeeds {
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  /** The viewer's lists place, if they have one. */
  mine: () => string | null;
  /** What the page shows: the viewer, or a list. */
  space: () => Thing;
  /** The person the dialog adds to lists, while it's open. */
  adding: () => { id: string; name: string } | null;
  close: () => void;
  linkTo: (list: string) => string;
  go: (url: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** Whether a thing is a list of people. */
export const isList = (t: Thing | null): boolean => t?.kind === LIST_KIND;

/** Whom a list has on it. */
export const membersOf = (list: Thing | null, rel: string): string[] => (list?.relations ?? []).filter((r) => r.rel === rel).map((r) => r.to.id);

/** What a list's feed asks for (`feed`'s source key, read as `following`'s `readAcross` reads): the list, its relation, each member's places; null where no list is shown. */
export const listKey = (o: ListsOptions, list: Thing | null): string | null => (list === null || !isList(list) ? null : JSON.stringify([list.id, o.rel, o.places, []]));

const nameOf = (t: Thing) => (typeof t.props?.name === "string" ? t.props.name : (t.name ?? ""));
const descriptionOf = (t: Thing) => (typeof t.props?.description === "string" ? t.props.description : "");

/** Makes a list, and first the viewer's lists place where they have none (anyone may read it; each list has its own readers). */
export async function makeList(n: ListsNeeds, name: string, description: string, hidden: boolean): Promise<Outcome> {
  let into = n.mine();
  if (into === null) {
    const made = await n.act(make("lists", { readers: ["*"] }));
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made no place for your lists." };
    into = made.made;
    const kept = await n.act({ do: "set", scope: n.me(), prop: "lists", value: into });
    if (!kept.ok) return kept;
  }
  return n.act(make(LIST_KIND, { in: into, props: { name, description }, readers: hidden ? [] : ["*"] }));
}

export function lists(o: ListsOptions, n: ListsNeeds) {
  return {
    draw: () => (o.part === "header" ? <Header o={o} n={n} /> : o.part === "dialog" ? <Show when={n.adding()}>{(p) => <Dialog o={o} n={n} who={p()} />}</Show> : <Index o={o} n={n} />),
  };
}

function useMine(n: ListsNeeds) {
  const place = createRead(n.changes, n.thing, () => {
    const m = n.mine();
    return m === null ? null : [m, 3];
  });
  return () => (readyValue(place())?.contains ?? []).filter((t) => t.held && isList(t));
}

function Index(props: { o: ListsOptions; n: ListsNeeds }) {
  const { o, n } = props;
  const mine = useMine(n);
  const [making, setMaking] = createSignal(false);
  return (
    <Show when={!isList(n.space())}>
      <section class="lists" aria-label={o.title}>
        <header class="lists-head">
          <h2 class="lists-title">{o.title}</h2>
          <button type="button" class="lists-new" onClick={() => setMaking(true)}>
            {n.icon("add", o.create)}
          </button>
        </header>
        <Show when={mine().length > 0} fallback={<p class="empty lists-empty">{o.empty}</p>}>
          <ul class="lists-list">
            <For each={mine()}>
              {(l) => (
                <li class="lists-item">
                  <a class="lists-link" href={n.linkTo(l.id)}>
                    <span class="lists-icon" aria-hidden="true">{n.icon("list")}</span>
                    <span class="lists-name">{nameOf(l)}</span>
                    <Show when={(l.roles ?? []).every((r) => r.principal.id !== "*")}>
                      <span class="lists-private">{n.icon("lock", "Private")}</span>
                    </Show>
                    <span class="lists-count">{o.members.replaceAll("{n}", String(membersOf(l, o.rel).length))}</span>
                  </a>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={making()}>
          <Make o={o} n={n} close={() => setMaking(false)} />
        </Show>
      </section>
    </Show>
  );
}

function Make(props: { o: ListsOptions; n: ListsNeeds; close: () => void }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [hidden, setHidden] = createSignal(false);
  const making = useFailure();
  const make_ = async () => {
    const out = await makeList(n, name().trim(), description().trim(), hidden());
    await making.attempt(Promise.resolve(out));
    if (out.ok && out.made !== undefined) {
      props.close();
      n.go(n.linkTo(out.made));
    }
  };
  return (
    <Modal label={o.create} class="lists-make" onClose={props.close}>
      <form class="lists-make-form" onSubmit={(e) => { e.preventDefault(); void make_(); }}>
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
    <Show when={isList(n.space()) ? n.space() : null}>
      {(l) => (
        <header class="list-header">
          <h1 class="list-name">
            {nameOf(l())}
            <Show when={(l().roles ?? []).length > 0 && (l().roles ?? []).every((r) => r.principal.id !== "*")}>
              <span class="lists-private">{n.icon("lock", "Private")}</span>
            </Show>
          </h1>
          <Show when={descriptionOf(l()) !== ""}>
            <p class="list-description">{descriptionOf(l())}</p>
          </Show>
          <p class="list-owner">{l().owner?.name}</p>
          <p class="list-count">{o.members.replaceAll("{n}", String(membersOf(l(), o.rel).length))}</p>
        </header>
      )}
    </Show>
  );
}

function Dialog(props: { o: ListsOptions; n: ListsNeeds; who: { id: string; name: string } }) {
  const { o, n } = props;
  const mine = useMine(n);
  const changing = useFailure();
  const toggle = (list: Thing) => {
    const on = membersOf(list, o.rel).includes(props.who.id);
    void changing.attempt(n.act({ do: on ? "unrelate" : "relate", scope: list.id, rel: o.rel, to: props.who.id }));
  };
  const [making, setMaking] = createSignal(false);
  return (
    <Modal label={o.add.replaceAll("{name}", props.who.name)} class="lists-dialog" onClose={n.close}>
      <div class="lists-dialog-body">
        <header class="lists-dialog-head">
          <h2>{o.add.replaceAll("{name}", props.who.name)}</h2>
          <button type="button" class="lists-dialog-done" onClick={() => { n.close(); }}>
            Done
          </button>
        </header>
        <button type="button" class="lists-dialog-new" onClick={() => setMaking(true)}>
          {o.create}
        </button>
        <ul class="lists-list">
          <For each={mine()}>
            {(l) => (
              <li class="lists-item">
                <label class="lists-pick">
                  <span class="lists-name">{nameOf(l)}</span>
                  <span class="lists-count">{o.members.replaceAll("{n}", String(membersOf(l, o.rel).length))}</span>
                  <input type="checkbox" checked={membersOf(l, o.rel).includes(props.who.id)} onChange={() => { toggle(l); }} />
                </label>
              </li>
            )}
          </For>
        </ul>
        <Show when={mine().length === 0}>
          <p class="empty lists-empty">{o.empty}</p>
        </Show>
        <Failed reason={changing.failed()} />
        <Show when={making()}>
          <Make o={o} n={{ ...n, go: () => undefined }} close={() => setMaking(false)} />
        </Show>
      </div>
    </Modal>
  );
}
