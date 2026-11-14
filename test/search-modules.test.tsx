/**
 * The search modules against fakes of the Search shape they declare: answers that come late and out
 * of order, where only the answer to the latest question is drawn, and a chat's filters read from
 * what was typed.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { createSignal } = await import("solid-js");
const { render } = await import("solid-js/web");
const { searchResults, decodeSearchResults } = await import("../public/space/modules/search-results.tsx");
const { parseFilters } = await import("../public/space/modules/message-search.tsx");
type Thing = import("../public/things.ts").Thing;
type Query = Parameters<Parameters<typeof searchResults>[1]["search"]>[0];

const being = (id: string, name: string): Thing => ({ id, held: true, kind: "being", name, typed: { kind: "being", name, posts: null, follows: null, stories: null, notes: null, gallery: null, prefs: null, look: { composition: null, style: "" } }, profile: { id: null, here: false, name, handle: id, bio: "", pronouns: "", banner: "", flair: "", tag: "" } });

test("results apply only the answer to the latest question, whenever older ones arrive", async () => {
  const waiting: { q: Query; answer: (names: string[], next: string | null) => void }[] = [];
  const [query, setQuery] = createSignal("fro");
  const n = {
    search: (q: Query) =>
      new Promise<{ hits: { id: string; kind: string; within: never[]; snippet: string; thing: Thing }[]; next: string | null }>((resolve) => {
        waiting.push({ q, answer: (names, next) => { resolve({ hits: names.map((x) => ({ id: x, kind: "being", within: [], snippet: "", thing: being(x, x) })), next }); } });
      }),
    query: () => ({ text: query(), tab: "people" }),
    linkTo: () => "#",
    scope: () => null,
    hitUrl: () => null,
    drawItem: () => <></>,
    blob: () => "",
    avatarOf: () => null,
    pictureOf: () => null,
    me: () => "me",
  };
  const made = searchResults(decodeSearchResults({ tabs: [{ id: "people", label: "People", kinds: ["being"], show: "people" }] }), n);
  const host = document.createElement("div");
  document.body.append(host);
  const dispose = render(() => made.draw(), host);
  setQuery("frog");
  expect(waiting.map((w) => w.q.text)).toEqual(["fro", "frog"]);
  waiting[1]?.answer(["new"], "c1");
  await Promise.resolve();
  waiting[0]?.answer(["old"], null);
  await Promise.resolve();
  const names = () => [...host.querySelectorAll(".search-person-name")].map((e) => e.textContent);
  expect(names()).toEqual(["new"]);
  expect(waiting[1]?.q.filters).toEqual({ kinds: ["being"] });

  const more = host.querySelector<HTMLButtonElement>(".search-more");
  more?.click();
  await Promise.resolve();
  expect(waiting[2]?.q.cursor).toBe("c1");
  waiting[2]?.answer(["next"], null);
  await Promise.resolve();
  await Promise.resolve();
  expect(names()).toEqual(["new", "next"]);
  expect(host.querySelector(".search-more")).toBeNull();
  dispose();
  host.remove();
});

test("a chat's search reads filters out of what was typed", () => {
  expect(parseFilters("from:@pri.ya in:#general has:link frogs  mentions:tomek before:2026-11-01 tadpoles")).toEqual({
    words: "frogs tadpoles",
    from: ["pri.ya"],
    mentions: ["tomek"],
    in: ["general"],
    has: ["link"],
    before: Date.parse("2026-11-01T00:00:00Z"),
    after: null,
    bad: [],
  });
  expect(parseFilters("has:smell during:yesterday").bad).toEqual(["has:smell", "during:yesterday"]);
  const d = parseFilters("during:2026-11-01");
  expect([d.after, d.before]).toEqual([Date.parse("2026-11-01T00:00:00Z") - 1, Date.parse("2026-11-02T00:00:00Z")]);
});
