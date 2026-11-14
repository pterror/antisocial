/** The stand-in search index: words, filters, sorts, cursors, and only what the searcher may read. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { beingOf } from "../src/device.ts";
import { make, mark, presentProfile, profile, say } from "../src/inputs.ts";
import { search, tokens, trends, type SearchQuery } from "../src/search.ts";
import { score } from "../src/views.ts";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person;
let chat = "";
let channel = "";
let server = "";
beforeAll(async () => {
  n = await net("alice", "bob");
  ({ alice, bob } = n.people as Record<"alice" | "bob", Person>);
  for (const [p, handle] of [[alice, "al.ice"], [bob, "bobby"]] as const) await ok(p, presentProfile(p.id, await ok(p, profile(p.id, p.id, { handle }))));
  await fetch(bob, alice.id);
  chat = await ok(alice, make("place.chat", { name: "pond chat", readers: [bob.id], writers: [alice.id, bob.id] }));
  server = await ok(alice, make("place.server", { name: "frog server", readers: [bob.id], writers: [alice.id, bob.id] }));
  channel = await ok(alice, make("place.channel", { in: server, name: "general", readers: [`read@${server}`], writers: [`write@${server}`] }));
  await fetch(bob, chat);
  await fetch(bob, server);
  await fetch(bob, channel);
  await ok(alice, say(chat, "the frogs are singing tonight"));
  await ok(bob, say(chat, "frogspawn update: hatching soon @al.ice"));
  await ok(alice, say(channel, "see https://example.org/frogs for the frog census"));
  for (let i = 0; i < 7; i++) await ok(bob, say(channel, `frog count ${String(i)}`, { writers: [`read@${channel}`] }));
  await n.settle();
});
afterAll(() => n.stop());

const q = (text: string, more: Partial<SearchQuery> = {}): SearchQuery => ({ text, filters: {}, sort: "relevance", n: 50, ...more });
const ask = (p: Person, query: SearchQuery) => search(p.device, p.who, query, (id) => score(p.device, p.who, id, "vote"));
const texts = (p: Person, query: SearchQuery) => ask(p, query).hits.map((h) => p.device.world.state(h.id)?.props.text);

test("words are lower-cased letters and digits; handles keep their dots", () => {
  expect(tokens("Frogs, @Al.Ice and #Ponds! café")).toEqual(["frogs", "al.ice", "and", "ponds", "cafe"]);
});

test("every word must match, the last as a prefix while it's being typed", () => {
  expect(texts(bob, q("frogs singing"))).toEqual(["the frogs are singing tonight"]);
  expect(texts(bob, q("frogsp"))).toEqual(["frogspawn update: hatching soon @al.ice"]);
  expect(texts(bob, q("frogsp "))).toEqual([]);
});

test("filters: from, in (at any depth), has, mentions, kinds", () => {
  expect(texts(bob, q("frog", { filters: { from: [alice.id], in: [server] } }))).toEqual(["see https://example.org/frogs for the frog census"]);
  expect(texts(bob, q("", { filters: { has: ["link"] } }))).toEqual(["see https://example.org/frogs for the frog census"]);
  expect(texts(bob, q("", { filters: { mentions: [alice.id] } }))).toEqual(["frogspawn update: hatching soon @al.ice"]);
  expect(ask(bob, q("frog", { filters: { kinds: ["place.server"] } })).hits.map((h) => h.id)).toEqual([server]);
  const hit = ask(bob, q("census")).hits[0];
  expect(hit?.within.map((w) => w.id)).toEqual([channel, server]);
});

test("pages by cursor, newest first, with nothing repeated or skipped", () => {
  const seen: unknown[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 10; i++) {
    const page = ask(bob, q("count", { sort: "newest", n: 3, ...(cursor === undefined ? {} : { cursor }) }));
    seen.push(...page.hits.map((h) => bob.device.world.state(h.id)?.props.text));
    if (page.next === null) break;
    cursor = page.next;
  }
  expect(seen).toEqual([6, 5, 4, 3, 2, 1, 0].map((i) => `frog count ${String(i)}`));
});

test("top sorts by the item's tally", async () => {
  const [low, high] = ask(bob, q("count 1", { sort: "newest" })).hits.concat(ask(bob, q("count 2")).hits);
  if (!low || !high) throw new Error("no hits");
  await ok(alice, mark(high.id, "vote", 1));
  await n.settle();
  expect(ask(bob, q("count", { sort: "top", n: 1 })).hits[0]?.id).toBe(high.id);
});

test("a being on the same device sees only what it may read", () => {
  const mira = alice.device.makeBeing("mira");
  expect(texts(alice, q("singing")).length).toBe(1);
  expect(search(alice.device, mira, q("singing"), () => 0).hits).toEqual([]);
  expect(search(alice.device, mira, q("frog", { filters: { in: [chat] } }), () => 0).hits).toEqual([]);
  expect(beingOf(mira)).not.toBe(alice.id);
});

test("a reader banned on the device that holds the chat stops finding it", async () => {
  const wren = alice.device.makeBeing("wren");
  await ok(alice, { do: "grant", scope: chat, principal: beingOf(wren), role: "read", until: null });
  expect(search(alice.device, wren, q("singing"), () => 0).hits.length).toBe(1);
  await ok(alice, { do: "revoke", scope: chat, principal: beingOf(wren), role: "*", deny: true });
  expect(search(alice.device, wren, q("singing"), () => 0).hits).toEqual([]);
});

test("new items are found after they arrive, without asking for a rebuild", async () => {
  expect(texts(bob, q("tadpole"))).toEqual([]);
  await ok(alice, say(channel, "first tadpole spotted"));
  await n.settle();
  expect(texts(bob, q("tadpole"))).toEqual(["first tadpole spotted"]);
});

test("trends are tags and words more than one author wrote lately, as the reader reads them", async () => {
  await ok(alice, say(chat, "the #pondwatch begins: frogs everywhere"));
  await ok(bob, say(chat, "frogs again, frogs forever #pondwatch"));
  await n.settle();
  const top = trends(bob.device, bob.who, Date.now() - 86_400_000, 5);
  expect(top[0]).toEqual({ term: "frogs", posts: 4 });
  expect(top.map((t) => t.term)).toContain("#pondwatch");
  expect(top.map((t) => t.term)).not.toContain("count");
  expect(trends(bob.device, bob.who, Date.now() + 60_000, 5)).toEqual([]);
});
