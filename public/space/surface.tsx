/**
 * Surfaces opened over a space: a popout beside what opened it, and a modal over everything. Both
 * close on Escape and on a press outside, and give focus back to what opened them. They carry
 * `data-surface` and the box they opened from (`--from-x`, `--from-y`, viewport px) for the
 * stylesheet to animate from; nothing here animates.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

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

function useDismiss(onClose: () => void) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const press = (e: PointerEvent) => {
      const el = box.current;
      if (el !== null && !e.composedPath().includes(el)) onClose();
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", press, true);
      if (back instanceof HTMLElement) back.focus();
    };
  }, []);
  return box;
}

/** Where a popout of this size goes beside `from`: to its right, else its left, kept inside the window. */
function place(from: From, w: number, h: number): { left: number; top: number } {
  const gap = 8;
  const right = from.x + from.w + gap;
  const left = right + w <= innerWidth ? right : Math.max(gap, from.x - gap - w);
  const top = Math.min(Math.max(gap, from.y), Math.max(gap, innerHeight - h - gap));
  return { left, top };
}

export function Popout(props: { from: From | null; label: string; class: string; onClose: () => void; children: ComponentChildren }) {
  const box = useDismiss(props.onClose);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || props.from === null) return;
    const r = el.getBoundingClientRect();
    // Fixed inside a space resolves against the space's frame (its containment makes it the containing block), the host's parent.
    const root = el.getRootNode();
    const frame = (root instanceof ShadowRoot ? root.host.parentElement : null)?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const p = place(props.from, r.width, r.height);
    setAt({ left: p.left - frame.left, top: p.top - frame.top });
  }, [props.from?.x, props.from?.y]);
  const style = {
    ...(at === null ? { visibility: "hidden" } : { left: `${String(at.left)}px`, top: `${String(at.top)}px` }),
    ...(props.from === null ? {} : { "--from-x": `${String(props.from.x)}px`, "--from-y": `${String(props.from.y)}px` }),
  };
  return (
    <div ref={box} class={`popout ${props.class}`} role="dialog" aria-label={props.label} data-surface="popout" data-state="open" style={style}>
      {props.children}
    </div>
  );
}

export function Modal(props: { label: string; class: string; onClose: () => void; children: ComponentChildren }) {
  const box = useDismiss(props.onClose);
  return (
    <div class="modal-backdrop" data-surface="backdrop" data-state="open">
      <div ref={box} class={`modal ${props.class}`} role="dialog" aria-modal="true" aria-label={props.label} data-surface="modal" data-state="open">
        {props.children}
      </div>
    </div>
  );
}
