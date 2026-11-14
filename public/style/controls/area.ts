/**
 * Two numbers chosen at once on a plane: a colour picker's area. Pressing or dragging on the
 * element places the thumb; on the thumb, Left and Right change `x`, Up and Down change `y` (Shift
 * ten times). The thumb is a slider (`role=slider`, `aria-roledescription="2D slider"`) whose
 * `aria-valuetext` reads both. `y` grows upward, as lightness and value do in a picker. Unstyled:
 * the thumb's `left` and `top` (percentages) are the only inline style.
 */

export interface AxisValue {
  get: () => number;
  set: (n: number) => void;
  watch: (listener: () => void) => () => void;
}

export interface Axis {
  value: AxisValue;
  min: number;
  max: number;
  step: number;
}

export interface AreaOptions {
  element: HTMLElement;
  thumb: HTMLElement;
  x: Axis;
  y: Axis;
  text: (x: number, y: number) => string;
  /** Heard after each gesture, for one undo step per drag. */
  end?: () => void;
}

export function area(o: AreaOptions): () => void {
  const { element, thumb, x, y } = o;
  const snap = (a: Axis, n: number) => Math.min(a.max, Math.max(a.min, Number((Math.round((n - a.min) / a.step) * a.step + a.min).toFixed(6))));
  const frac = (a: Axis) => (Math.min(a.max, Math.max(a.min, a.value.get())) - a.min) / (a.max - a.min || 1);
  thumb.setAttribute("role", "slider");
  thumb.setAttribute("aria-roledescription", "2D slider");
  thumb.tabIndex = 0;
  const show = () => {
    thumb.style.left = `${String(frac(x) * 100)}%`;
    thumb.style.top = `${String((1 - frac(y)) * 100)}%`;
    thumb.setAttribute("aria-valuetext", o.text(x.value.get(), y.value.get()));
  };
  show();
  const stops = [x.value.watch(show), y.value.watch(show)];

  const fromPointer = (e: PointerEvent) => {
    const r = element.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1)));
    const fy = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / (r.height || 1)));
    x.value.set(snap(x, x.min + fx * (x.max - x.min)));
    y.value.set(snap(y, y.min + fy * (y.max - y.min)));
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    element.setPointerCapture(e.pointerId);
    thumb.focus();
    fromPointer(e);
    const move = (m: PointerEvent) => {
      fromPointer(m);
    };
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      o.end?.();
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
  };
  const key = (e: KeyboardEvent) => {
    const k = e.shiftKey ? 10 : 1;
    const moves: Partial<Record<string, [Axis, number]>> = { ArrowLeft: [x, -1], ArrowRight: [x, 1], ArrowDown: [y, -1], ArrowUp: [y, 1] };
    const m = moves[e.key];
    if (m === undefined) return;
    e.preventDefault();
    const [a, dir] = m;
    a.value.set(snap(a, a.value.get() + dir * a.step * k));
    o.end?.();
  };
  element.addEventListener("pointerdown", down);
  thumb.addEventListener("keydown", key);
  return () => {
    stops.forEach((s) => {
      s();
    });
    element.removeEventListener("pointerdown", down);
    thumb.removeEventListener("keydown", key);
  };
}
