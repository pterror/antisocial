/** A page as its owner has it for everybody, and what somebody changed for themselves over it. */
import { expect, test } from "bun:test";
import { m, r } from "../../ui/arrange.ts";
import { changesBetween, changesIn, laidOut, named, partsOf, withChanges, type PartRow } from "../../ui/layout.ts";
import { encodeComposition, entriesOf, isRegion, type Composition, type Node } from "../../src/composition.ts";
import { insert, move, newEntry, remove, setOptions, setRegion, walk, type Path } from "../../public/layout/tree.ts";
import type { Fields, Json } from "../../client/index.ts";
import { EXPECTED_LAYOUT } from "../../client/expected-layout.ts";

const SITE: Composition = {
  preset: "page",
  layout: r("space", "row", [r("main", "column", [m("title"), m("feed", { order: "new" }), m("composer")]), { ...r("aside", "column", [m("about"), m("events"), m("events", { surface: "card" })], { size: 300 }), item: r("small", "row", [m("text")]) }]),
  item: r("item", "row", [m("reactions", { say: "vote", values: ["1", "-1"] }), m("text", { max: 3 })]),
};
const site = named(SITE);

/** As `set_layout` keeps the parts, and `layout` gives them back. */
const kept = (c: Composition): PartRow[] => {
  const rows: PartRow[] = [];
  const lay = (parts: Json[], within: number | null) => {
    parts.forEach((p, i) => {
      const { module, options, parts } = p as { module: string; options: Record<string, Json>; parts: Json[] };
      const id = rows.push({ id: rows.length + 1, module, within, rank: String(i).padStart(9, "0"), options, layout: c.preset, mine: false });
      lay(parts, id);
    });
  };
  lay(partsOf(c), null);
  return rows;
};
const laid = (c: Composition) => laidOut(SITE, kept(c)).value;
const at = (c: Composition, name: string): Path => {
  const found = (["layout", "item"] as const).flatMap((t) => walk(c, t)).find(({ node }) => (isRegion(node) ? node.region : node.module) === name);
  if (found === undefined) throw new Error(`no ${name}`);
  return found.path;
};
const shape = (n: Node): string => (isRegion(n) ? `${n.region}(${n.children.map(shape).join(" ")})` : n.module);
const page = (c: Composition) => shape(c.layout);
const over = (owner: Composition, mine: Composition, was = site) => withChanges(owner, changesIn(JSON.parse(JSON.stringify(changesBetween(was, mine))) as Json, SITE)).value;
const optionsOf = (c: Composition, module: string) => entriesOf(c).find((e) => e.module === module)?.options;

test("an owner's layout comes back as it was kept, items drawn in one region their own way included", () => {
  expect(encodeComposition(laid(site))).toEqual(encodeComposition(site));
  expect(laidOut(SITE, []).value).toEqual(site);
  expect(laidOut(SITE, kept({ ...site, preset: "another" })).value).toEqual(site);
});

test("a layout shows as it will be kept before the server has it, in place of the one before", () => {
  const owner = setOptions(remove(site, at(site, "composer")), at(site, "reactions"), { say: "vote", values: ["1"] });
  const rows = new Map<string, Fields>(kept(site).map((r) => [String(r.id), { ...r }]));
  rows.set("99", { id: 99, module: "other", within: null, rank: "a", options: {}, layout: "another", mine: false });
  const [expected] = EXPECTED_LAYOUT.set_layout?.({ place: "p", layout: "page", parts: partsOf(owner) }, { me: "priya", at: 0, request: "r", item: () => undefined, nth: 1, newest: () => 0 }) ?? [];
  if (expected === undefined || !("view" in expected)) throw new Error("nothing is expected");
  expected.edit(rows, { place: "p" });
  expect(laidOut(SITE, [...rows.values()] as unknown as PartRow[]).value).toEqual(laid(owner));
  expect(rows.has("99")).toBe(true);
});

test("changes make one page into the other, whatever was moved, put in, taken out or set", () => {
  let c = move(site, at(site, "composer"), at(site, "main"), 0);
  c = move(c, at(c, "about"), at(c, "main"), 2);
  c = insert(c, at(c, "aside"), 1, { ...newEntry("sort"), key: "new" });
  c = setRegion(remove(c, at(c, "title")), at(c, "aside"), { size: null, label: "Side" });
  c = setOptions(c, at(c, "feed"), { empty: "Nothing" });
  c = setOptions(c, at(c, "reactions"), { say: "vote", values: ["1"] });
  expect(over(site, c)).toEqual(c);
  expect(page(over(site, c))).toBe("space(main(composer about feed) aside(events sort events))");
  expect(changesBetween(site, site)).toEqual([]);
  // One move is one change, however many it passed.
  expect(changesBetween(site, move(site, at(site, "composer"), at(site, "main"), 0))).toEqual([{ part: "layout/main/composer", within: "layout/main", after: null }]);
});

test("what somebody left alone goes on following the owner", () => {
  const mine = move(site, at(site, "about"), at(site, "main"), 0);
  const owner = laid(setOptions(remove(site, at(site, "composer")), at(site, "reactions"), { say: "vote", values: ["1"] }));
  const seen = over(owner, mine);
  expect(page(seen)).toBe("space(main(about title feed) aside(events events))");
  expect(optionsOf(seen, "reactions")?.values).toEqual(["1"]);
});

test("where both changed the same thing, theirs holds, and only that", () => {
  const mine = remove(setOptions(site, at(site, "feed"), { order: "old" }), at(site, "title"));
  const owner = laid(setOptions(setOptions(site, at(site, "feed"), { order: "top", empty: "Nothing" }), at(site, "title"), { text: "Hi" }));
  const seen = over(owner, mine);
  expect(optionsOf(seen, "feed")).toEqual({ order: "old", empty: "Nothing" });
  expect(page(seen)).not.toContain("title");
});

test("what the owner took out is gone with what somebody put in it; what they moved there stays where the owner has it", () => {
  let mine = insert(site, at(site, "aside"), 0, { ...newEntry("sort"), key: "new" });
  mine = move(mine, at(mine, "feed"), at(mine, "aside"), 0);
  const owner = laid(remove(site, at(site, "aside")));
  expect(page(over(owner, mine))).toBe("space(main(title feed composer))");
  // It's all there again if the owner brings the region back.
  expect(page(over(laid(site), mine))).toBe("space(main(title composer) aside(feed sort about events events))");
});

test("regions each put in the other don't lose the page", () => {
  const mine = move(site, at(site, "aside"), at(site, "main"), 0);
  const owner = laid(move(site, at(site, "main"), at(site, "aside"), 0));
  expect(page(over(owner, mine))).toBe(page(owner));
});

test("a whole page kept before changes were is read as changes", () => {
  const whole = encodeComposition({ ...SITE, item: r("item", "row", [m("text", { max: 3 })]) });
  const seen = withChanges(site, changesIn(whole, SITE)).value;
  expect(optionsOf(seen, "reactions")).toBeUndefined();
  expect(page(seen)).toBe(page(site));
});
