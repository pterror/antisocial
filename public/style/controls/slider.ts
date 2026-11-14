/**
 * A number on a line, chosen by pressing or dragging along a track or by keys on the thumb: the
 * WAI-ARIA slider pattern. Unstyled: the thumb's place along the track (`left`, as a percentage) is
 * the only inline style; everything else is `aria-*`.
 *
 * Keys: arrows step, Shift+arrows and Page Up/Down step ten times, Home and End go to the ends.
 * `end` is heard after each gesture (a drag released, a key pressed), so the app can make one undo
 * step of a drag.
 */

/** The number, set and heard. `set` may be heard many times during one gesture. */
export interface SliderValue {
  get: () => number;
  set: (n: number) => void;
  watch: (listener: () => void) => () => void;
}

export interface SliderOptions {
  track: HTMLElement;
  thumb: HTMLElement;
  value: SliderValue;
  min: number;
  max: number;
  step: number;
  /** Read out instead of the number (`aria-valuetext`). */
  text?: (n: number) => string;
  end?: () => void;
}

export function slider(o: SliderOptions): () => void {
  const { track, thumb, value, min, max, step } = o;
  const snap = (n: number) => Math.min(max, Math.max(min, Number((Math.round((n - min) / step) * step + min).toFixed(6))));
  thumb.setAttribute("role", "slider");
  thumb.tabIndex = 0;
  thumb.setAttribute("aria-valuemin", String(min));
  thumb.setAttribute("aria-valuemax", String(max));
  const show = () => {
    const n = value.get();
    thumb.setAttribute("aria-valuenow", String(n));
    if (o.text) thumb.setAttribute("aria-valuetext", o.text(n));
    thumb.style.left = `${String(((Math.min(max, Math.max(min, n)) - min) / (max - min || 1)) * 100)}%`;
  };
  show();
  const stop = value.watch(show);

  const fromPointer = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    const f = (e.clientX - r.left) / (r.width || 1);
    value.set(snap(min + Math.min(1, Math.max(0, f)) * (max - min)));
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    track.setPointerCapture(e.pointerId);
    thumb.focus();
    fromPointer(e);
    const move = (m: PointerEvent) => {
      fromPointer(m);
    };
    const up = () => {
      track.removeEventListener("pointermove", move);
      track.removeEventListener("pointerup", up);
      track.removeEventListener("pointercancel", up);
      o.end?.();
    };
    track.addEventListener("pointermove", move);
    track.addEventListener("pointerup", up);
    track.addEventListener("pointercancel", up);
  };
  const key = (e: KeyboardEvent) => {
    const big = step * 10;
    const by: Partial<Record<string, number>> = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: big, PageDown: -big };
    const delta = by[e.key];
    const next = delta !== undefined ? value.get() + (e.shiftKey ? delta * 10 : delta) : e.key === "Home" ? min : e.key === "End" ? max : null;
    if (next === null) return;
    e.preventDefault();
    value.set(snap(next));
    o.end?.();
  };
  track.addEventListener("pointerdown", down);
  thumb.addEventListener("keydown", key);
  return () => {
    stop();
    track.removeEventListener("pointerdown", down);
    thumb.removeEventListener("keydown", key);
  };
}
