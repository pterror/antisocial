/** A chat's search box and its results, against fakes of what they need. */
import { expect, test } from "bun:test";
import { draw, fill, press, settled, submit, texts, who } from "./draw.ts";
import type { Query } from "../../ui/compose.tsx";
import type { PanelHit, PanelQuery } from "../../ui/modules/search-panel.tsx";

const { createSignal } = await import("solid-js");
const { messageSearch, messageSearchOptions, parseFilters } = await import("../../ui/modules/message-search.tsx");
const { searchPanel, searchPanelOptions } = await import("../../ui/modules/search-panel.tsx");

test("a chat's search reads filters out of what was typed", () => {
  expect(parseFilters("from:@pri.ya in:#General frogs  tadpoles")).toEqual({ words: "frogs tadpoles", from: ["pri.ya"], in: ["general"] });
  expect(parseFilters("has:link http://a.example")).toEqual({ words: "has:link http://a.example", from: [], in: [] });
});

test("searching sets the query by key; a name that's nobody's is said and searches nothing", async () => {
  let query: Query | null = null;
  const host = draw(() => messageSearch(messageSearchOptions.decode({}), {
    query: { get: () => query, set: (q) => { query = q; } },
    person: (h) => Promise.resolve(h === "tomek" ? "t" : null),
    channels: () => [{ id: "c1", name: "general" }],
    provide: () => () => undefined,
  }).draw());
  const search = async (typed: string) => { await fill(host, "input", typed); await submit(host, "form"); };
  await search("from:tomek in:general frogs");
  expect(query as Query | null).toEqual({ text: "frogs", by: "t", in: ["c1"] });
  query = null;
  for (const [typed, said] of [["from:ghost in:attic frogs", "Not found: from:ghost, in:attic"], ["from:tomek", "Add a word to search for."], ["from:tomek from:dae frogs", "Search for one person's messages at a time."]] as const) {
    await search(typed);
    expect(texts(host, "[role=alert]")).toEqual([said]);
    expect(query).toBeNull();
  }
});

test("the results say who, where and what, go to each, and bring more; closing ends the search", async () => {
  const hit = (id: string, body: string, where: PanelHit["where"]): PanelHit => ({ row: { thing: id, pos: 1, item: { author: "tomek", made_at: "2026-11-01T00:00:00Z", is: { said: { body } } } }, where });
  const [query, setQuery] = createSignal<Query | null>(null);
  const asked: PanelQuery[] = [];
  const host = draw(() => searchPanel(searchPanelOptions.decode({ n: 1 }), {
    query: { get: query, set: setQuery },
    who,
    search: (q) => {
      asked.push(q);
      if (q.text === "broken") return Promise.reject(new Error("no"));
      return Promise.resolve(q.cursor === undefined ? { hits: [hit("a", "a frog", { name: "general", kind: "place.channel", url: "/c/a" })], next: "a" } : { hits: [hit("b", "two frogs", null)], next: null });
    },
  }).draw());
  expect(host.querySelector(".search-panel")).toBeNull();
  setQuery({ text: "frogs", by: null, in: null });
  await settled();
  expect([texts(host, ".search-panel-count"), texts(host, ".search-panel-where"), texts(host, ".search-panel-name"), texts(host, ".search-panel-snippet")]).toEqual([["1+ result"], ["general"], ["tomek"], ["a frog"]]);
  expect(host.querySelector(".search-panel-jump")?.getAttribute("href")).toBe("/c/a");
  await press(host, ".search-more");
  expect(asked[1]?.cursor).toBe("a");
  expect(texts(host, ".search-panel-snippet")).toEqual(["a frog", "two frogs"]);
  expect(host.querySelectorAll(".search-panel-jump").length).toBe(1);
  setQuery({ text: "broken", by: null, in: null });
  await settled();
  expect(texts(host, "[role=alert]")).toEqual(["Couldn't search: no"]);
  await press(host, ".close");
  expect(query()).toBeNull();
});
