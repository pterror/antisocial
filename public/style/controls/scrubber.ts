/**
 * A number with a unit, changed by dragging a handle sideways (a scrubbable label) or typed in a
 * text field. The field is a spinbutton: Up and Down step, Shift ten times, Alt a tenth; Enter or
 * leaving the field takes what's typed, Escape puts back what was there. While nothing is set the
 * field is empty and a drag or a step starts from `from()` (what the page has now).
 *
 * Dragging moves one step per two pixels, with the same modifiers. `end` is heard after each
 * gesture.
 */

/** The value: a number, or null for not set. */
export interface ScrubValue {
  get: () => number | null;
  set: (n: number | null) => void;
  watch: (listener: () => void) => () => void;
}

export interface ScrubberOptions {
  handle: HTMLElement;
  field: HTMLInputElement;
  value: ScrubValue;
  /** Where a drag or a step starts while nothing is set. */
  from: () => number;
  step: number;
  min?: number;
  max?: number;
  /** The number as the field shows it (with its unit). */
  format: (n: number) => string;
  /** What's typed as a number, or null if it isn't one; empty text is taken as unset before this is asked. */
  parse: (text: string) => number | null;
  end?: () => void;
}

export function scrubber(o: ScrubberOptions): () => void {
  const { handle, field, value } = o;
  const clamp = (n: number) => Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, Number(n.toFixed(4))));
  const factor = (e: { shiftKey: boolean; altKey: boolean }) => (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
  field.setAttribute("role", "spinbutton");
  if (o.min !== undefined) field.setAttribute("aria-valuemin", String(o.min));
  if (o.max !== undefined) field.setAttribute("aria-valuemax", String(o.max));
  let editing = false;
  const show = () => {
    const n = value.get();
    if (n === null) field.removeAttribute("aria-valuenow");
    else field.setAttribute("aria-valuenow", String(n));
    if (!editing) field.value = n === null ? "" : o.format(n);
  };
  show();
  const stop = value.watch(show);

  const take = () => {
    editing = false;
    const text = field.value.trim();
    if (text === "") value.set(null);
    else {
      const n = o.parse(text);
      if (n !== null) value.set(clamp(n));
    }
    show();
    o.end?.();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      editing = false;
      value.set(clamp((value.get() ?? o.from()) + (e.key === "ArrowUp" ? 1 : -1) * o.step * factor(e)));
      o.end?.();
    } else if (e.key === "Enter") {
      e.preventDefault();
      take();
    } else if (e.key === "Escape") {
      editing = false;
      show();
    }
  };
  const input = () => {
    editing = true;
  };
  const blur = () => {
    if (editing) take();
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const start = e.clientX;
    const was = value.get() ?? o.from();
    let moved = false;
    const move = (m: PointerEvent) => {
      const steps = Math.round((m.clientX - start) / 2);
      if (steps === 0 && !moved) return;
      moved = true;
      value.set(clamp(was + steps * o.step * factor(m)));
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      if (moved) o.end?.();
      else field.focus();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  field.addEventListener("keydown", key);
  field.addEventListener("input", input);
  field.addEventListener("blur", blur);
  handle.addEventListener("pointerdown", down);
  return () => {
    stop();
    field.removeEventListener("keydown", key);
    field.removeEventListener("input", input);
    field.removeEventListener("blur", blur);
    handle.removeEventListener("pointerdown", down);
  };
}
