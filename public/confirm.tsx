/**
 * Asking before an action goes ahead: a question with what pressing yes does, answered later. Any
 * action may opt in by asking first; the dialog is drawn wherever the asker's `Dialog` is placed.
 * One question is open at a time; asking again while one is open answers the open one "no".
 * Escape, a press outside and Cancel answer "no".
 */
import { createSignal, onMount, Show } from "solid-js";
import { dismissed } from "./space/surface.tsx";

export interface Question {
  title: string;
  /** What will happen, in a sentence. */
  body: string;
  /** The button that goes ahead: "Kick", "Ban", "Remove". */
  yes: string;
  /** Whether going ahead loses something that can't simply be undone, for the stylesheet (`data-grave`). */
  grave: boolean;
}

export interface Asker {
  ask: (q: Question) => Promise<boolean>;
  /** Draws the open question, if any. */
  Dialog: () => ReturnType<typeof Show>;
}

export function createAsker(): Asker {
  const [open, setOpen] = createSignal<{ q: Question; answer: (yes: boolean) => void } | null>(null);
  const answer = (yes: boolean) => {
    const o = open();
    setOpen(null);
    o?.answer(yes);
  };
  const ask = (q: Question) =>
    new Promise<boolean>((resolve) => {
      open()?.answer(false);
      setOpen({ q, answer: resolve });
    });
  const Dialog = () => <Show when={open()}>{(o) => <Asking q={o().q} answer={answer} />}</Show>;
  return { ask, Dialog };
}

function Asking(props: { q: Question; answer: (yes: boolean) => void }) {
  let box!: HTMLDivElement;
  let yes!: HTMLButtonElement;
  onMount(() => {
    dismissed(box, () => {
      props.answer(false);
    });
    yes.focus();
  });
  return (
    <div class="confirm-backdrop" data-surface="backdrop" data-state="open">
      <div ref={box} class="confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body" data-surface="modal" data-state="open" data-grave={props.q.grave ? "" : undefined}>
        <h2 id="confirm-title" class="confirm-title">{props.q.title}</h2>
        <p id="confirm-body" class="confirm-body">{props.q.body}</p>
        <div class="confirm-actions">
          <button type="button" class="confirm-no" onClick={() => { props.answer(false); }}>
            Cancel
          </button>
          <button ref={yes} type="button" class="confirm-yes" onClick={() => { props.answer(true); }}>
            {props.q.yes}
          </button>
        </div>
      </div>
    </div>
  );
}
