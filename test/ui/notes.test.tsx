/** The parts of a notebook around the page: its tree, table, graph, links, a page's own menu, and search. */
import { expect, test } from "bun:test";
import { calls, draw, fill, icon, one, press, settled, texts } from "./draw.ts";
import type { NoteHit } from "../../ui/modules/note-search.tsx";
import type { TreePage } from "../../ui/modules/tree.tsx";

Object.assign(window.HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
const { tree, treeOptions } = await import("../../ui/modules/tree.tsx");
const { table } = await import("../../ui/modules/table.tsx");
const { graph } = await import("../../ui/modules/graph.tsx");
const { links } = await import("../../ui/modules/links.tsx");
const { linesWith, noteSearch, noteSearchOptions, wordsIn } = await import("../../ui/modules/note-search.tsx");
const { pageActions } = await import("../../ui/modules/page-actions.tsx");

const linkTo = (page: string) => `/${page}`;
const ready = <T,>(value: T) => ({ state: "ready", value }) as const;

test("the tree draws pages in pages, marks the one shown, and says why a new one couldn't be made", async () => {
  const leaf = (id: string, pages: TreePage[] = []): TreePage => ({ id, name: id === "blank" ? "" : id, kind: "page", pages });
  const add = calls<[]>({ ok: false, reason: "Not in this one." });
  const host = draw(() => tree(treeOptions.decode({}), { pages: () => ready([leaf("projects", [leaf("network")]), leaf("blank")]), shown: () => "network", linkTo, home: () => "/", add: add.run }).draw());
  expect(texts(host, ".tree-link")).toEqual(["projects", "network", "Untitled"]);
  expect(one(host, ".tree-link[aria-current=page]").getAttribute("href")).toBe("/network");
  await press(host, ".tree-new");
  expect(add.of).toHaveLength(1);
  expect(host.textContent).toContain("Not in this one.");
});

test("a table has the title and the columns, and an empty cell for what isn't said", () => {
  const cells: Record<string, string> = { author: "dae" };
  const host = draw(() => table({}, { database: () => ({ name: "books", columns: ["author", "status"] }), rows: () => [{ id: "a", name: "Frogs", cell: (c) => cells[c] ?? "" }], linkTo }).draw());
  expect(texts(host, "th, td")).toEqual(["title", "author", "status", "Frogs", "dae", ""]);
  expect(one(host, "td a").getAttribute("href")).toBe("/a");
});

test("the graph draws the links between its own pages only, and a page without any apart", () => {
  const pages = [{ id: "a", name: "a", links: ["b", "elsewhere"] }, { id: "b", name: "b", links: [] }, { id: "c", name: "", links: [] }];
  const host = draw(() => graph({}, { pages: () => ready(pages), linkTo }).draw());
  expect(host.querySelectorAll(".graph-edge")).toHaveLength(1);
  expect([...host.querySelectorAll(".graph-node")].map((e) => [e.getAttribute("href"), e.getAttribute("data-state")])).toEqual([["/a", null], ["/b", null], ["/c", "orphan"]]);
});

test("links go out and come back, and one is added by choosing a page", async () => {
  const link = calls<[string, string]>();
  const host = draw(() => links({}, { page: () => "here", tags: () => ["todo"], out: () => [{ id: "b", name: "b" }], back: () => ready([{ id: "c", name: "c", excerpt: "begins so" }]), pages: () => [{ id: "d", name: "d" }], link: link.run, linkTo }).draw());
  expect([texts(host, ".tag"), texts(host, ".link"), texts(host, ".backlink-title"), texts(host, ".backlink-excerpt")]).toEqual([["todo"], ["b"], ["c"], ["begins so"]]);
  await fill(host, ".links-add", "d", "change");
  expect(link.of).toEqual([["here", "d"]]);
});

test("a page's menu makes one in it and copies it", async () => {
  const [inside, copy] = [calls<[string]>(), calls<[string]>()];
  const host = draw(() => pageActions({}, { page: () => "here", addInside: inside.run, duplicate: copy.run, icon }).draw());
  await press(host, ".page-actions-open");
  for (const item of host.querySelectorAll<HTMLElement>("[data-menu]")) item.click();
  await settled();
  expect([inside.of, copy.of]).toEqual([[["here"]], [["here"]]]);
});

test("search puts pages found by title and by their words together, each once, with the lines that match", async () => {
  expect(wordsIn("Tree-frogs, twice!")).toEqual(["tree", "frogs", "twice"]);
  expect(linesWith("one frog\ntwo\nfrogs again", ["frog"])).toEqual(["one frog", "frogs again"]);
  const hits: NoteHit[] = [{ page: "a", text: "feet\na frog has feet" }, { page: "b", text: "frog" }];
  const host = draw(() => noteSearch(noteSearchOptions.decode({}), { search: () => Promise.resolve({ hits, next: null }), named: () => ["a"], nameOf: (p) => `page ${p}`, linkTo }).draw());
  await fill(host, ".note-search-input", "frog");
  await new Promise((r) => setTimeout(r, 600));
  await settled();
  expect(texts(host, ".note-search-title")).toEqual(["page a", "page b"]);
  expect(texts(host, ".note-search-line")).toEqual(["a frog has feet", "frog"]);
  expect(texts(host, ".note-search-count")).toEqual(["2 pages"]);
});
