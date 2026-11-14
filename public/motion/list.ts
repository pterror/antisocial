/**
 * Motion for lists: rows that arrive enter, rows that go collapse out, rows that move slide from
 * where they were (FLIP). For lists drawn by interact list's `render`, as facets and a mount; for
 * lists drawn by Preact, as `settle`, called after each render. Only transform and opacity animate.
 *
 * A row counts as arriving only when few arrive at once and it's near the list's start: a page of
 * history loading, or rows windowed in by scrolling, appear without motion.
 */
import { duration, easing, reduced } from "./motion.ts";

/** At most this many rows arriving together are animated in; more is a load, not an arrival. */
const ARRIVALS = 3;

const visible = (el: Element, within: Element): boolean => {
  const r = el.getBoundingClientRect();
  const v = within.getBoundingClientRect();
  return r.bottom > v.top && r.top < v.bottom && r.height > 0;
};

/** Slides `el` from `dx, dy` away to where it is. A slide already running continues from where it's drawn now. */
export function slide(el: HTMLElement, dx: number, dy: number): void {
  let x = dx;
  let y = dy;
  const running = el.getAnimations().filter((a) => a.id === "motion-move");
  if (running.length > 0) {
    const now = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    x += now.m41;
    y += now.m42;
    for (const a of running) a.cancel();
  }
  if (x === 0 && y === 0) return;
  const a = el.animate([{ transform: `translate(${String(x)}px, ${String(y)}px)` }, { transform: "none" }], { duration: duration(el, "--motion-spring-duration"), easing: easing(el, "--motion-spring") });
  a.id = "motion-move";
}

/** Animates `el` in, rising from below or dropping from above. */
export function enter(el: HTMLElement, from: "below" | "above"): void {
  const rise = from === "below" ? "var(--motion-rise)" : "calc(var(--motion-rise) * -1)";
  el.style.setProperty("--motion-enter-from", rise);
  el.dataset.enter = "";
  const done = () => {
    delete el.dataset.enter;
  };
  el.addEventListener("animationend", done, { once: true });
  setTimeout(done, duration(el, "--motion-spring-gentle-duration") + 100);
}

/** Draws a copy of a row that's gone where it was, collapsing out, then takes it away. */
function ghost(row: HTMLElement, list: HTMLElement, at: { top: number; left: number; width: number; height: number }): void {
  const copy = row.cloneNode(true);
  if (!(copy instanceof HTMLElement)) return;
  copy.classList.add("motion-ghost");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  delete copy.dataset.key;
  Object.assign(copy.style, { position: "absolute", top: `${String(at.top)}px`, left: `${String(at.left)}px`, width: `${String(at.width)}px`, height: `${String(at.height)}px`, margin: "0" });
  list.append(copy);
  const a = copy.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.97)" }], { duration: duration(list, "--motion-base"), easing: easing(list, "--motion-ease-exit"), fill: "forwards" });
  void a.finished.then(() => { copy.remove(); }, () => { copy.remove(); });
}

interface Seen {
  top: number;
  left: number;
  width: number;
  height: number;
  node: HTMLElement;
}

const lists = new WeakMap<HTMLElement, Map<string, Seen>>();

/**
 * For a list Preact draws: compares its rows (children with `data-key`) with where they were at the
 * last call and animates the difference. The first call for a list only remembers. The list is the
 * rows' containing block (`position: relative`).
 */
export function settle(list: HTMLElement): void {
  const before = lists.get(list);
  const now = new Map<string, Seen>();
  for (const row of list.children) {
    if (!(row instanceof HTMLElement) || row.dataset.key === undefined) continue;
    now.set(row.dataset.key, { top: row.offsetTop, left: row.offsetLeft, width: row.offsetWidth, height: row.offsetHeight, node: row });
  }
  lists.set(list, now);
  if (before === undefined || reduced()) return;
  const arrived = [...now.keys()].filter((k) => !before.has(k));
  const from = list.dataset.from === "end" ? "below" : "above";
  for (const [key, seen] of now) {
    const was = before.get(key);
    if (was === undefined) {
      if (arrived.length <= ARRIVALS) enter(seen.node, from);
    } else if (was.top !== seen.top || was.left !== seen.left) {
      slide(seen.node, was.left - seen.left, was.top - seen.top);
    }
  }
  for (const [key, was] of before) if (!now.has(key)) ghost(was.node, list, was);
}

/** A list facet, as interact list's `render` takes them. */
interface Facet<K> {
  apply: (key: K, element: Element) => void;
  watch: (listener: (keys?: readonly K[]) => void) => () => void;
}

interface Ranks<K> {
  rank: (key: K) => number | undefined;
  watchRanks: (listener: () => void) => () => void;
}

/** Rows that arrive near the list's start (rank 0 is the newest) rise or drop in. */
export function enterFacet<K>(ranks: Ranks<K>, from: "below" | "above"): Facet<K> {
  const seen = new Set<K>();
  let pending: { key: K; element: HTMLElement }[] = [];
  let armed = false;
  const flush = () => {
    const batch = pending;
    pending = [];
    if (armed && !reduced() && batch.length <= ARRIVALS) for (const { key, element } of batch) if ((ranks.rank(key) ?? ARRIVALS) < ARRIVALS) enter(element, from);
    if (batch.length > 0) armed = true;
  };
  return {
    apply(key, element) {
      if (seen.has(key) || !(element instanceof HTMLElement)) return;
      seen.add(key);
      if (pending.length === 0) queueMicrotask(flush);
      pending.push({ key, element });
    },
    watch: () => () => undefined,
  };
}

/** Rows whose rank changed slide from where they were drawn to where `place` puts them now. */
export function moveFacet<K>(ranks: Ranks<K>, scroller: Element): Facet<K> {
  const last = new WeakMap<Element, { rank: number; top: number }>();
  const look = (key: K, element: Element) => {
    if (!(element instanceof HTMLElement)) return;
    const rank = ranks.rank(key);
    const top = parseFloat(element.style.top);
    if (rank === undefined || !Number.isFinite(top)) return;
    const was = last.get(element);
    last.set(element, { rank, top });
    if (was !== undefined && was.rank !== rank && was.top !== top && !reduced() && visible(element, scroller)) slide(element, 0, was.top - top);
  };
  return {
    // `place` sets the row's top in the same pass; it's read once the pass is over.
    apply(key, element) {
      queueMicrotask(() => { look(key, element); });
    },
    watch: (listener) => ranks.watchRanks(() => { listener(); }),
  };
}

interface Mount<K> {
  put: (key: K, element: Element, before: Element | undefined) => void;
  remove: (element: Element) => void;
}

/** A mount whose removed rows, if they were in view, collapse out where they were. Rows windowed out by scrolling are out of view, so they just go. */
export function exitMount<K>(inner: Mount<K>, list: HTMLElement, scroller: Element): Mount<K> {
  return {
    put: inner.put,
    remove(element) {
      if (element instanceof HTMLElement && !reduced() && visible(element, scroller)) ghost(element, list, { top: element.offsetTop, left: element.offsetLeft, width: element.offsetWidth, height: element.offsetHeight });
      inner.remove(element);
    },
  };
}
