/**
 * One item opened over the page, as a photo site opens a post: drawn whole, by the space's own item
 * tree (the stylesheet lays the picture beside the rest), with the previous and next of what it was
 * opened from. Closes on Escape, a press outside, or its button.
 */
import { Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Ready } from "../../public/common.tsx";
import type { Loaded } from "../../public/space/read.ts";
import { Modal } from "../../public/space/surface.tsx";

export interface PostModalNeeds {
  /** The item open, if any. */
  open: () => Key | null;
  /** The items it was opened among, in order, for stepping. */
  among: () => readonly Key[];
  /** The item itself, null in it where it's gone. */
  item: () => Loaded<Row | null>;
  go: (item: Key) => void;
  close: () => void;
  /** `opened`: drawn as the one item opened on its own. */
  drawItem: (row: Row, depth: number, opened: boolean) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function postModal(_o: unknown, n: PostModalNeeds) {
  return { draw: () => <Show when={n.open() !== null}><Opened n={n} /></Show> };
}

function Opened(props: { n: PostModalNeeds }) {
  const { n } = props;
  const at = () => { const id = n.open(); return id === null ? -1 : n.among().indexOf(id); };
  const step = (by: number) => {
    const next = at() < 0 ? undefined : n.among()[at() + by];
    if (next !== undefined) n.go(next);
  };
  /** Keys pressed while writing move in what's written. */
  const writing = (e: KeyboardEvent) => e.composedPath().some((x) => x instanceof HTMLElement && (x.isContentEditable || x.matches("input, textarea")));
  return (
    <Modal label="Post" class="post-modal" onClose={n.close}>
      <div class="post-modal-body" tabIndex={-1} ref={(el) => { queueMicrotask(() => { el.focus({ preventScroll: true }); }); }} onKeyDown={(e) => { if (writing(e)) return; if (e.key === "ArrowLeft") step(-1); if (e.key === "ArrowRight") step(1); }}>
        <Ready load={n.item()}>
          {(item) => (
            <Show when={item?.thing} keyed fallback={<p class="problem">This post couldn't be opened.</p>}>
              {(id) => <Show when={item?.thing === id ? item : null}>{(row) => n.drawItem(row(), 0, true)}</Show>}
            </Show>
          )}
        </Ready>
      </div>
      <Show when={at() > 0}>
        <button type="button" class="post-modal-step" data-step="previous" aria-label="Previous post" onClick={() => { step(-1); }}>
          {n.icon("back")}
        </button>
      </Show>
      <Show when={at() >= 0 && at() < n.among().length - 1}>
        <button type="button" class="post-modal-step" data-step="next" aria-label="Next post" onClick={() => { step(1); }}>
          {n.icon("forward")}
        </button>
      </Show>
      <button type="button" class="close post-modal-close" aria-label="Close" onClick={() => { n.close(); }}>
        {n.icon("close")}
      </button>
    </Modal>
  );
}
