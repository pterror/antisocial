/**
 * The shapes of social networks and chat platforms, each built from the same generic actions over a
 * real relay. No shape has code of its own; the test is what inputs it takes.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make, mark, say } from "../src/inputs.ts";
import { chain, feed, items, mutual, score, tally, view } from "../src/views.ts";
import { fetch, net, ok, refused, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person, dave: Person;
beforeAll(async () => {
  n = await net("alice", "bob", "carol", "dave");
  ({ alice, bob, carol, dave } = n.people as Record<"alice" | "bob" | "carol" | "dave", Person>);
});
afterAll(() => n.stop());

const textsIn = (p: Person, container: string) => items(p.device, p.who, container).map((i) => p.device.world.state(i)?.props.text);

test("timeline: follow someone's posts, see them newest first, reply, repost and quote", async () => {
  const posts = await ok(alice, make("posts", { name: "alice's posts", readers: [bob.id, carol.id] }));
  const follows = await ok(bob, make("follows", { name: "bob follows" }));
  await ok(bob, { do: "relate", scope: follows, rel: "follows", to: posts });
  await fetch(bob, posts);
  // Followers may reply: readers of the posts container may put things in each post.
  const first = await ok(alice, say(posts, "first post", { writers: [`read@${posts}`] }));
  const second = await ok(alice, say(posts, "second post", { writers: [`read@${posts}`] }));
  await n.settle();
  expect(feed(bob.device, bob.who, follows, "follows", 10)).toEqual([second, first]);

  await ok(bob, say(first, "a reply"));
  const bobsPosts = await ok(bob, make("posts", { name: "bob's posts", readers: [alice.id, carol.id] }));
  const repost = await ok(bob, make("message", { in: bobsPosts, readers: [`read@${bobsPosts}`], relations: [{ rel: "reposts", to: first }] }));
  const quote = await ok(bob, say(bobsPosts, "this, but louder", { relations: [{ rel: "reposts", to: first }] }));
  await n.settle();
  expect(textsIn(alice, first)).toEqual(["a reply"]);
  await fetch(alice, bobsPosts);
  expect(chain(alice.device, repost, "reposts")).toEqual([repost, first]);
  expect(alice.device.world.state(quote)?.props.text).toBe("this, but louder");
});

test("reblog chain: each reblog adds to the one before and the chain walks back to the start", async () => {
  const blogA = await ok(alice, make("blog", { readers: ["*"] }));
  const blogB = await ok(bob, make("blog", { readers: ["*"] }));
  const blogC = await ok(carol, make("blog", { readers: ["*"] }));
  const original = await ok(alice, say(blogA, "a picture of a frog"));
  await fetch(bob, blogA);
  const b = await ok(bob, say(blogB, "the frog is so good", { relations: [{ rel: "reposts", to: original }] }));
  await fetch(carol, blogB);
  await fetch(carol, original);
  const c = await ok(carol, say(blogC, "FROG", { relations: [{ rel: "reposts", to: b }] }));
  expect(chain(carol.device, c, "reposts").map((i) => carol.device.world.state(i)?.props.text)).toEqual(["FROG", "the frog is so good", "a picture of a frog"]);
});

test("channel server: channels and threads inside a server, a moderator role held in the server, bans", async () => {
  const members = [alice.id, bob.id, carol.id];
  const server = await ok(alice, make("place.server", { name: "the server", readers: members, writers: members }));
  await ok(alice, { do: "grant", scope: server, principal: carol.id, role: "mod", until: null });
  const channel = await ok(alice, make("place.channel", { in: server, name: "general", readers: [`read@${server}`], writers: [`write@${server}`], admins: [`mod@${server}`] }));
  for (const p of [bob, carol]) await fetch(p, server);
  await fetch(bob, channel);
  const topic = await ok(bob, say(channel, "thread: what are we playing", { openTo: server }));
  await fetch(carol, channel);
  await ok(carol, say(topic, "noughts"));
  await n.settle();
  expect(textsIn(bob, topic)).toEqual(["noughts"]);
  expect(items(bob.device, bob.who, server)).toEqual([channel]);

  // The moderator holds admin in the channel only through her role in the server.
  await ok(carol, { do: "revoke", scope: channel, principal: bob.id, role: "*", deny: true });
  await n.settle();
  // A ban takes away read too, so the banned device never receives it, and what it posts next pins
  // the channel as it was before the ban: the core says it belongs (concurrent with the ban).
  const after = await ok(bob, say(channel, "can I still post?"));
  await n.settle();
  expect(items(alice.device, alice.who, channel)).toContain(after);
  // What moderation can do about it is hide it.
  await ok(carol, { do: "relate", scope: channel, rel: "hides", to: after });
  await n.settle();
  expect(items(alice.device, alice.who, channel)).not.toContain(after);
  expect(await refused(dave, say(channel, "let me in"))).toContain("doesn't hold");
});

test("DMs and group DMs: a place only its members read, found through an invitation", async () => {
  const dm = await ok(alice, make("place.chat", { readers: [dave.id], writers: [alice.id, dave.id] }));
  await ok(alice, say(dm, "hey dave"));
  await ok(alice, { do: "invite", target: dm, recipient: dave.id, roles: ["read"] });
  const inbox = dave.device.world.inboxOf(dave.id) ?? "";
  await fetch(dave, inbox);
  const [invited] = dave.device.world.invitations(dave.id);
  expect(invited).toBe(dm);
  await fetch(dave, dm);
  expect(textsIn(dave, dm)).toEqual(["hey dave"]);
  expect((await refused(bob, { do: "fetch", scope: dm }))).toBe("the relay won't serve it to you");

  const group = await ok(alice, make("place.chat", { readers: [bob.id, carol.id], writers: [alice.id, bob.id, carol.id] }));
  await ok(alice, say(group, "the three of us"));
  for (const p of [bob, carol]) await fetch(p, group);
  await ok(carol, say(group, "yes"));
  await n.settle();
  expect(textsIn(bob, group)).toEqual(["the three of us", "yes"]);
});

test("forum: a community with nested comments and votes, sorted by score", async () => {
  const members = [alice.id, bob.id, carol.id];
  const forum = await ok(alice, make("community", { name: "frogs", readers: members, writers: members }));
  for (const p of [bob, carol]) await fetch(p, forum);
  const p1 = await ok(bob, say(forum, "best frog?", { openTo: forum }));
  const p2 = await ok(carol, say(forum, "frog facts", { openTo: forum }));
  const c1 = await ok(alice, say(p1, "the tree frog", { openTo: forum }));
  await ok(carol, say(c1, "agreed"));
  for (const p of [alice, bob, carol]) await fetch(p, forum);
  await ok(alice, mark(p2, "vote", 1));
  await ok(bob, mark(p2, "vote", 1));
  await ok(carol, mark(p1, "vote", -1));
  await n.settle();
  const posts = items(alice.device, alice.who, forum).filter((i) => alice.device.world.state(i)?.kind === "message");
  const ranked = [...posts].sort((a, b) => score(alice.device, alice.who, b, "vote") - score(alice.device, alice.who, a, "vote"));
  expect(ranked).toEqual([p2, p1]);
  expect(textsIn(alice, c1)).toEqual(["agreed"]);
});

test("image posting: a post with a picture, fetched by a follower", async () => {
  const photos = await ok(alice, make("posts", { name: "photos", readers: [bob.id] }));
  const post = await ok(alice, say(photos, "sunset"));
  const picture = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  await ok(alice, { do: "attach", scope: post, prop: "image", base64: btoa(String.fromCharCode(...picture)), type: "image/png" });
  await fetch(bob, photos);
  await bob.device.fetchBlobs(post, bob.who);
  const ref = bob.device.world.state(post)?.props.image ?? null;
  expect(bob.device.world.openBlob(post, ref)).toEqual(picture);
  await fetch(carol, alice.id);
  expect(await refused(carol, { do: "fetch", scope: post })).toBe("the relay won't serve it to you");
});

test("stories: a post readable only until it runs out", async () => {
  const stories = await ok(alice, make("stories", { readers: [bob.id, carol.id] }));
  const story = await ok(alice, say(stories, "on the bus", { until: Date.now() + 300 }));
  await fetch(bob, stories);
  expect(textsIn(bob, stories)).toEqual(["on the bus"]);
  await Bun.sleep(400);
  expect(textsIn(bob, stories)).toEqual([]);
  expect(await refused(carol, { do: "fetch", scope: story })).toBe("the relay won't serve it to you");
  // What bob already received stays on his device: a disclosure can't be taken back.
  expect(bob.device.world.holds(story)).toBe(true);
});

test("profile: what a being says about itself, and a page anyone can read", async () => {
  await ok(bob, { do: "set", scope: bob.id, prop: "bio", value: "frog enjoyer" });
  const page = await ok(bob, make("page", { name: "bob's page", readers: ["*"] }));
  await ok(bob, { do: "set", scope: bob.id, prop: "page", value: page });
  await fetch(dave, bob.id);
  expect(dave.device.world.state(bob.id)?.props.bio).toBe("frog enjoyer");
  await fetch(dave, page);
  expect(view(dave.device, dave.who, page, 1).name).toBe("bob's page");
});

test("follow and friend graphs: friends are mutual follows", async () => {
  const [aPosts, bPosts, cPosts] = await Promise.all([alice, bob, carol].map((p) => ok(p, make("posts", { readers: ["*"] }))));
  const aFollows = await ok(alice, make("follows"));
  const bFollows = await ok(bob, make("follows", { readers: ["*"] }));
  await ok(alice, { do: "relate", scope: aFollows, rel: "follows", to: bPosts ?? "" });
  await ok(alice, { do: "relate", scope: aFollows, rel: "follows", to: cPosts ?? "" });
  await ok(bob, { do: "relate", scope: bFollows, rel: "follows", to: aPosts ?? "" });
  for (const s of [aPosts, bPosts, cPosts, bFollows]) await fetch(alice, s ?? "");
  expect(mutual(alice.device, aFollows, "follows")).toEqual([bob.id]);
});

test("reactions: each person's latest reaction counts once", async () => {
  const chat = await ok(alice, make("place.chat", { readers: [bob.id, carol.id], writers: [alice.id, bob.id, carol.id] }));
  const msg = await ok(alice, say(chat, "frog", { openTo: chat }));
  for (const p of [bob, carol]) await fetch(p, chat);
  await ok(bob, mark(msg, "react", "+1"));
  await ok(carol, mark(msg, "react", "+1"));
  await ok(bob, mark(msg, "react", "heart"));
  await n.settle();
  expect(tally(alice.device, alice.who, msg, "react")).toEqual({ "+1": 1, heart: 1 });
});

test("pins and moderation: pinned items, hidden items", async () => {
  const chat = await ok(alice, make("place.chat", { readers: [bob.id], writers: [alice.id, bob.id] }));
  const keep = await ok(alice, say(chat, "rules: be nice"));
  await fetch(bob, chat);
  const spam = await ok(bob, say(chat, "buy frogs"));
  await ok(alice, { do: "relate", scope: chat, rel: "pins", to: keep });
  await ok(alice, { do: "relate", scope: chat, rel: "hides", to: spam });
  await n.settle();
  expect(bob.device.world.state(chat)?.relations.filter((r) => r.rel === "pins").map((r) => r.to)).toEqual([keep]);
  expect(textsIn(bob, chat)).toEqual(["rules: be nice"]);
});
