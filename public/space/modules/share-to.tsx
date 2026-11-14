/**
 * Putting an item into another place: a new item there, made by the viewer, from the same parts every
 * kind of sharing is made of. Which parts is the composition's:
 *
 * - `copy`: the source's props copied into the new item (a snapshot; none for a pure reference);
 * - `relate`: relations from the new item to the source (`includes` draws it in the new item's
 *   place and lets the source's own readers decide who sees it; `reposts` draws it inside, quoted);
 * - `provenance`: readers of a record, born in the new item, of where it came from (a label copied
 *   from the source's place, and a relation to the source); none, and no record is made;
 * - `title`: whether the sharer writes a title of their own.
 *
 * Discord's Forward is a copy with provenance its readers see; a Reddit crosspost is a titled post
 * quoting the source; a reblog without words is a reference.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { shareActions } from "../../../src/share.ts";
import type { Thing } from "../../things.ts";
import { Modal } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export const shareToOptions = options({
  label: opt.text("Share"),
  /** Kinds of place offered to put it in. */
  kinds: opt.texts(["place.channel", "place.chat"]),
  copy: opt.texts([]),
  relate: opt.texts(["includes"]),
  /** Principals reading the provenance record; `{into}` is the place it's put in, `{from}` the place it came from. */
  provenance: opt.texts([]),
  title: opt.bool(false),
});

export type ShareToOptions = ReturnType<typeof shareToOptions.decode>;
export const decodeShareTo = (o: Obj): ShareToOptions => shareToOptions.decode(o);

export interface ShareToNeeds {
  changes: (listener: () => void) => () => void;
  held: (kind: string, depth: number) => Promise<Thing[]>;
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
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

export { shareActions };

function Dialog(props: { o: ShareToOptions; n: ShareToNeeds; item: string }) {
  const { o, n } = props;
  const source = createRead(n.changes, n.thing, () => [props.item, 2]);
  const places = createRead(n.changes, (...kinds: string[]) => Promise.all(kinds.map((k) => n.held(k, 2))).then((all) => all.flat()), () => o.kinds);
  const [title, setTitle] = createSignal("");
  const [done, setDone] = createSignal<string | null>(null);
  const sharing = useFailure();
  const share = async (place: Thing): Promise<Outcome> => {
    const s = readyValue(source());
    if (s === null) return { ok: false, reason: "That hasn't loaded yet. Try again in a moment." };
    const here = n.here();
    const { item, provenance } = shareActions(o, s, here === null ? null : { id: here.id, label: n.placeName(here) }, place.id, title().trim());
    const made = await n.act(item);
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made nothing." };
    const record = provenance(made.made);
    if (record !== null) {
      const recorded = await n.act(record);
      if (!recorded.ok) return recorded;
    }
    setDone(n.placeName(place));
    return made;
  };
  return (
    <Modal label={o.label} class="share-to-dialog" onClose={n.close}>
      <div class="share-to-body">
        <h2>{o.label}</h2>
        <Show when={o.title}>
          <label class="share-to-title">
            <span>Title</span>
            <input value={title()} maxLength={300} onInput={(e) => setTitle(e.currentTarget.value)} />
          </label>
        </Show>
        <ul class="share-to-places" aria-label="Where to">
          <For each={readyValue(places()) ?? []}>
            {(p) => (
              <li class="share-to-place">
                <span class="share-to-place-name">{n.placeName(p)}</span>
                <button type="button" disabled={o.title && title().trim() === ""} onClick={() => { void sharing.attempt(share(p)); }}>
                  Send
                </button>
              </li>
            )}
          </For>
        </ul>
        <Show when={done()}>{(d) => <p class="share-to-done" role="status">Sent to {d()}.</p>}</Show>
        <Failed reason={sharing.failed()} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}

