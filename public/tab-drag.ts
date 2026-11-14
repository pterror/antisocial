/**
 * Where a dragged tab lands. Lengths are px along the strip's axis (x for a horizontal strip, y for
 * a vertical one), in the strip's layout coordinates, untransformed.
 *
 * The rule: the dragged tab takes slot n as soon as its leading edge, in the direction it travels,
 * crosses into the tab that holds slot n. Travelling forward, the leading edge is its end, and it
 * enters a tab when it passes that tab's start as drawn with the dragged tab before it. Travelling
 * back, it is its start, entering a tab when it passes that tab's end as drawn with the dragged tab
 * after it. A gap between tabs belongs to neither.
 */

export interface Extent {
  start: number;
  size: number;
}

export interface Layout {
  /** Every tab where it was laid out when the drag began, in strip order, the dragged one included. */
  tabs: readonly Extent[];
  /** The dragged tab's index in `tabs`. */
  from: number;
  /** The space between neighbouring tabs. */
  gap: number;
}

/** -1 back, 1 forward, 0 before the pointer has gone either way. */
export type Direction = -1 | 0 | 1;

export interface Travel {
  dir: Direction;
  /** The furthest offset reached in `dir` since it last turned. */
  turn: number;
}

/**
 * How far, in px, the pointer must come back from the furthest point it reached before the
 * direction of travel turns. Until it turns, the slot is the one the furthest point gave, so
 * smaller moves back are jitter and change nothing.
 */
export const TURN_PX = 6;

export const STILL: Travel = { dir: 0, turn: 0 };

/** The direction of travel after the dragged tab moves to `offset` from where the drag began. */
export function travel(t: Travel, offset: number, slack = TURN_PX): Travel {
  if (t.dir === 0) return offset === 0 ? t : { dir: offset > 0 ? 1 : -1, turn: offset };
  if ((offset - t.turn) * t.dir > 0) return { dir: t.dir, turn: offset };
  if ((t.turn - offset) * t.dir > slack) return { dir: t.dir === 1 ? -1 : 1, turn: offset };
  return t;
}

/**
 * The slot a drag holds: where the leading edge was at the furthest point reached since the
 * direction last turned. `base` is how far the tab was drawn from its slot when it was pressed.
 */
export const slotOf = (l: Layout, base: number, t: Travel): number => slotAt(l, base + t.turn, t.dir);

/** How far the tabs between the dragged tab's old and new slots move to make room for it. */
export const stepOf = (l: Layout): number => (l.tabs[l.from]?.size ?? 0) + l.gap;

/** The slot the dragged tab holds when it is drawn `offset` from where it was laid out, travelling `dir`. */
export function slotAt(l: Layout, offset: number, dir: Direction): number {
  const own = l.tabs[l.from];
  if (own === undefined || dir === 0) return l.from;
  const at = own.start + offset;
  const step = stepOf(l);
  let slot = 0;
  for (const [i, t] of l.tabs.entries()) {
    if (i === l.from) continue;
    // Where this tab is drawn when the dragged tab is after it; with the dragged tab before it, it is a step further on.
    const start = i < l.from ? t.start : t.start - step;
    const passed = dir === 1 ? at + own.size > start + step : at >= start + t.size;
    if (!passed) break;
    slot++;
  }
  return slot;
}

/** How far the tab laid out at `i` is moved while the dragged tab holds `slot`. */
export function shiftOf(l: Layout, slot: number, i: number): number {
  if (i === l.from) return 0;
  if (l.from < slot && i > l.from && i <= slot) return -stepOf(l);
  if (slot < l.from && i >= slot && i < l.from) return stepOf(l);
  return 0;
}
