/**
 * A menu or popover opened by a button, as browsers' and platforms' menus behave: a press on the
 * button opens it, and it stays open until something in it is chosen (the caller closes it), Escape
 * is pressed, there's a press outside it, or focus moves somewhere outside it. Moving the pointer
 * away never closes it.
 *
 * It is shown with interact's `popover`, in the top layer, so a space's frame doesn't clip it, and
 * kept inside the window by `inView`; `dismiss` closes it on Escape and outside presses, and
 * `focusWhen` moves focus into it as it opens. A panel whose role is `menu` opens with its first
 * item focused, and the arrow keys, Home and End move among its items (`roving`), as the WAI-ARIA
 * Authoring Practices' menu does. The panel element must be drawn whether or not it's
 * open, with `popover="manual"` so it is hidden from its first render, before `popover` takes it
 * over.
 */
import { createEffect, createSignal, onCleanup, onMount, type Accessor } from "solid-js";
import { cell, dismiss, focusWhen, inView, popover } from "@pterror/interact-list";
import { roving } from "./roving.ts";
import { dismissed, focused } from "./space/surface.tsx";

const MENU_ITEMS = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]';

/** The element with focus in `el`'s own root (the document, or the shadow root `el` is drawn in). */
function focusedIn(el: HTMLElement): Element | null {
  const root = el.getRootNode();
  return root instanceof ShadowRoot || root instanceof Document ? root.activeElement : null;
}

export interface Menu<B extends HTMLElement, P extends HTMLElement> {
  open: Accessor<boolean>;
  set: (open: boolean) => void;
  toggle: () => void;
  /** Refs for the button and the panel. */
  button: (el: B) => void;
  panel: (el: P) => void;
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

export function createMenu<B extends HTMLElement = HTMLButtonElement, P extends HTMLElement = HTMLElement>(side: "below" | "right" | "left" | "center" = "below"): Menu<B, P> {
  const open = cell(false);
  const [shown, setShown] = createSignal(false);
  const [button, setButton] = createSignal<B | null>(null);
  const [panel, setPanel] = createSignal<P | null>(null);
  onCleanup(open.watch(() => { setShown(open.get()); }));
  createEffect(() => {
    const element = panel();
    const anchor = button();
    if (element === null || anchor === null) return;
    const stops = [
      popover({ element, anchor, open, side }),
      inView({ element, open }),
      focusWhen({ element, when: open }),
      dismiss({ elements: [element, anchor], to: open.set }),
      focusAway([element, anchor], () => { open.set(false); }),
      // Closed with focus inside it (or lost with what held it), focus goes back to its button; a close by focus moving elsewhere leaves it there.
      open.watch(() => {
        if (open.get()) return;
        const at = focused();
        if (at === null || at === document.body || element.contains(at)) anchor.focus();
      }),
    ];
    if (element.getAttribute("role") === "menu") {
      stops.push(roving(element, { items: MENU_ITEMS, orientation: "vertical", untabbable: true }));
      // As a menu does, it opens with its first item focused, once that item is drawn.
      stops.push(open.watch(() => {
        if (open.get()) requestAnimationFrame(() => { if (focusedIn(element) === element) element.querySelector<HTMLElement>(MENU_ITEMS)?.focus(); });
      }));
    }
    onCleanup(() => {
      for (const stop of stops) stop();
    });
  });
  return { open: shown, set: open.set, toggle: () => { open.set(!open.get()); }, button: setButton, panel: setPanel };
}

/**
 * A menu drawn in place while it's open (not a popover), from `panel`'s ref: closes on Escape or a
 * press outside it and its `button`, gives focus back, opens with its first item focused, and moves
 * among its items by the arrow keys, as `createMenu`'s menus do.
 */
export function menuInPlace(panel: HTMLElement, button: HTMLElement | undefined, close: () => void): void {
  // Once it's in the page: an element from a template starts in another document, whose events never come.
  onMount(() => { dismissed(panel, close, button === undefined ? [] : [button]); });
  onCleanup(roving(panel, { items: MENU_ITEMS, orientation: "vertical", untabbable: true }));
  requestAnimationFrame(() => panel.querySelector<HTMLElement>(MENU_ITEMS)?.focus());
}
