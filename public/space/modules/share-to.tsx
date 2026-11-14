/**
 * Putting an item into other places: in each, a new item made by the viewer, from the same parts
 * every kind of sharing is made of. Which parts is the composition's:
 *
 * - `copy`: the source's props copied into the new item (a snapshot; none for a pure reference). A
 *   blob prop, and every file `attachments` declares, is copied by its bytes: read as the sharer,
 *   through the scope it was attached to, and attached to the new item again. A file the sharer may
 *   not read is left out, and said;
 * - `relate`: relations from the new item to the source (`includes` draws it in the new item's
 *   place and lets the source's own readers decide who sees it; `reposts` draws it inside, quoted);
 * - `provenance`: readers of a record, born in the new item, of where it came from (a label copied
 *   from the source's place, and a relation to the source); none, and no record is made;
 * - `title`: whether the sharer writes a title of their own;
 * - `note`: a message of the sharer's own sent after the new item in each place, if they write one;
 * - `many`: how many places it can go to at once.
 *
 * Discord's Forward is a copy with provenance its readers see, to several places, with a note; a
 * Reddit crosspost is a titled post quoting the source; a reblog without words is a reference.
 */
import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import { textOf, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
import { Modal } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export const shareToOptions = options({
  label: opt.text("Share"),
  /** Over the dialog; empty for the label. */
  heading: opt.text(""),
  /** Kinds of place offered to put it in. */
  kinds: opt.texts(["place.channel", "place.chat"]),
  /** Kinds of space an offered place may lie in, named beside it ("#general · pond people"). */
  within: opt.texts(["place.server"]),
  copy: opt.texts([]),
  relate: opt.texts(["includes"]),
  /** Principals reading the provenance record; `{into}` is the place it's put in, `{from}` the place it came from. */
  provenance: opt.texts([]),
  title: opt.bool(false),
  /** The field for a note sent with it, by its placeholder; empty for none. */
  note: opt.text(""),
  many: opt.int(1),
  search: opt.text("Search"),
  send: opt.text("Send"),
});

export type ShareToOptions = ReturnType<typeof shareToOptions.decode>;
export const decodeShareTo = (o: Obj): ShareToOptions => shareToOptions.decode(o);

/** What sharing does with, as a program would: act, read a blob as the sharer, attach bytes. */
export interface Sharing {
  act: (action: Action) => Promise<Outcome>;
  /** The bytes of `prop` on `scope` as the sharer may read them; null when they may not, or they aren't there. */
  bytes: (scope: string, prop: string) => Promise<Blob | null>;
  attach: (scope: string, prop: string, bytes: Blob) => Promise<Outcome>;
}

export interface ShareToNeeds extends Sharing {
  changes: (listener: () => void) => () => void;
  held: (kind: string, depth: number) => Promise<Thing[]>;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** The item being shared, while the dialog is open. */
  sharing: () => string | null;
  open: (item: string) => void;
  close: () => void;
  /** The place the items being shared are shown in, which the provenance record names. */
  here: () => Thing | null;
  /** Where a place lies, in words ("#general · pond people"). */
  placeName: (place: Thing) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function shareTo(o: ShareToOptions, n: ShareToNeeds) {
  return {
    item: (item: Thing, depth: number) =>
      depth > 0 ? null : (
        <button type="button" class="share-to" data-tool="share" onClick={() => { n.open(item.id); }}>
          {n.icon("share")} <span class="share-to-label">{o.label}</span>
        </button>
      ),
    draw: () => <Show when={n.sharing()}>{(id) => <Dialog o={o} n={n} item={id()} />}</Show>,
  };
}

type Make = Extract<Action, { do: "make" }>;

const isBlob = (v: Json | undefined): boolean => typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.blob === "string" && typeof v.type === "string";

/** The files `attachments` declares, as they're kept: each with the blob prop its bytes are in. */
const declared = (v: Json | undefined): { prop: string; name: string; decl: Json }[] =>
  Array.isArray(v) ? v.flatMap((a) => (typeof a === "object" && a !== null && !Array.isArray(a) && typeof a.prop === "string" ? [{ prop: a.prop, name: typeof a.name === "string" ? a.name : a.prop, decl: a }] : [])) : [];

/**
 * The new item's parts, from the source and the options, as the actions that make them; the
 * provenance record is made in the new item once it exists. `bytes` are the blob props whose bytes
 * are to be attached to it again: props a blob is kept in aren't copied as values.
 */
export function shareActions(o: ShareToOptions, source: Thing, from: { id: string; label: string } | null, into: string, title: string): { item: Make; provenance: (made: string) => Make | null; bytes: { prop: string; name: string }[] } {
  const props: Record<string, Json> = {};
  const bytes: { prop: string; name: string }[] = [];
  for (const p of o.copy) {
    const v = source.props?.[p];
    if (v === undefined) continue;
    if (isBlob(v)) bytes.push({ prop: p, name: p });
    else props[p] = v;
    if (p === "attachments") for (const a of declared(v)) if (!bytes.some((b) => b.prop === a.prop)) bytes.push({ prop: a.prop, name: a.name });
  }
  if (o.title && title !== "") props.title = title;
  if (props.text === undefined) props.text = "";
  const item = make("message", { in: into, props, readers: [`read@${into}`], relations: o.relate.map((rel) => ({ rel, to: source.id })) });
  const provenance = (made: string) =>
    o.provenance.length === 0
      ? null
      : make("provenance", {
          in: made,
          props: { label: from?.label ?? "", at: source.at ?? 0 },
          readers: o.provenance.flatMap((p) => (p.includes("{from}") && from === null ? [] : [p.replaceAll("{into}", into).replaceAll("{from}", from?.id ?? "")])),
          relations: [{ rel: "source", to: source.id }],
        });
  return { item, provenance, bytes };
}

export type Shared = { ok: true; made: string; left: string[] } | { ok: false; reason: string };

/**
 * Shares `source` into `into` as the parts say, acting as a program would: each blob read as the
 * sharer and attached to the copy again; a file they may not read is left out of the copy (and of
 * its `attachments`) and named in `left`. Then the provenance record, then the note, if any.
 */
export async function share(o: ShareToOptions, n: Sharing, source: Thing, from: { id: string; label: string } | null, into: string, title: string, note: string): Promise<Shared> {
  const { item, provenance, bytes } = shareActions(o, source, from, into, title);
  const read = await Promise.all(bytes.map(async (b) => ({ ...b, blob: await n.bytes(source.id, b.prop) })));
  const left = read.filter((b) => b.blob === null);
  const files = item.props.attachments;
  const kept = left.length === 0 || !Array.isArray(files) ? item : { ...item, props: { ...item.props, attachments: declared(files).filter((a) => !left.some((l) => l.prop === a.prop)).map((a) => a.decl) } };
  const made = await n.act(kept);
  if (!made.ok) return made;
  if (made.made === undefined) return { ok: false, reason: "The node made nothing." };
  for (const b of read) {
    if (b.blob === null) continue;
    const ref = source.props?.[b.prop];
    const type = typeof ref === "object" && ref !== null && !Array.isArray(ref) && typeof ref.type === "string" ? ref.type : b.blob.type;
    const attached = await n.attach(made.made, b.prop, b.blob.type === type ? b.blob : new Blob([b.blob], { type }));
    if (!attached.ok) return attached;
  }
  const record = provenance(made.made);
  if (record !== null) {
    const recorded = await n.act(record);
    if (!recorded.ok) return recorded;
  }
  if (note.trim() !== "") {
    const said = await n.act(make("message", { in: into, props: { text: note.trim() }, readers: [`read@${into}`] }));
    if (!said.ok) return said;
  }
  return { ok: true, made: made.made, left: left.map((l) => l.name) };
}

interface Place {
  thing: Thing;
  name: string;
  /** The space it lies in, if any. */
  within: { id: string; name: string } | null;
}

const filesOf = (t: Thing): string[] => (t.typed?.kind === "message" ? t.typed.attachments.map((a) => a.name) : []);

const listed = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`);

function Dialog(props: { o: ShareToOptions; n: ShareToNeeds; item: string }) {
  const { o, n } = props;
  const source = createRead(n.changes, n.thing, () => [props.item, 2]);
  const kinds = () => [...o.kinds, ...o.within];
  const held = createRead(n.changes, (...ks: string[]) => Promise.all(ks.map((k) => n.held(k, 2))).then((all) => all.flat()), kinds);
  const places = createMemo((): Place[] => {
    const all = readyValue(held()) ?? [];
    const spaces = all.filter((t) => o.within.includes(t.kind ?? ""));
    return all
      .filter((t) => o.kinds.includes(t.kind ?? ""))
      .map((t) => {
        const space = spaces.find((s) => (s.contains ?? []).some((c) => c.id === t.id));
        const own = t.typed?.kind === "place" ? t.typed.name : "";
        return { thing: t, name: space === undefined || own === "" ? n.placeName(t) : own, within: space === undefined ? null : { id: space.id, name: space.typed?.kind === "place" ? space.typed.name : (space.name ?? "") } };
      });
  });
  const [query, setQuery] = createSignal("");
  const [chosen, setChosen] = createSignal<readonly string[]>([]);
  const [title, setTitle] = createSignal("");
  const [note, setNote] = createSignal("");
  const [done, setDone] = createSignal<string | null>(null);
  const sharing = useFailure();
  const shown = () => {
    const q = query().trim().toLowerCase();
    return q === "" ? places() : places().filter((p) => `${p.name} ${p.within?.name ?? ""}`.toLowerCase().includes(q));
  };
  const pick = (id: string) => {
    const now = chosen();
    if (now.includes(id)) setChosen(now.filter((x) => x !== id));
    else if (o.many <= 1) setChosen([id]);
    else if (now.length < o.many) setChosen([...now, id]);
  };
  const send = async (): Promise<Outcome> => {
    const s = readyValue(source());
    if (s === null) return { ok: false, reason: "That hasn't loaded yet. Try again in a moment." };
    if (!s.held) return { ok: false, reason: "You can't read that, so you can't share it." };
    const here = n.here();
    const to = places().filter((p) => chosen().includes(p.thing.id));
    const sent: string[] = [];
    const left = new Set<string>();
    for (const p of to) {
      const r = await share(o, n, s, here === null ? null : { id: here.id, label: n.placeName(here) }, p.thing.id, title().trim(), note());
      if (!r.ok) return r;
      sent.push(p.within === null ? p.name : `#${p.name} · ${p.within.name}`);
      for (const l of r.left) left.add(l);
    }
    setChosen([]);
    setNote("");
    setDone(`Sent to ${listed(sent)}.${left.size === 0 ? "" : ` ${listed([...left])} couldn't go with it: you can't read ${left.size === 1 ? "it" : "them"}.`}`);
    return { ok: true };
  };
  const heading = o.heading === "" ? o.label : o.heading;
  return (
    <Modal label={heading} class="share-to-dialog" onClose={n.close}>
      <form class="share-to-body" onSubmit={(e) => { e.preventDefault(); void sharing.attempt(send()); }}>
        <h2>{heading}</h2>
        <Show when={o.title}>
          <label class="share-to-title">
            <span>Title</span>
            <input value={title()} maxLength={300} onInput={(e) => setTitle(e.currentTarget.value)} />
          </label>
        </Show>
        <label class="share-to-search">
          {n.icon("search")}
          <input type="search" placeholder={o.search} aria-label={o.search} value={query()} onInput={(e) => setQuery(e.currentTarget.value)} />
        </label>
        <ul class="share-to-places" aria-label="Where to" aria-multiselectable={o.many > 1 ? "true" : undefined}>
          <For each={shown()} fallback={<li class="share-to-none">No places match.</li>}>
            {(p) => {
              const on = () => chosen().includes(p.thing.id);
              return (
                <li class="share-to-place" data-chosen={on() ? "" : undefined}>
                  <label>
                    <Show when={p.within} fallback={<Avatar id={p.thing.id} name={p.name} size={32} />}>{(w) => <Avatar id={w().id} name={w().name} size={32} />}</Show>
                    <span class="share-to-place-words">
                      <span class="share-to-place-name">
                        <Show when={p.within !== null}>{n.icon("hash")}</Show>
                        {p.name}
                      </span>
                      <Show when={p.within}>{(w) => <span class="share-to-place-within">{w().name}</span>}</Show>
                    </span>
                    <input type={o.many > 1 ? "checkbox" : "radio"} name="share-to" checked={on()} disabled={!on() && o.many > 1 && chosen().length >= o.many} onChange={() => { pick(p.thing.id); }} />
                  </label>
                </li>
              );
            }}
          </For>
        </ul>
        <Show when={readyValue(source())}>
          {(s) => (
            <blockquote class="share-to-preview">
              <Show when={textOf(s()) !== ""}>
                <p>{textOf(s())}</p>
              </Show>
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
          <button type="submit" class="primary share-to-send" disabled={chosen().length === 0 || (o.title && title().trim() === "")}>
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
