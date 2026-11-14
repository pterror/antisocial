/**
 * One item opened over the page, as a photo site opens a post: drawn whole, by the space's own item
 * tree (the stylesheet lays the picture beside the rest), with the previous and next of the place it
 * was opened from. Closes on Escape, a press outside, or its button.
 */
import { Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { Ready } from "../../common.tsx";
import { createRead, readyValue } from "../read.ts";
import { Modal } from "../surface.tsx";

export interface PostModalNeeds {
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** The item open, if any. */
  open: () => string | null;
  /** The items it was opened among, in order, for stepping. */
  among: () => readonly string[];
  go: (item: string) => void;
  close: () => void;
  /** `opened`: drawn as the one item opened on its own. */
  drawItem: (item: Thing, depth: number, opened: boolean) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function postModal(_o: unknown, n: PostModalNeeds) {
  return { draw: () => <Show when={n.open()}>{(id) => <Opened n={n} id={id()} />}</Show> };
}

function Opened(props: { n: PostModalNeeds; id: string }) {
  const { n } = props;
  const item = createRead(n.changes, n.thing, () => [props.id, 2]);
  const at = () => n.among().indexOf(props.id);
  const step = (by: number) => {
    const next = n.among()[at() + by];
    if (next !== undefined) n.go(next);
  };
  return (
    <Modal label="Post" class="post-modal" onClose={n.close}>
      <div class="post-modal-body" onKeyDown={(e) => { if (e.key === "ArrowLeft") step(-1); if (e.key === "ArrowRight") step(1); }}>
        <Ready load={item()}>{(t) => n.drawItem(t, 0, true)}</Ready>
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
      <Show when={readyValue(item()) === null && item().state === "error"}>
        <p class="problem">This post couldn't be opened.</p>
      </Show>
    </Modal>
  );
}
