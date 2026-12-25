/** Edits to a composition's trees by path: moving within and between regions, inserting, removing, and paths written out. */
import { expect, test } from "bun:test";
import { isRegion, type Composition, type Node, type Region } from "../ui/composition.ts";
import { insert, move, newEntry, newRegion, nodeAt, parsePath, pathText, remove, setOptions, setRegion, walk } from "../public/layout/tree.ts";

const names = (n: Node | null) => (n !== null && isRegion(n) ? n.children.map((c) => (isRegion(c) ? `[${c.region}]` : c.module)) : []);
const region = (name: string, ...children: (string | Region)[]): Region => ({ region: name, dir: "column", size: null, toggle: null, children: children.map((c) => (typeof c === "string" ? { module: c, options: {} } : c)) });
const c0: Composition = {
  preset: "server",
  layout: region("space", region("rail", "spaces"), region("nav", "space-menu", "events", "onboarding", region("channels", "channels"), "user-panel"), region("main",
    region("header", "title", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"), region("items", "feed"))),
  item: region("item", region("side", "avatar"), region("content", "body")),
};
const header = { tree: "layout" as const, at: [2, 0] };

test("paths are written out and read back", () => {
  expect(pathText({ tree: "item", at: [1, 0, 2] })).toBe("item/1/0/2");
  expect(parsePath("layout/2/0")).toEqual(header);
  expect(parsePath("nope/1")).toBeNull();
});

test("a module moves later and earlier within its region", () => {
  expect(names(nodeAt(c0, header))).toEqual(["title", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
  const later = move(c0, { tree: "layout", at: [2, 0, 0] }, header, 2);
  expect(names(nodeAt(later, header))).toEqual(["thread-join", "title", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
  expect(names(nodeAt(move(later, { tree: "layout", at: [2, 0, 1] }, header, 0), header))).toEqual(["title", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
});

test("a module moves between regions, including into a later sibling of its own region", () => {
  const side = { tree: "layout" as const, at: [1] };
  const out = move(c0, { tree: "layout", at: [1, 0] }, header, 1);
  expect(names(nodeAt(out, header))).toEqual(["title", "space-menu", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
  expect(names(nodeAt(out, side))).toEqual(["events", "onboarding", "[channels]", "user-panel"]);
  const into = move(c0, { tree: "layout", at: [0] }, { tree: "layout", at: [2, 0] }, 0);
  expect(names(nodeAt(into, { tree: "layout", at: [1, 0] }))).toEqual(["[rail]", "title", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
});

test("a region can't be moved into itself", () => {
  expect(move(c0, { tree: "layout", at: [2] }, { tree: "layout", at: [2, 0] }, 0)).toBe(c0);
});

test("insert, remove, options and region changes make new compositions and leave the old one", () => {
  const added = insert(c0, header, 1, newEntry("sort"));
  expect(names(nodeAt(added, header))).toEqual(["title", "sort", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
  expect(names(nodeAt(c0, header))).toEqual(["title", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
  expect(names(nodeAt(remove(added, { tree: "layout", at: [2, 0, 1] }), header))).toEqual(["title", "thread-join", "thread-archive", "follow-into", "threads-browser", "notify-settings", "pins", "toggle", "message-search", "toggle"]);
  const opts = setOptions(c0, { tree: "layout", at: [2, 0, 0] }, { text: "Hi" });
  expect(nodeAt(opts, { tree: "layout", at: [2, 0, 0] })).toEqual({ module: "title", options: { text: "Hi" } });
  const r = setRegion(insert(c0, header, 0, newRegion("tools", "row")), { tree: "layout", at: [2, 0, 0] }, { dir: "column", size: 80, toggle: "x" });
  expect(nodeAt(r, { tree: "layout", at: [2, 0, 0] })).toEqual({ region: "tools", dir: "column", size: 80, toggle: "x", children: [] });
  expect(walk(c0, "item")[0]?.depth).toBe(0);
});
