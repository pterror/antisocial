/**
 * The shapes of notes apps, from the same generic actions as everything else. A personal vault is
 * a place with one reader, not a mode.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make } from "../src/inputs.ts";
import { backlinks, graph, items, table } from "../src/views.ts";
import { fetch, net, ok, refused, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person;
let vault = "";
beforeAll(async () => {
  n = await net("alice", "bob");
  ({ alice, bob } = n.people as Record<"alice" | "bob", Person>);
  vault = await ok(alice, make("vault", { name: "alice's notes" }));
});
afterAll(() => n.stop());

const page = (title: string, into: string, props: Record<string, string> = {}) => make("page", { in: into, props: { title, ...props }, readers: [`read@${into}`] });
const titles = (ids: string[]) => ids.map((i) => alice.device.world.state(i)?.props.title);

test("personal notes are a place with one reader", async () => {
  const note = await ok(alice, page("groceries", vault));
  expect(items(alice.device, alice.who, vault)).toEqual([note]);
  expect(await refused(bob, { do: "fetch", scope: vault })).toBe("the relay won't serve it to you");
  // Sharing one page later is a grant, not a different kind of note.
  await ok(alice, { do: "grant", scope: note, principal: bob.id, role: "read", until: null });
  await fetch(bob, note);
  expect(bob.device.world.state(note)?.props.title).toBe("groceries");
});

test("nested pages and blocks, with blocks in an order of their own", async () => {
  const project = await ok(alice, page("project", vault));
  const sub = await ok(alice, page("subpage", project));
  const b1 = await ok(alice, make("block", { in: sub, props: { text: "one" }, readers: [`read@${sub}`] }));
  const b2 = await ok(alice, make("block", { in: sub, props: { text: "two" }, readers: [`read@${sub}`] }));
  expect(items(alice.device, alice.who, project)).toEqual([sub]);
  expect(items(alice.device, alice.who, sub)).toEqual([b1, b2]);
  await ok(alice, { do: "change", scope: sub, prop: "order", changes: [{ movableList: "ids", push: b1 }, { movableList: "ids", push: b2 }] });
  await ok(alice, { do: "change", scope: sub, prop: "order", changes: [{ movableList: "ids", move: 1, to: 0 }] });
  expect(items(alice.device, alice.who, sub)).toEqual([b2, b1]);
});

test("wiki-links, backlinks and the link graph", async () => {
  const a = await ok(alice, page("frogs", vault));
  const b = await ok(alice, page("ponds", vault));
  const c = await ok(alice, page("rain", vault));
  await ok(alice, { do: "relate", scope: a, rel: "links", to: b });
  await ok(alice, { do: "relate", scope: c, rel: "links", to: b });
  await ok(alice, { do: "relate", scope: b, rel: "links", to: a });
  expect(titles(backlinks(alice.device, b, "links")).sort()).toEqual(["frogs", "rain"]);
  const g = graph(alice.device, alice.who, vault, "page", "links");
  expect(g.edges.filter((e) => [a, b, c].includes(e.from))).toHaveLength(3);
});

test("the graph shows a new page that links nowhere, and pages nested under others", async () => {
  const lonely = await ok(alice, page("an orphan", vault));
  const parent = await ok(alice, page("parent", vault));
  const nested = await ok(alice, page("nested", parent));
  const g = graph(alice.device, alice.who, vault, "page", "links");
  expect(g.nodes).toContain(lonely);
  expect(g.nodes).toContain(nested);
  expect(g.edges.some((e) => e.from === lonely || e.to === lonely)).toBe(false);
});

test("the graph is one vault's: another vault on the same device stays out, and links into it are counted, not drawn", async () => {
  const other = await ok(alice, make("vault", { name: "work notes" }));
  const elsewhere = await ok(alice, page("meeting notes", other));
  const here = await ok(alice, page("links out", vault));
  await ok(alice, { do: "relate", scope: here, rel: "links", to: elsewhere });
  const g = graph(alice.device, alice.who, vault, "page", "links");
  expect(g.nodes).not.toContain(elsewhere);
  expect(g.edges.some((e) => e.to === elsewhere)).toBe(false);
  expect(g.outside[here]).toBe(1);
  expect(graph(alice.device, alice.who, other, "page", "links").nodes).toEqual([elsewhere]);
});

test("daily notes: one page per day in a journal", async () => {
  const journal = await ok(alice, make("journal", { in: vault, readers: [`read@${vault}`] }));
  await ok(alice, page("thursday", journal, { day: "2026-11-12" }));
  await ok(alice, page("friday", journal, { day: "2026-11-13" }));
  const today = items(alice.device, alice.who, journal).find((i) => alice.device.world.state(i)?.props.day === "2026-11-13");
  expect(titles(today === undefined ? [] : [today])).toEqual(["friday"]);
});

test("tags: a tag is a thing pages relate to", async () => {
  const tag = await ok(alice, make("tag", { in: vault, props: { name: "todo" }, readers: [`read@${vault}`] }));
  const p1 = await ok(alice, page("call mum", vault));
  const p2 = await ok(alice, page("fix bike", vault));
  await ok(alice, page("not tagged", vault));
  for (const p of [p1, p2]) await ok(alice, { do: "relate", scope: p, rel: "tagged", to: tag });
  expect(titles(backlinks(alice.device, tag, "tagged")).sort()).toEqual(["call mum", "fix bike"]);
});

test("databases: pages in a container, read as a table of their props", async () => {
  const books = await ok(alice, make("database", { in: vault, props: { name: "books", columns: ["title", "author", "status"] }, readers: [`read@${vault}`] }));
  await ok(alice, page("the frog book", books, { author: "someone", status: "reading" }));
  await ok(alice, page("ponds of the world", books, { author: "someone else", status: "done" }));
  const columns = alice.device.world.state(books)?.props.columns as string[];
  expect(table(alice.device, alice.who, books, columns).map((r) => r.cells)).toEqual([
    ["the frog book", "someone", "reading"],
    ["ponds of the world", "someone else", "done"],
  ]);
});

test("templates: copying a page copies what's born in it", async () => {
  const template = await ok(alice, page("weekly review", vault));
  for (const text of ["what went well", "what didn't"]) await ok(alice, make("block", { in: template, props: { text }, readers: [`read@${template}`] }));
  const copy = await ok(alice, { do: "copy", scope: template, in: vault });
  expect(copy).not.toBe(template);
  expect(alice.device.world.state(copy)?.props.title).toBe("weekly review");
  expect(items(alice.device, alice.who, copy).map((i) => alice.device.world.state(i)?.props.text)).toEqual(["what went well", "what didn't"]);
});

test("a block's text made plain is edited like one already edited, in UTF-16 positions, and merges with another reader's edit", async () => {
  const note = await ok(alice, page("emoji", vault));
  await ok(alice, { do: "grant", scope: note, principal: bob.id, role: "read", until: null });
  const block = await ok(alice, make("block", { in: note, props: { text: "books 📚 to read" }, readers: [`read@${note}`], writers: [bob.id] }));
  const text = () => alice.device.world.state(block)?.props.text;
  await ok(alice, { do: "edit", scope: block, prop: "text", index: 9, deleteCount: 0, insert: "still " });
  expect(text()).toBe("books 📚 still to read");
  await ok(alice, { do: "edit", scope: block, prop: "text", index: 15, deleteCount: 2, insert: "TO" });
  expect(text()).toBe("books 📚 still TO read");
  await fetch(bob, block);
  await ok(bob, { do: "edit", scope: block, prop: "text", index: 0, deleteCount: 0, insert: "my " });
  await fetch(alice, block);
  expect(text()).toBe("my books 📚 still TO read");
  expect(await refused(alice, { do: "edit", scope: block, prop: "text", index: 40, deleteCount: 1, insert: "" })).toContain("past the end");
});
