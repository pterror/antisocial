/**
 * What the look editor draws over the live page, in a fixed layer that lets the page receive
 * every pointer event except on its handles: the outline of what a press would pick and its hook,
 * the outline of every element the current scope reaches, and on the picked element its margin
 * and padding as tinted bands with a handle on each side, and a handle in each corner for its
 * radius. Dragging a side's handle changes that side (Shift: every side, Alt: the opposite side
 * too); dragging a corner's toward the middle rounds it (Alt: that corner alone).
 */
import { For, Index, Show } from "solid-js";
import type { Side } from "./element-panel.tsx";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

export interface Measure {
  border: Box;
  /** px, in side order top, right, bottom, left. */
  padding: readonly number[];
  margin: readonly number[];
  borderWidth: readonly number[];
  /** px, top-left, top-right, bottom-right, bottom-left. */
  radius: readonly number[];
}

export function measure(el: Element): Measure {
  const s = getComputedStyle(el);
  const n = (v: string) => parseFloat(v) || 0;
  const sides = (k: string, suffix = "") => (["top", "right", "bottom", "left"] as const).map((d) => n(s.getPropertyValue(`${k}-${d}${suffix}`)));
  return {
    border: boxOf(el),
    padding: sides("padding"),
    margin: sides("margin"),
    borderWidth: sides("border", "-width"),
    radius: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(n),
  };
}

export type Corner = "top-left" | "top-right" | "bottom-right" | "bottom-left";
const CORNERS: readonly Corner[] = ["top-left", "top-right", "bottom-right", "bottom-left"];
const SIDE_ORDER: readonly Side[] = ["top", "right", "bottom", "left"];

export interface Modifiers {
  shift: boolean;
  alt: boolean;
}

export interface CanvasProps {
  hover: { box: Box; label: string } | null;
  reached: readonly Box[];
  picked: Measure | null;
  onSide: (kind: "padding" | "margin", side: Side, px: number, mods: Modifiers) => void;
  onCorner: (corner: Corner | null, px: number) => void;
  onEnd: () => void;
}

const place = (b: Box) => ({ left: `${String(b.x)}px`, top: `${String(b.y)}px`, width: `${String(Math.max(0, b.w))}px`, height: `${String(Math.max(0, b.h))}px` });

/** Follows a drag from a handle, handing on how far it has moved. */
function dragFrom(e: PointerEvent, move: (dx: number, dy: number, m: PointerEvent) => void, end: () => void) {
  if (e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const el = e.currentTarget as HTMLElement;
  el.setPointerCapture(e.pointerId);
  const x0 = e.clientX;
  const y0 = e.clientY;
  const onMove = (m: PointerEvent) => {
    move(m.clientX - x0, m.clientY - y0, m);
  };
  const onUp = () => {
    el.removeEventListener("pointermove", onMove);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onUp);
    end();
  };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onUp);
}

/** The bands and handles of the picked element's padding or margin; each handle stays the same element while the element is picked, so a drag holds its pointer. */
function Bands(p: { kind: "padding" | "margin"; m: Measure; onSide: CanvasProps["onSide"]; onEnd: () => void }) {
  const geometry = () => {
    const m = p.m;
    const kind = p.kind;
    const b = m.border;
    const [t = 0, r = 0, bo = 0, l = 0] = kind === "padding" ? m.padding : m.margin;
    const [bt = 0, br = 0, bb = 0, bl = 0] = m.borderWidth;
    const outer = kind === "padding" ? { x: b.x + bl, y: b.y + bt, w: b.w - bl - br, h: b.h - bt - bb } : { x: b.x - l, y: b.y - t, w: b.w + l + r, h: b.h + t + bo };
    const inner = kind === "padding" ? { x: outer.x + l, y: outer.y + t, w: outer.w - l - r, h: outer.h - t - bo } : b;
    const sizes: Record<Side, number> = { top: t, right: r, bottom: bo, left: l };
    const rects: Record<Side, Box> = {
      top: { x: outer.x, y: outer.y, w: outer.w, h: inner.y - outer.y },
      bottom: { x: outer.x, y: inner.y + inner.h, w: outer.w, h: outer.y + outer.h - inner.y - inner.h },
      left: { x: outer.x, y: inner.y, w: inner.x - outer.x, h: inner.h },
      right: { x: inner.x + inner.w, y: inner.y, w: outer.x + outer.w - inner.x - inner.w, h: inner.h },
    };
    // A padding handle sits on the content's edge and grows padding as it moves inward; a margin handle on the margin's outer edge, growing it as it moves out.
    const handleAt = (s: Side): { x: number; y: number } => {
      const edge = kind === "padding" ? inner : outer;
      if (s === "top") return { x: edge.x + edge.w / 2, y: edge.y };
      if (s === "bottom") return { x: edge.x + edge.w / 2, y: edge.y + edge.h };
      if (s === "left") return { x: edge.x, y: edge.y + edge.h / 2 };
      return { x: edge.x + edge.w, y: edge.y + edge.h / 2 };
    };
    return { sizes, rects, handleAt };
  };
  const growth = (s: Side, dx: number, dy: number) => {
    const along = s === "top" || s === "bottom" ? dy : dx;
    const inward = s === "top" || s === "left" ? along : -along;
    return p.kind === "padding" ? inward : -inward;
  };
  return (
    <For each={SIDE_ORDER}>
      {(s) => (
        <span>
          <span class="look-band" data-kind={p.kind} data-side={s} style={place(geometry().rects[s])} />
          <span
            class="look-handle"
            data-kind={p.kind}
            data-side={s}
            role="presentation"
            title={`${p.kind} ${s}: ${String(geometry().sizes[s])}px`}
            style={{ left: `${String(geometry().handleAt(s).x)}px`, top: `${String(geometry().handleAt(s).y)}px` }}
            onPointerDown={(e) => {
              const start = geometry().sizes[s];
              const kind = p.kind;
              dragFrom(
                e,
                (dx, dy, ev) => {
                  const v = Math.round(start + growth(s, dx, dy));
                  p.onSide(kind, s, kind === "padding" ? Math.max(0, v) : v, { shift: ev.shiftKey, alt: ev.altKey });
                },
                p.onEnd,
              );
            }}
          />
        </span>
      )}
    </For>
  );
}

function Corners(p: { m: Measure; onCorner: CanvasProps["onCorner"]; onEnd: () => void }) {
  return (
    <For each={CORNERS}>
      {(c, i) => {
        const right = c.endsWith("right");
        const bottom = c.startsWith("bottom");
        const r = () => p.m.radius[i()] ?? 0;
        const at = () => {
          const b = p.m.border;
          const inset = Math.min(Math.max(r(), 10), b.w / 2, b.h / 2) * 0.7;
          return { x: right ? b.x + b.w - inset : b.x + inset, y: bottom ? b.y + b.h - inset : b.y + inset };
        };
        return (
          <span
            class="look-corner-handle"
            data-corner={c}
            role="presentation"
            title={`${c} radius: ${String(r())}px`}
            style={{ left: `${String(at().x)}px`, top: `${String(at().y)}px` }}
            onPointerDown={(e) => {
              const start = r();
              dragFrom(
                e,
                (dx, dy, ev) => {
                  const inward = ((right ? -dx : dx) + (bottom ? -dy : dy)) / 2;
                  p.onCorner(ev.altKey ? c : null, Math.max(0, Math.round(start + inward)));
                },
                p.onEnd,
              );
            }}
          />
        );
      }}
    </For>
  );
}

export function Canvas(p: CanvasProps) {
  return (
    <div class="pick-layer look-canvas" aria-hidden="true">
      <Index each={p.reached}>{(b) => <span class="pick-box" data-state="selected" style={place(b())} />}</Index>
      <Show when={p.picked}>
        {(m) => (
          <>
            <Bands kind="margin" m={m()} onSide={p.onSide} onEnd={p.onEnd} />
            <Bands kind="padding" m={m()} onSide={p.onSide} onEnd={p.onEnd} />
            <Corners m={m()} onCorner={p.onCorner} onEnd={p.onEnd} />
          </>
        )}
      </Show>
      <Show when={p.hover}>
        {(h) => (
          <span class="pick-box" data-state="hover" style={place(h().box)}>
            <span class="pick-label">{h().label}</span>
          </span>
        )}
      </Show>
    </div>
  );
}
