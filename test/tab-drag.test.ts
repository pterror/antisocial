/** The tab strip's landing rule and its direction of travel, on layouts with tabs of different sizes. */
import { expect, test } from "bun:test";
import { shiftOf, slotAt, slotOf, STILL, travel, type Layout, type Travel } from "../public/tab-drag.ts";

// A wide tab, a narrow one, a wide one; 2px apart.
const tabs = [{ start: 0, size: 100 }, { start: 102, size: 50 }, { start: 154, size: 100 }];
const from = (i: number): Layout => ({ tabs, from: i, gap: 2 });

test("going forward, the tab takes a slot once its end crosses into the tab holding it", () => {
  // The narrow tab starts at 102, 2px past the dragged tab's end.
  expect(slotAt(from(0), 2, 1)).toBe(0);
  expect(slotAt(from(0), 2.5, 1)).toBe(1);
  // With the dragged tab before it, the third tab starts at 154.
  expect(slotAt(from(0), 54, 1)).toBe(1);
  expect(slotAt(from(0), 54.5, 1)).toBe(2);
  // A narrow tab is entered as soon as a wide one is: its size doesn't move the threshold.
  expect(slotAt(from(1), 2, 1)).toBe(1);
  expect(slotAt(from(1), 2.5, 1)).toBe(2);
});

test("going back, the tab takes a slot once its start crosses into the tab holding it", () => {
  expect(slotAt(from(2), -2, -1)).toBe(2);
  expect(slotAt(from(2), -2.5, -1)).toBe(1);
  // The first tab ends at 100; the dragged tab starts at 154.
  expect(slotAt(from(2), -54, -1)).toBe(1);
  expect(slotAt(from(2), -54.5, -1)).toBe(0);
  // Its trailing edge doesn't count: pushed forward past the narrow tab's start and travelling back, it stays.
  expect(slotAt(from(0), 30, -1)).toBe(0);
  expect(slotAt(from(0), 30, 1)).toBe(1);
});

test("past either end, the tab holds the first or the last slot", () => {
  expect(slotAt(from(1), -500, -1)).toBe(0);
  expect(slotAt(from(1), 500, 1)).toBe(2);
  expect(slotAt(from(1), 0, 0)).toBe(1);
});

test("the tabs it passes move aside by its own size and the gap", () => {
  expect([0, 1, 2].map((i) => shiftOf(from(0), 2, i))).toEqual([0, -102, -102]);
  expect([0, 1, 2].map((i) => shiftOf(from(2), 1, i))).toEqual([0, 102, 0]);
  expect([0, 1, 2].map((i) => shiftOf(from(1), 1, i))).toEqual([0, 0, 0]);
});

const walk = (offsets: number[]): Travel => offsets.reduce((t, o) => travel(t, o), STILL);

test("the direction turns only after the pointer comes back further than the slack", () => {
  expect(walk([1, 10])).toEqual({ dir: 1, turn: 10 });
  expect(walk([1, 10, 4])).toEqual({ dir: 1, turn: 10 });
  expect(walk([1, 10, 3.5])).toEqual({ dir: -1, turn: 3.5 });
  expect(walk([-1, -10, -4])).toEqual({ dir: -1, turn: -10 });
});

test("jitter across the threshold doesn't move the tab back and forth", () => {
  const l = from(0);
  const seen = new Set<number>();
  let t = walk([1, 3]);
  expect(slotOf(l, 0, t)).toBe(1);
  for (const o of [2, 3, 1, 2.5, 0, 3, -2, 2]) {
    t = travel(t, o);
    seen.add(slotOf(l, 0, t));
  }
  expect([...seen]).toEqual([1]);
  // Coming back by more than the slack turns it, and its start is in the first slot again.
  expect(slotOf(l, 0, travel(t, -4))).toBe(0);
});
