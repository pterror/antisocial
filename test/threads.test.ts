/**
 * Discord's threads and forum channels over the relay: a thread started from one person's message
 * by another is a place of its own whose readers are the channel's, that a third writes in from their
 * own device; it reads as archived by hand or after the inactivity it was made with, and a message
 * after takes it out; members join and leave by marks. A forum post is a thread born in the channel
 * with tags from the channel's list, which a filter narrows by; a forum channel is drawn by its own
 * composition inside its server's.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make, say } from "../src/inputs.ts";
import { labelsValue } from "../src/kinds.ts";
import { backlinks, page, view } from "../src/views.ts";
import { decodeComposition, encodeComposition, INNER, PRESETS, regionNamed, withInner } from "../src/composition.ts";
import { archiveAction, isArchived, joinAction, joined, membersOf, PARENT, startActions, threadOf } from "../public/space/threads.ts";
import { carried } from "../public/space/modules/labels.tsx";
import { grouped } from "../public/space/modules/threads-browser.tsx";
import { fetch, net, ok, refused, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person, dave: Person;
let server = "";
let general = "";
let starter = "";
beforeAll(async () => {
  n = await net("alice", "bob", "carol", "dave");
  ({ alice, bob, carol, dave } = n.people as Record<"alice" | "bob" | "carol" | "dave", Person>);
  server = await ok(alice, make("place.server", { name: "pond", readers: [bob.id, carol.id], writers: [alice.id, bob.id, carol.id] }));
  general = await ok(alice, make("place.channel", { in: server, name: "general", readers: [`read@${server}`], writers: [`write@${server}`] }));
  for (const p of [bob, carol]) {
    await fetch(p, server);
    await fetch(p, general);
  }
  starter = await ok(carol, say(general, "who's free saturday?", { openTo: server }));
  await n.settle();
});
afterAll(() => n.stop());

const seen = (p: Person, id: string) => view(p.device, p.who, id, 2);

test("a thread started from someone else's message is a place under it, read by the channel's readers and written in from another device", async () => {
  const { thread, first } = startActions({ channel: general, starter, name: "saturday walk", message: "thinking the reservoir", archiveAfter: 60, labels: {}, openTo: server });
  const made = await ok(alice, thread);
  const opening = first(made);
  expect(opening).not.toBeNull();
  if (opening !== null) await ok(alice, opening);
  await n.settle();
  // The starter's view carries the thread it started, as its box under it draws.
  const fromStarter = threadOf(seen(bob, starter));
  expect(fromStarter?.id).toBe(made);
  expect(backlinks(bob.device, general, PARENT)).toContain(made);
  await ok(bob, say(made, "saturday works!!", { openTo: server }));
  await n.settle();
  const t = seen(carol, made);
  expect(t.held).toBe(true);
  expect((t.contains ?? []).filter((c) => c.kind === "message").map((c) => (c.typed?.kind === "message" ? c.typed.text : ""))).toEqual(["thinking the reservoir", "saturday works!!"]);
  // Dave reads nothing of the server, so nothing of its threads either.
  expect(await refused(dave, { do: "fetch", scope: made })).toBe("the relay won't serve it to you");
});

test("archived as readers see it: by hand until someone writes, after its inactivity, and out again by hand", async () => {
  const { thread } = startActions({ channel: general, starter: null, name: "pond cleanup", message: "", archiveAfter: 60, labels: {}, openTo: server });
  const made = await ok(carol, thread);
  await ok(carol, say(made, "bring gloves", { openTo: server }));
  await n.settle();
  for (const p of [alice, bob]) await fetch(p, made);
  expect(isArchived(seen(bob, made), Date.now())).toBe(false);
  expect(isArchived(seen(bob, made), Date.now() + 61 * 60_000)).toBe(true);
  await ok(bob, archiveAction(made, true));
  await n.settle();
  expect(isArchived(seen(alice, made), Date.now())).toBe(true);
  await new Promise((r) => setTimeout(r, 5));
  await ok(alice, say(made, "found a newt", { openTo: server }));
  await n.settle();
  expect(isArchived(seen(carol, made), Date.now())).toBe(false);
  // The browser puts it with the active ones again.
  const all = backlinks(carol.device, general, PARENT).map((id) => seen(carol, id));
  expect(grouped(all, carol.id, Date.now(), "cleanup").joined.map((t) => t.id)).toEqual([made]);
});

test("members join and leave by marks; starting or writing in a thread makes one a member until they leave", async () => {
  const { thread } = startActions({ channel: general, starter: null, name: "heron club", message: "", archiveAfter: 60, labels: {}, openTo: server });
  const made = await ok(alice, thread);
  await n.settle();
  for (const p of [bob, carol]) await fetch(p, made);
  expect(joined(seen(alice, made), alice.id)).toBe(true);
  expect(joined(seen(bob, made), bob.id)).toBe(false);
  await ok(bob, joinAction(made, true));
  await ok(alice, joinAction(made, false));
  await n.settle();
  expect(joined(seen(bob, made), bob.id)).toBe(true);
  expect(joined(seen(alice, made), alice.id)).toBe(false);
  const marks = [{ id: bob.id, value: "joined" }, { id: alice.id, value: "left" }];
  expect(membersOf(seen(carol, made), marks).sort()).toEqual([bob.id].sort());
});

test("a forum channel's posts are threads with tags from its list, which a filter narrows by, and the channel draws itself inside its server", async () => {
  const forum = await ok(alice, make("place.channel", { in: server, name: "pond-log", props: { composition: encodeComposition(INNER["forum-channel"]), tagsOffered: [{ text: "sighting", emoji: "🐸", colours: null }, { text: "question", emoji: "❓", colours: null }] }, readers: [`read@${server}`], writers: [`write@${server}`] }));
  for (const p of [bob, carol]) await fetch(p, forum);
  const post = async (p: Person, name: string, tags: string[]) => {
    const { thread, first } = startActions({ channel: forum, starter: null, name, message: `${name}!`, archiveAfter: 60, labels: { tags: tags.map((text) => ({ text, emoji: "", colours: null })) }, openTo: server });
    const made = await ok(p, thread);
    const opening = first(made);
    if (opening !== null) await ok(p, opening);
    return made;
  };
  const frogs = await post(bob, "eleven frogs", ["sighting"]);
  const notebook = await post(carol, "best notebook?", ["question"]);
  await n.settle();
  const f = seen(bob, forum);
  expect(labelsValue(f.props?.tagsOffered)).toEqual([{ text: "sighting", emoji: "🐸", colours: null }, { text: "question", emoji: "❓", colours: null }]);
  const posts = (f.contains ?? []).filter((c) => c.kind === "place.thread");
  expect(posts.map((p) => p.id).sort()).toEqual([frogs, notebook].sort());
  expect(posts.filter((p) => carried(p, "tags").includes("sighting")).map((p) => p.id)).toEqual([frogs]);
  // The page a windowed list reads lists only the feed's kinds.
  await ok(bob, joinAction(frogs, true));
  await n.settle();
  const inThread = await page(alice.device, alice.who, frogs, undefined, 10, ["message"]);
  expect(inThread.ids.map((id) => view(alice.device, alice.who, id, 0).kind)).toEqual(["message"]);
  // Inside the server, the channel's own tree replaces the conversation, with its own item tree.
  const own = decodeComposition(f.typed?.kind === "place" ? f.typed.look.composition : null);
  expect(own).not.toBeNull();
  if (own === null) return;
  const drawn = withInner(PRESETS.server, own.value);
  const conversation = regionNamed(drawn.layout, "conversation");
  expect(conversation?.item?.region).toBe("item");
  expect(conversation?.children.some((c) => "region" in c && c.region === "forum-bar")).toBe(true);
  expect(regionNamed(drawn.layout, "trail")).toBeNull();
  expect(drawn.item).toBe(PRESETS.server.item);
});
