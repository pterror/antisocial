/**
 * What concerns a being, as the stand-in reads it: others' items born in its things, others'
 * relations to them, and mentions of it, of a role it holds where said, and of everyone; filtered
 * by what the being chose to hear about, nearest place first.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make, mark, presentProfile, profile, say } from "../src/inputs.ts";
import { heard, notices } from "../src/notifications.ts";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person;
let posts = "", post = "", server = "", channel = "", reply = "", like = "", bobFollows = "", mention = "", everyone = "", roleCall = "", chatter = "";
beforeAll(async () => {
  n = await net("alice", "bob", "carol");
  ({ alice, bob, carol } = n.people as Record<"alice" | "bob" | "carol", Person>);
  await ok(alice, presentProfile(alice.id, await ok(alice, profile(alice.id, alice.id, { handle: "al.ice" }))));
  posts = await ok(alice, make("posts", { readers: [bob.id, carol.id] }));
  post = await ok(alice, say(posts, "first light", { openTo: posts, writers: [`read@${posts}`] }));
  server = await ok(alice, make("place.server", { name: "pond", readers: [bob.id, carol.id], writers: [alice.id, bob.id, carol.id] }));
  await ok(alice, { do: "grant", scope: server, principal: alice.id, role: "mod", until: null });
  channel = await ok(alice, make("place.channel", { in: server, name: "general", readers: [`read@${server}`], writers: [`write@${server}`] }));
  for (const p of [bob, carol]) for (const s of [alice.id, posts, post, server, channel]) await fetch(p, s);
  reply = await ok(bob, say(post, "lovely"));
  like = await ok(carol, mark(post, "like", 1));
  await ok(carol, mark(post, "like", 0));
  bobFollows = await ok(bob, make("follows", { readers: [alice.id], relations: [{ rel: "follows", to: posts }] }));
  mention = await ok(bob, say(channel, "@al.ice are you coming", { openTo: server }));
  everyone = await ok(carol, say(channel, "@everyone dinner at six", { openTo: server }));
  roleCall = await ok(carol, say(channel, "@mod someone posted a toad", { openTo: server }));
  chatter = await ok(bob, say(channel, "anyway", { openTo: server }));
  await n.settle();
  for (const s of [reply, bobFollows, mention, everyone, roleCall, chatter]) await fetch(alice, s);
  await n.settle();
});
afterAll(() => n.stop());

const all = (settings: Record<string, string[]> = {}, defaults = ["*"]) => notices(alice.device, alice.who, { n: 50, settings, defaults });
const causesOf = (list: ReturnType<typeof all>, item: string) => list.find((x) => x.item === item)?.causes ?? [];

test("replies, follows and mentions of every kind reach the being; a like taken back doesn't", () => {
  const list = all();
  expect(causesOf(list, reply)).toEqual(["born/message/message"]);
  expect(causesOf(list, mention)).not.toContain("born/message/message");
  expect(causesOf(list, bobFollows)).toEqual(["rel/follows"]);
  expect(causesOf(list, mention)).toEqual(["born/place.channel/message", "mention/you"]);
  expect(causesOf(list, everyone)).toContain("mention/everyone");
  expect(causesOf(list, roleCall)).toContain("mention/role/mod");
  expect(list.some((x) => x.item === like)).toBe(false);
  expect(causesOf(list, chatter)).toEqual(["born/place.channel/message"]);
  expect(all({}, ["born/message", "rel", "mention"]).some((x) => x.item === chatter)).toBe(false);
  expect(list.every((x) => x.by !== alice.id)).toBe(true);
});

test("a cause is heard when it, or a path above it, is chosen", () => {
  expect(heard(["mention/role/mod"], ["mention"])).toBe(true);
  expect(heard(["born/message/mark/like"], ["born/message/message"])).toBe(false);
  expect(heard(["rel/follows"], ["*"])).toBe(true);
});

test("the nearest place with a setting decides: a server set to mentions only, a thread muted, everything in a channel", () => {
  const mentionsOnly = all({ [server]: ["mention/you", "mention/role"] });
  expect(mentionsOnly.some((x) => x.item === everyone)).toBe(false);
  expect(mentionsOnly.some((x) => x.item === mention)).toBe(true);
  expect(mentionsOnly.some((x) => x.item === reply)).toBe(true);
  expect(all({ [post]: [] }).some((x) => x.item === reply)).toBe(false);
  expect(causesOf(all({ [channel]: ["in"] }), chatter)).toContain("in/message");
  expect(all({}, ["mention"]).map((x) => x.item).sort()).toEqual([mention, everyone, roleCall].sort());
});
