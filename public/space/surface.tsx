/**
 * Surfaces opened over a space: a popout beside what opened it, and a modal over everything. Both
 * close on Escape and on a press outside (interact's `dismiss`), take focus as they open and give it
 * back to what opened them; a modal keeps Tab inside it. They carry `data-surface` and the box they
 * opened from (`--from-x`, `--from-y`, viewport px) for the stylesheet to animate from; nothing here
 * animates.
 */
import { createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { dismiss } from "@pterror/interact-list";

export interface From {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The box of the element an event came from, to open a surface beside it. */
export function fromEvent(e: Event): From | null {
  const el = e.currentTarget;
  if (!(el instanceof Element)) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** The surfaces open now, in the order they opened. */
const open: HTMLElement[] = [];

/**
 * Closes on Escape or a press outside `box` and `inside` (the button that opened it, say), and gives
 * focus back to what had it when it goes. Only the surface opened last closes so: a press on a
 * surface over it (a question it asked) leaves it open.
 */
/** The element with focus, inside whichever shadow roots hold it: the document's own names only their host. */
export function focused(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

export function dismissed(box: HTMLElement, onClose: () => void, inside: readonly HTMLElement[] = []): void {
  const back = focused();
  open.push(box);
  // keybinds' overlay rule: the page's bindings (Escape to mark read, j and k) don't hear keys pressed in it.
  box.dataset.keybindsModal = "";
  box.setAttribute("open", "");
  // Focus moves into what opened, unless something in it took focus as it was drawn (a field that focuses itself).
  requestAnimationFrame(() => {
    const at = focused();
    if (!(at instanceof Node && box.contains(at))) box.focus({ preventScroll: true });
  });
  const stop = dismiss({
    elements: [box, ...inside],
    to: (v) => {
      if (!v && open.at(-1) === box) onClose();
    },
  });
  onCleanup(() => {
    stop();
    open.splice(open.indexOf(box), 1);
    if (back instanceof HTMLElement) back.focus();
  });
}

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside a modal surface: from its last control to its first, and back. */
function trap(e: KeyboardEvent): void {
  if (e.key !== "Tab" || !(e.currentTarget instanceof HTMLElement)) return;
  const box = e.currentTarget;
  const all = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0 && el.closest("[inert]") === null);
  const first = all[0];
  const last = all.at(-1);
  if (first === undefined || last === undefined) return;
  const at = focused();
  if (e.shiftKey && (at === first || at === box)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && at === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Where a popout of this size goes beside `from`: to its right, else its left, kept inside the window. */
function place(from: From, w: number, h: number): { left: number; top: number } {
  const gap = 8;
  const right = from.x + from.w + gap;
  const left = right + w <= innerWidth ? right : Math.max(gap, from.x - gap - w);
  const top = Math.min(Math.max(gap, from.y), Math.max(gap, innerHeight - h - gap));
  return { left, top };
}

export function Popout(props: { from: From | null; label: string; class: string; onClose: () => void; children: JSX.Element }) {
  let box!: HTMLDivElement;
  const [at, setAt] = createSignal<{ left: number; top: number } | null>(null);
  onMount(() => {
    dismissed(box, () => {
      props.onClose();
    });
    const from = props.from;
    if (from === null) return;
    const r = box.getBoundingClientRect();
    // Fixed inside a space resolves against the space's frame (its containment makes it the containing block), the host's parent.
    const root = box.getRootNode();
    const frame = (root instanceof ShadowRoot ? root.host.parentElement : null)?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const p = place(from, r.width, r.height);
    setAt({ left: p.left - frame.left, top: p.top - frame.top });
  });
  const style = (): JSX.CSSProperties => {
    const a = at();
    const from = props.from;
    return {
      ...(a === null ? { visibility: "hidden" } : { left: `${String(a.left)}px`, top: `${String(a.top)}px` }),
      ...(from === null ? {} : { "--from-x": `${String(from.x)}px`, "--from-y": `${String(from.y)}px` }),
    };
  };
  return (
    <div ref={box} class={`popout ${props.class}`} role="dialog" aria-label={props.label} tabIndex={-1} data-surface="popout" data-state="open" style={style()}>
      <section class="surface-content">{props.children}</section>
    </div>
  );
}

export function Modal(props: { label: string; class: string; onClose: () => void; children: JSX.Element }) {
  let box!: HTMLDivElement;
  onMount(() => {
    dismissed(box, () => {
      props.onClose();
    });
  });
  return (
    <div class="modal-backdrop" data-surface="backdrop" data-state="open">
      <div class="modal-stage">
        <div ref={box} class={`modal ${props.class}`} role="dialog" aria-modal="true" aria-label={props.label} tabIndex={-1} onKeyDown={trap} data-surface="modal" data-state="open">
          <section class="surface-content">{props.children}</section>
        </div>
      </div>
    </div>
  );
}
