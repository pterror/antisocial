/**
 * Arrow keys moving focus among a composite widget's items, as the WAI-ARIA Authoring Practices
 * have menus, toolbars, radio groups and tab lists: the whole widget is one stop in the Tab order
 * (a roving tabindex: 0 on one item, -1 on the rest), arrows move between its items, Home and End
 * go to the ends. In a radio group, moving checks (the item is clicked, as a native radio group
 * does). Items are found when a key is pressed and whenever the widget's content changes, so items
 * drawn later or removed are followed; an item inside another widget nested in this one is that
 * widget's.
 */

export type Orientation = "vertical" | "horizontal" | "both";

export interface RovingOptions {
  /** The items, as a selector matched inside the container. */
  items: string;
  orientation: Orientation;
  /** Moving to an item also presses it (radio groups). */
  select?: boolean;
  /** Keep every item out of the Tab order (a menu, which is entered by its button and left by Tab or Escape). */
  untabbable?: boolean;
}

/** Where arrows move the caret, so they stay the field's own even when the field is an item. */
const FIELD = 'textarea, [contenteditable]:not([contenteditable="false"]), input:not([type="button"], [type="checkbox"], [type="radio"], [type="submit"], [type="reset"])';
const COMPOSITE ='[role="menu"], [role="menubar"], [role="toolbar"], [role="radiogroup"], [role="tablist"], [role="listbox"], [role="tree"], [role="grid"]';

/** The keys that move and by how much: a step forward or back, or an end. */
function stepOf(key: string, orientation: Orientation): number | "first" | "last" | null {
  const vertical = orientation !== "horizontal";
  const horizontal = orientation !== "vertical";
  if ((key === "ArrowDown" && vertical) || (key === "ArrowRight" && horizontal)) return 1;
  if ((key === "ArrowUp" && vertical) || (key === "ArrowLeft" && horizontal)) return -1;
  if (key === "Home") return "first";
  if (key === "End") return "last";
  return null;
}

export function roving(container: HTMLElement, o: RovingOptions): () => void {
  const items = (): HTMLElement[] =>
    [...container.querySelectorAll<HTMLElement>(o.items)].filter((el) => {
      const owner = el.parentElement?.closest(COMPOSITE) ?? null;
      return (owner === container || owner === null || !container.contains(owner)) && !el.matches(":disabled") && el.getAttribute("aria-disabled") !== "true" && el.closest("[hidden], [inert]") === null;
    });
  let current: HTMLElement | null = null;
  /** Puts exactly one item in the Tab order: the one last focused, else the checked or selected one, else the first. */
  const settle = () => {
    const all = items();
    if (current !== null && !all.includes(current)) current = null;
    const stop = o.untabbable === true ? null : (current ?? all.find((el) => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true") ?? all[0] ?? null);
    for (const el of all) {
      const want = el === stop ? "0" : "-1";
      if (el.getAttribute("tabindex") !== want) el.setAttribute("tabindex", want);
    }
  };
  const go = (el: HTMLElement) => {
    current = el;
    settle();
    el.focus();
    if (o.select === true) el.click();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = stepOf(e.key, o.orientation);
    if (step === null) return;
    const all = items();
    if (all.length === 0) return;
    const target = e.target;
    if (!(target instanceof HTMLElement) || target.matches(FIELD)) return;
    const at = all.findIndex((el) => el === target || el.contains(target));
    if (at === -1 ? target !== container : target !== all[at] && target.closest(COMPOSITE) !== container) return;
    e.preventDefault();
    e.stopPropagation();
    const n = all.length;
    const next = step === "first" ? 0 : step === "last" ? n - 1 : at === -1 ? (step > 0 ? 0 : n - 1) : (at + step + n) % n;
    const el = all[next];
    if (el !== undefined) go(el);
  };
  const onFocus = (e: FocusEvent) => {
    const el = items().find((i) => i === e.target);
    if (el !== undefined && el !== current) {
      current = el;
      settle();
    }
  };
  container.addEventListener("keydown", onKey);
  container.addEventListener("focusin", onFocus);
  const watch = new MutationObserver(settle);
  watch.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-checked", "aria-selected", "disabled", "hidden"] });
  settle();
  return () => {
    container.removeEventListener("keydown", onKey);
    container.removeEventListener("focusin", onFocus);
    watch.disconnect();
  };
}
