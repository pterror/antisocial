/**
 * Putting an item into other places: in each, the server makes a copy of it, with what was sent with
 * it, by the viewer; and a message of the viewer's own after it, if they write one.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { called, parts, words } from "../item.ts";

export const shareToOptions = options({
  label: opt.text("Share"),
  /** Over the dialog; empty for the label. */
  heading: opt.text(""),
  /** The field for a note sent with it, by its placeholder; empty for none. */
  note: opt.text(""),
  many: opt.int(1),
  /**
   * Instead of a copy, a post of the viewer's own in another community, under a title they write, that
   * quotes the item: whoever may not see the item there doesn't see it here either.
   */
  crosspost: opt.bool(false),
  search: opt.text("Search"),
  send: opt.text("Send"),
});

export type ShareToOptions = ReturnType<typeof shareToOptions.decode>;

/** Somewhere it can go. */
export interface Target {
  id: Key;
  name: string;
  picture: string | null;
  /** The space it's in, if any, which it's pictured by. */
  within: { id: Key; name: string; picture: string | null } | null;
}

export interface ShareToNeeds {
  places: () => readonly Target[];
  /** The item being shared, while the dialog is open. */
  sharing: () => Key | null;
  thing: (id: Key) => () => Row | null;
  open: (item: Key) => void;
  close: () => void;
  forward: (item: Key, into: Key) => Promise<Answered>;
  say: (into: Key, text: string) => Promise<Answered>;
  crosspost: (item: Key, into: Key, title: string) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function shareTo(o: ShareToOptions, n: ShareToNeeds) {
  return {
    item: (row: Row, depth: number) =>
      depth > 0 ? null : (
        <button type="button" class="share-to" data-tool="share" onClick={() => { n.open(row.thing); }}>
          {n.icon("share")} <span class="share-to-label">{o.label}</span>
        </button>
      ),
    draw: () => <Show when={n.sharing()}>{(id) => <Dialog o={o} n={n} item={id()} />}</Show>,
  };
}

const listed = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`);

const filesOf = (row: Row): string[] => parts(row.item).filter((p) => p.item?.is?.media !== undefined).map((p) => called(p.item) || "a file");

function Dialog(props: { o: ShareToOptions; n: ShareToNeeds; item: Key }) {
  const { o, n } = props;
  const source = n.thing(props.item);
  const [query, setQuery] = createSignal("");
  const [chosen, setChosen] = createSignal<readonly Key[]>([]);
  const [title, setTitle] = createSignal("");
  const [note, setNote] = createSignal("");
  const [done, setDone] = createSignal<string | null>(null);
  const sharing = useFailure();
  const shown = () => {
    const q = query().trim().toLowerCase();
    return q === "" ? n.places() : n.places().filter((p) => `${p.name} ${p.within?.name ?? ""}`.toLowerCase().includes(q));
  };
  const pick = (id: Key) => {
    const now = chosen();
    if (now.includes(id)) setChosen(now.filter((x) => x !== id));
    else if (o.many <= 1) setChosen([id]);
    else if (now.length < o.many) setChosen([...now, id]);
  };
  /** One place after another; the first refusal stops the rest, and those it reached aren't chosen any more. */
  const send = async (): Promise<Answered> => {
    const sent: string[] = [];
    const say = note().trim();
    for (const p of n.places().filter((x) => chosen().includes(x.id))) {
      const r = await (o.crosspost ? n.crosspost(props.item, p.id, title().trim()) : n.forward(props.item, p.id));
      if (!r.ok) return r;
      setChosen(chosen().filter((x) => x !== p.id));
      sent.push(p.within === null ? p.name : `#${p.name} · ${p.within.name}`);
      setDone(`Sent to ${listed(sent)}.`);
      if (say !== "") {
        const said = await n.say(p.id, say);
        if (!said.ok) return said;
      }
    }
    setNote("");
    return { ok: true };
  };
  const heading = o.heading === "" ? o.label : o.heading;
  return (
    <Modal label={heading} class="share-to-dialog" onClose={n.close}>
      <form class="share-to-body" onSubmit={(e) => { e.preventDefault(); void sharing.attempt(send()); }}>
        <h2>{heading}</h2>
        <Show when={o.crosspost}>
          <label class="share-to-title">
            <span>Title</span>
            <input value={title()} maxLength={300} onInput={(e) => setTitle(e.currentTarget.value)} />
          </label>
        </Show>
        <label class="share-to-search">
          {n.icon("search")}
          <input type="search" placeholder={o.search} aria-label={o.search} value={query()} onInput={(e) => setQuery(e.currentTarget.value)} />
        </label>
        <ul class="share-to-places" aria-label="Where to">
          <For each={shown()} fallback={<li class="share-to-none">No places match.</li>}>
            {(p) => {
              const on = () => chosen().includes(p.id);
              const pictured = () => p.within ?? p;
              return (
                <li class="share-to-place" data-chosen={on() ? "" : undefined}>
                  <label>
                    <Avatar id={pictured().id} name={pictured().name} size={32} src={pictured().picture} />
                    <span class="share-to-place-words">
                      <span class="share-to-place-name">
                        <Show when={p.within !== null}>{n.icon("hash")}</Show>
                        {p.name}
                      </span>
                      <Show when={p.within}>{(w) => <span class="share-to-place-within">{w().name}</span>}</Show>
                    </span>
                    <input type={o.many > 1 ? "checkbox" : "radio"} name="share-to" checked={on()} disabled={!on() && o.many > 1 && chosen().length >= o.many} onChange={() => { pick(p.id); }} />
                  </label>
                </li>
              );
            }}
          </For>
        </ul>
        <Show when={source()}>
          {(s) => (
            <blockquote class="share-to-preview">
              <Show when={words(s().item) || called(s().item)}>{(text) => <p>{text()}</p>}</Show>
              <Show when={filesOf(s()).length > 0}>
                <span class="share-to-preview-files">
                  {n.icon("file")} {filesOf(s()).join(", ")}
                </span>
              </Show>
            </blockquote>
          )}
        </Show>
        <Show when={o.note !== ""}>
          <input class="share-to-note" placeholder={o.note} aria-label={o.note} value={note()} onInput={(e) => setNote(e.currentTarget.value)} />
        </Show>
        <div class="share-to-bar">
          <Show when={done()}>{(d) => <p class="share-to-done" role="status">{d()}</p>}</Show>
          <Failed reason={sharing.failed()} />
          <button type="submit" class="primary share-to-send" disabled={chosen().length === 0 || (o.crosspost && title().trim() === "")}>
            {o.send}
          </button>
        </div>
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </form>
    </Modal>
  );
}
