/**
 * A menu or popover opened by a button, as browsers' and platforms' menus behave: a press on the
 * button opens it, and it stays open until something in it is chosen (the caller closes it), Escape
 * is pressed, there's a press outside it, or focus moves somewhere outside it. Moving the pointer
 * away never closes it.
 *
 * It is shown with interact's `popover`, in the top layer, so a space's frame doesn't clip it;
 * `dismiss` closes it on Escape and outside presses, and `focusWhen` moves focus into it as it opens.
 * The panel element must be drawn whether or not it's open, with `popover="manual"` so it is hidden
 * from its first render, before `popover` takes it over.
 */
import type { RefObject } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { cell, dismiss, focusWhen, popover } from "@pterror/interact-list";

export interface Menu<B extends HTMLElement, P extends HTMLElement> {
  open: boolean;
  set: (open: boolean) => void;
  toggle: () => void;
  button: RefObject<B>;
  panel: RefObject<P>;
}

/** Closes when focus leaves for an element outside `elements`; a focus that goes nowhere (a press on nothing focusable) is left to `dismiss`. */
function focusAway(elements: readonly HTMLElement[], close: () => void): () => void {
  const left = (e: FocusEvent) => {
    const to = e.relatedTarget;
    if (to instanceof Node && !elements.some((el) => el.contains(to))) close();
  };
  for (const el of elements) el.addEventListener("focusout", left);
  return () => {
    for (const el of elements) el.removeEventListener("focusout", left);
  };
}

export function useMenu<B extends HTMLElement = HTMLButtonElement, P extends HTMLElement = HTMLElement>(side: "below" | "right" | "center" = "below"): Menu<B, P> {
  const open = useMemo(() => cell(false), []);
  const [shown, setShown] = useState(false);
  const button = useRef<B>(null);
  const panel = useRef<P>(null);
  const wired = useRef<{ element: P; anchor: B; stop: () => void } | null>(null);
  // After every render, since the button and panel may be drawn later than the first one.
  useEffect(() => {
    const element = panel.current;
    const anchor = button.current;
    const w = wired.current;
    if (w?.element === element && w.anchor === anchor) return;
    w?.stop();
    wired.current = null;
    if (!element || !anchor) return;
    const stops = [
      open.watch(() => { setShown(open.get()); }),
      popover({ element, anchor: side === "below" ? onScreen(anchor, element) : anchor, open, side }),
      focusWhen({ element, when: open }),
      dismiss({ elements: [element, anchor], to: open.set }),
      focusAway([element, anchor], () => { open.set(false); }),
    ];
    wired.current = {
      element,
      anchor,
      stop: () => {
        for (const stop of stops) stop();
      },
    };
  });
  useEffect(
    () => () => {
      wired.current?.stop();
      wired.current = null;
    },
    [],
  );
  return { open: shown, set: open.set, toggle: () => { open.set(!open.get()); }, button, panel };
}

/** Below `button`, moved left or above as far as it takes to keep `panel` in the viewport. */
function onScreen(button: HTMLElement, panel: HTMLElement) {
  return {
    getBoundingClientRect: () => {
      const b = button.getBoundingClientRect();
      const h = panel.offsetHeight || 320;
      const w = panel.offsetWidth || 300;
      const top = b.bottom + h + 8 <= innerHeight ? b.bottom + 4 : Math.max(8, b.top - h - 4);
      const left = Math.max(8, Math.min(b.left, innerWidth - w - 8));
      return { left, right: left, top, bottom: top };
    },
  };
}
