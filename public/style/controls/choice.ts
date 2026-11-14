/**
 * One of a few options, each its own element: a segmented control or a gallery of previews, as a
 * WAI-ARIA radio group. One option is in the tab order (the chosen one, or the first); arrows move
 * and choose, Home and End go to the ends; a click chooses. Nothing chosen is allowed (a property
 * that isn't set). Keys are opaque. Unstyled: state is `aria-checked` only.
 */

export interface Chosen<K> {
  get: () => K | null;
  set: (key: K) => void;
  watch: (listener: () => void) => () => void;
}

export interface ChoiceOptions<K> {
  element: HTMLElement;
  /** The options in order; read each time, so options may come and go. */
  items: () => readonly { key: K; element: HTMLElement }[];
  value: Chosen<K>;
  /** Arrows go left and right (default), or also up and down for a grid of `columns`. */
  columns?: number;
}

export function choice<K>(o: ChoiceOptions<K>): () => void {
  const { element, value } = o;
  element.setAttribute("role", "radiogroup");
  const show = () => {
    const items = o.items();
    const chosen = value.get();
    const focusable = items.find((i) => i.key === chosen) ?? items[0];
    for (const i of items) {
      i.element.setAttribute("role", "radio");
      i.element.setAttribute("aria-checked", String(i.key === chosen));
      i.element.tabIndex = i === focusable ? 0 : -1;
    }
  };
  show();
  const stop = value.watch(show);
  const at = (target: EventTarget | null) => o.items().findIndex((i) => target instanceof Node && i.element.contains(target));

  const click = (e: MouseEvent) => {
    const i = o.items()[at(e.target)];
    if (i !== undefined) value.set(i.key);
  };
  const key = (e: KeyboardEvent) => {
    const items = o.items();
    const from = at(e.target);
    if (from < 0) return;
    const cols = o.columns ?? items.length;
    const by: Partial<Record<string, number>> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: o.columns === undefined ? 1 : cols, ArrowUp: o.columns === undefined ? -1 : -cols };
    const delta = by[e.key];
    const to = delta !== undefined ? Math.min(items.length - 1, Math.max(0, from + delta)) : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : -1;
    const next = items[to];
    if (next === undefined) return;
    e.preventDefault();
    value.set(next.key);
    show();
    next.element.focus();
  };
  element.addEventListener("click", click);
  element.addEventListener("keydown", key);
  return () => {
    stop();
    element.removeEventListener("click", click);
    element.removeEventListener("keydown", key);
  };
}
