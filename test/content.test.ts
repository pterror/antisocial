/**
 * Polls, events and stories over a real relay, each person on their own device: a poll answered by
 * two people and a vote changed, with the results as of its end; an event with interest; a story
 * posted, read, answered privately and kept in a highlight.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make, mark, say } from "../src/inputs.ts";
import { items, markers, view } from "../src/views.ts";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person;
let server: string, channel: string;
beforeAll(async () => {
  n = await net("alice", "bob", "carol");
  ({ alice, bob, carol } = n.people as Record<"alice" | "bob" | "carol", Person>);
  const members = [alice.id, bob.id, carol.id];
  server = await ok(alice, make("place.server", { name: "pond", readers: members, writers: members }));
  channel = await ok(alice, make("place.channel", { in: server, name: "general", readers: [`read@${server}`], writers: [`write@${server}`] }));
  for (const p of [bob, carol]) await fetch(p, server);
});
afterAll(() => n.stop());

const nameOf = (id: string): string => Object.entries(n.people).find(([, x]) => x.id === id)?.[0] ?? id;
const tally = (p: Person, item: string, before?: number): Record<string, string> => Object.fromEntries(markers(p.device, p.who, item, "poll", before).map((m) => [nameOf(m.by), m.value]));

test("a poll answered by two people on two devices, one vote changed, results as each person's latest vote before the end", async () => {
  const ends = Date.now() + 60 * 60_000;
  const asked = await ok(alice, say(channel, "", { openTo: server, props: { poll: { question: "saturday?", answers: [{ key: "a", text: "walk" }, { key: "b", text: "draw" }], ends, max: 1 } } }));
  for (const p of [bob, carol]) await fetch(p, channel);
  await n.settle();
  await ok(bob, mark(asked, "poll", "a"));
  await ok(carol, mark(asked, "poll", "a"));
  await n.settle();
  expect(tally(alice, asked, ends)).toEqual({ bob: "a", carol: "a" });
  await new Promise((r) => setTimeout(r, 3));
  await ok(carol, mark(asked, "poll", "b"));
  await n.settle();
  expect(tally(alice, asked, ends)).toEqual({ bob: "a", carol: "b" });
  expect(tally(bob, asked, ends)).toEqual({ bob: "a", carol: "b" });
  // Taking a vote back leaves the person out.
  await new Promise((r) => setTimeout(r, 3));
  await ok(bob, mark(asked, "poll", ""));
  await n.settle();
  expect(tally(carol, asked, ends)).toEqual({ carol: "b" });
});

test("a mark made after a poll's end is held but left out of its results", async () => {
  const ends = Date.now() + 40;
  const asked = await ok(alice, say(channel, "", { openTo: server, props: { poll: { answers: [{ key: "a", text: "yes" }, { key: "b", text: "no" }], ends, max: 1 } } }));
  await fetch(bob, channel);
  await n.settle();
  await ok(bob, mark(asked, "poll", "a"));
  await new Promise((r) => setTimeout(r, Math.max(0, ends - Date.now()) + 5));
  await ok(bob, mark(asked, "poll", "b"));
  await n.settle();
  expect(tally(alice, asked)).toEqual({ bob: "b" });
  expect(tally(alice, asked, ends)).toEqual({ bob: "a" });
});

test("an event in a server, with interest marked by members and counted once each", async () => {
  const start = Date.now() + 48 * 60 * 60_000;
  const walk = await ok(alice, make("event", { in: server, props: { name: "walk", start, end: start + 3 * 60 * 60_000, where: { place: "the car park" } }, readers: [`read@${server}`], writers: [`write@${server}`] }));
  await n.settle();
  expect(items(bob.device, bob.who, server)).toContain(walk);
  await ok(bob, mark(walk, "interested", 1));
  await ok(carol, mark(walk, "interested", 1));
  await new Promise((r) => setTimeout(r, 3));
  await ok(carol, mark(walk, "interested", 0));
  await ok(carol, mark(walk, "interested", 1));
  await n.settle();
  expect(view(alice.device, alice.who, walk, 0).marks?.interested).toEqual({ "1": 2 });
  expect(markers(alice.device, alice.who, walk, "interested").length).toBe(2);
});

test("a story posted with a picture, read by a follower, answered privately, and kept in a highlight", async () => {
  const stories = await ok(alice, make("stories", { readers: [bob.id] }));
  await ok(alice, { do: "set", scope: alice.id, prop: "stories", value: stories });
  const story = await ok(alice, say(stories, "the pond at night", { until: Date.now() + 24 * 60 * 60_000 }));
  await ok(alice, { do: "attach", scope: story, prop: "image", base64: btoa("<svg xmlns='http://www.w3.org/2000/svg'/>"), type: "image/svg+xml" });
  await fetch(bob, stories);
  await n.settle();
  const seen = view(bob.device, bob.who, story, 0);
  expect(seen.held).toBe(true);
  expect(seen.typed?.kind === "message" && seen.typed.image !== null).toBe(true);
  // Carol isn't among the story's readers.
  expect(view(carol.device, carol.who, story, 0).held).toBe(false);

  const chat = await ok(bob, make("place.chat", { props: { name: "" }, readers: [alice.id], writers: [bob.id, alice.id] }));
  const reply = await ok(bob, say(chat, "so loud", { openTo: chat, props: { replyTo: story } }));
  await fetch(alice, chat);
  await n.settle();
  expect(items(alice.device, alice.who, chat)).toEqual([reply]);
  expect(alice.device.world.state(reply)?.props.replyTo).toBe(story);

  const highlight = await ok(alice, make("highlight", { in: stories, props: { name: "ponds" }, readers: [`read@${stories}`] }));
  const kept = await ok(alice, make("message", { in: highlight, relations: [{ rel: "includes", to: story }], readers: [`read@${highlight}`] }));
  await n.settle();
  expect(items(bob.device, bob.who, stories)).toContain(highlight);
  expect(items(bob.device, bob.who, highlight)).toEqual([kept]);
  expect(view(bob.device, bob.who, kept, 2).relations?.find((r) => r.rel === "includes")?.to.id).toBe(story);
});
