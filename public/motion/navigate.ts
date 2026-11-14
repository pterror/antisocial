/**
 * Moving between pages as a same-document view transition: the page area slides and fades (back
 * the other way, another site grows in), and what was pressed morphs into its counterpart on the
 * new page (an avatar into a profile's header, a post into its own page). Elements opt in with
 * `data-morph="<what>:<id>"`; the counterpart is the largest element on the new page with the same
 * value.
 *
 * The transition is scoped to the element holding the page, so the shell around it (tabs, address
 * bar) stays live and current while the page changes.
 *
 * Spaces are drawn in shadow roots, and in this Chromium a `view-transition-name` inside a shadow
 * root takes no part in a transition scoped outside that root (the document, or the shadow host);
 * only a transition started on an element inside the root sees it. A navigation replaces the
 * space's root, so the morph is carried by light-DOM proxies inside the scope: a copy of the pressed
 * element over it in the old page, a copy of its counterpart over that in the new one, both named
 * `morph`.
 */
import { reduced } from "./motion.ts";

export type Navigation = "forward" | "back" | "site";

/** How long a press stays the source of the next navigation's morph, in ms. */
const SOURCE_MS = 1500;
/** How long the old page is held while the new one draws, in ms; past this the transition runs with what's there. */
const SETTLE_MS = 350;
/** How long after a transition ends a press begun under it may still end in a click, in ms. */
const PRESS_MS = 1000;

let source: { key: string; el: HTMLElement; at: number } | null = null;
let running: ViewTransition | null = null;

/** Remembers what each press lands on, for the navigation it may start. */
export function watchPresses(): void {
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = e.composedPath().find((n): n is HTMLElement => n instanceof HTMLElement && n.dataset.morph !== undefined);
      source = el?.dataset.morph === undefined ? null : { key: el.dataset.morph, el, at: performance.now() };
    },
    { capture: true },
  );
}

/** Every element matching `sel` under `root`, through every shadow root. */
function deepAll(root: ParentNode, sel: string): HTMLElement[] {
  const out = [...root.querySelectorAll<HTMLElement>(sel)];
  for (const el of root.querySelectorAll("*")) if (el.shadowRoot) out.push(...deepAll(el.shadowRoot, sel));
  return out;
}

function counterpart(page: Element, key: string): HTMLElement | null {
  let best: HTMLElement | null = null;
  let area = 0;
  for (const el of deepAll(page, `[data-morph="${CSS.escape(key)}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width * r.height > area && r.bottom > 0 && r.top < innerHeight) {
      best = el;
      area = r.width * r.height;
    }
  }
  return best;
}

/**
 * A copy of `el` drawn where it is, outside its shadow root, looking as it does: inside a shadow
 * root of its own with the same sheets, and inside shallow copies of its ancestors made
 * `display: contents`, so every selector that matched it still does and what it inherits still
 * reaches it, while none of the ancestors draws a box. Costs a copy per ancestor, not per property.
 */
function proxyOf(el: HTMLElement, into: Element): HTMLElement | null {
  const copy = el.cloneNode(true);
  if (!(copy instanceof HTMLElement)) return null;
  const r = el.getBoundingClientRect();
  Object.assign(copy.style, { margin: "0", position: "static", transform: "none", visibility: "visible", boxSizing: "border-box", width: `${String(r.width)}px`, height: `${String(r.height)}px` });
  let wrapped: HTMLElement = copy;
  for (let a = el.parentElement; a !== null; a = a.parentElement) {
    const shell = a.cloneNode(false);
    if (!(shell instanceof HTMLElement)) break;
    shell.removeAttribute("id");
    shell.style.display = "contents";
    shell.append(wrapped);
    wrapped = shell;
  }
  const at = into.getBoundingClientRect();
  const proxy = document.createElement("div");
  proxy.className = "morph-proxy";
  proxy.setAttribute("aria-hidden", "true");
  Object.assign(proxy.style, { left: `${String(r.left - at.left)}px`, top: `${String(r.top - at.top)}px`, width: `${String(r.width)}px`, height: `${String(r.height)}px` });
  const home = el.getRootNode();
  if (home instanceof ShadowRoot) {
    const root = proxy.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [...home.adoptedStyleSheets];
    root.append(wrapped);
  } else {
    proxy.append(wrapped);
  }
  into.append(proxy);
  return proxy;
}

const tick = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Waits until the new page has drawn what it's waiting for, `SETTLE_MS` has passed, or `cut` says to stop. */
async function settled(page: () => Element | null, cut: () => boolean): Promise<void> {
  const end = performance.now() + SETTLE_MS;
  // A part that loads only once another has shows its own loading a moment later, so the page is settled when it's been quiet twice running.
  let quiet = false;
  await tick(0);
  while (performance.now() < end && !cut()) {
    const p = page();
    const done = p !== null && deepAll(p, ".loading, [aria-busy='true']").length === 0 && (p.querySelector(".space-host") === null || deepAll(p, ".space").length > 0);
    if (done && quiet) return;
    quiet = done;
    await tick(16);
  }
}

/**
 * Runs `update` as a view transition scoped to `scope`, an element inside a space's shadow root, so
 * `view-transition-name`s set inside that root morph (a photo into the post modal opened over it).
 * Where scoped transitions aren't supported, or motion is reduced, it just runs `update`.
 */
export function transitionWithin(scope: Element, update: () => void | Promise<void>): void {
  if (reduced() || !scoped(scope)) {
    void update();
    return;
  }
  scope.startViewTransition(update);
}

/** The element a person would press at `x, y`, through shadow roots. */
function deepAt(x: number, y: number): Element | null {
  let at = document.elementFromPoint(x, y);
  while (at?.shadowRoot) {
    const inner = at.shadowRoot.elementFromPoint(x, y);
    if (inner === null || inner === at) break;
    at = inner;
  }
  return at;
}

/**
 * While a scoped transition runs, presses in the scope land on an element around it once anything
 * in it is named (Chromium 157), so the page would be dead for the transition's length. A press
 * there ends the transition at once (`skip`), and the press (down, focus, up, click) is given again
 * to what's under it once the page is live.
 */
function holdPresses(scope: Element, skip: () => void): { pressed: () => boolean; release: () => void } {
  let pressed = false;
  let click: MouseEvent | null = null;
  let live = false;
  // A press begun under the transition clicks the element around the scope, even when it ends after the transition has.
  let pending = false;
  const replay = (c: MouseEvent) => {
    const at = deepAt(c.clientX, c.clientY);
    if (at === null) return;
    const init = { bubbles: true, cancelable: true, composed: true, clientX: c.clientX, clientY: c.clientY, button: c.button, ctrlKey: c.ctrlKey, metaKey: c.metaKey, shiftKey: c.shiftKey, altKey: c.altKey };
    at.dispatchEvent(new PointerEvent("pointerdown", init));
    at.dispatchEvent(new MouseEvent("mousedown", init));
    const focusable = at.closest("input, textarea, select, button, a[href], [contenteditable=\"true\"], [tabindex]");
    if (focusable instanceof HTMLElement) focusable.focus();
    at.dispatchEvent(new PointerEvent("pointerup", init));
    at.dispatchEvent(new MouseEvent("mouseup", init));
    at.dispatchEvent(new MouseEvent("click", init));
  };
  const missed = (e: MouseEvent) => {
    if (e.composedPath().includes(scope)) return false;
    const r = scope.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
  };
  const down = (e: PointerEvent) => {
    if (live || !missed(e)) return;
    pressed = true;
    pending = true;
    skip();
  };
  const up = (e: MouseEvent) => {
    if (!pending || !missed(e)) return;
    pending = false;
    document.removeEventListener("click", up, true);
    if (live) replay(e);
    else click = e;
  };
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("click", up, true);
  return {
    pressed: () => pressed,
    release: () => {
      live = true;
      document.removeEventListener("pointerdown", down, true);
      setTimeout(() => { document.removeEventListener("click", up, true); }, pending ? PRESS_MS : 0);
      if (click !== null) replay(click);
    },
  };
}

interface Scoped {
  startViewTransition: (update: () => void | Promise<void>) => ViewTransition;
}
const scoped = (el: Element): el is Element & Scoped => typeof (el as Partial<Scoped>).startViewTransition === "function";

/**
 * Runs `update`, which changes what the page shows, as a view transition scoped to `scope`, which
 * holds the page and outlives it. `page` finds the page once it's changed. Without scoped view
 * transitions, or with motion reduced, it just runs `update`. A navigation started while one runs
 * skips that one to its end.
 */
export function transition(update: () => void, how: Navigation, scope: Element | null, page: () => Element | null): void {
  running?.skipTransition();
  const from = source !== null && performance.now() - source.at < SOURCE_MS && source.el.isConnected ? source : null;
  source = null;
  if (scope === null || reduced() || !scoped(scope) || !(scope instanceof HTMLElement)) {
    update();
    return;
  }
  const old = from === null ? null : proxyOf(from.el, scope);
  let after: HTMLElement | null = null;
  let hidden: HTMLElement | null = null;
  scope.dataset.navigation = how;
  const held = holdPresses(scope, () => running?.skipTransition());
  const t = scope.startViewTransition(async () => {
    // Taken out of the transition but kept laid out until it ends: Chromium 157 checks the old
    // element's layout object in the frames after the old state's capture, and aborts ("Prepaint
    // layout check failed") when it's gone.
    if (old !== null) {
      old.style.viewTransitionName = "none";
      old.style.visibility = "hidden";
    }
    update();
    await settled(page, held.pressed);
    const p = page();
    const target = from === null || p === null ? null : counterpart(p, from.key);
    if (target !== null) {
      after = proxyOf(target, scope);
      hidden = target;
      target.style.visibility = "hidden";
    }
  });
  running = t;
  // A transition can still be skipped (a press, a newer navigation); `update` has run either way.
  t.ready.catch(() => undefined);
  const end = () => {
    held.release();
    old?.remove();
    after?.remove();
    if (hidden !== null) hidden.style.visibility = "";
    if (running === t) {
      running = null;
      delete scope.dataset.navigation;
    }
  };
  t.finished.then(end, end);
}
