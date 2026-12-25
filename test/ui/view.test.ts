/** What a view of a place takes in and lets go of, from what the server says. */
import { expect, test } from "bun:test";
import type { Args, Item, Row } from "../../client/protocol.ts";
import { View } from "../../client/view.ts";

const item = (more: Partial<Item> = {}): Item => ({ author: "priya", made_at: "2026-12-26T00:00:00Z", ...more });
const removed = item({ author: null, removed: { by: "author", at: "2026-12-26T00:00:00Z" } });
const open = (args: Args = {}): View => {
  const v = new View("place", { place: "pond", ...args });
  v.answer({ view: 1, whole: true, tail: true, rows: [["old", "1", { thing: "old", pos: 1, item: item() } as never]] });
  return v;
};
const shown = (v: View): readonly string[] => { v.show([]); return v.ids; };
const arrive = (v: View, thing: string, pos: number, i: Item) => v.change({ in: "pond", thing, pos, item: i });

test("what was removed and keeps its place is only in views that ask for it", () => {
  const [chat, comments] = [open(), open({ removed: true })];
  for (const v of [chat, comments]) arrive(v, "old", 1, removed);
  expect(shown(chat)).toEqual([]);
  expect(shown(comments)).toEqual(["old"]);
});

test("a view of what has pictures takes only those, and lets go of one that has none any more", () => {
  const v = open({ has: ["image|video"] });
  arrive(v, "words", 2, item());
  arrive(v, "clip", 3, item({ has: ["file", "video"] }));
  expect(shown(v)).toEqual(["clip", "old"]);
  arrive(v, "clip", 3, item({ has: ["link"] }));
  expect(shown(v)).toEqual(["old"]);
});

test("what a thing has is taken where it's a row, and not where it's a part of another", () => {
  const v = open();
  const part: Row = { thing: "card", pos: 0, item: item() };
  arrive(v, "post", 2, item({ parts: [part] }));
  arrive(v, "card", 3, item());
  v.change({ thing: "card", has: ["link"] });
  v.show([]);
  expect((v.rows.get("card") as unknown as Row).item?.has).toEqual(["link"]);
  expect((v.rows.get("post") as unknown as Row).item?.parts?.[0]?.item?.has).toBeUndefined();
});

test("what they made is where the server says once it has, not where it was expected", () => {
  const v = open();
  arrive(v, "mine", 2, item());
  arrive(v, "after", 3, item());
  v.show([{ in: "pond", thing: "mine", pos: 9, actor: "priya", waiting: "request", item: item() }]);
  expect(v.ids).toEqual(["after", "mine", "old"]);
});
