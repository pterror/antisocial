/**
 * The social graph over the relay, as the follow button acts: a follow of a person relates the
 * follower's follows place to their being and invites them to read it, so their device holds it and
 * their notices see it; a feed of what's followed reads each person's places the site names; a
 * private account's places refuse a follower until the account grants them read, which the core
 * enforces; going private takes anyone's read back after granting each follower theirs.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { perform as performAction, type Action } from "../src/actions.ts";
import { make, mark, say } from "../src/inputs.ts";
import { heardFrom, notices } from "../src/notifications.ts";
import { backlinks, feed, items } from "../src/views.ts";
import { fetch, net, ok, refused, type Net, type Person } from "./helpers.ts";

let n: Net;
let ana: Person, ben: Person, cy: Person;
const places: Record<string, { posts: string; gallery: string; follows: string }> = {};
beforeAll(async () => {
  n = await net("ana", "ben", "cy");
  ({ ana, ben, cy } = n.people as Record<"ana" | "ben" | "cy", Person>);
  for (const p of [ana, ben, cy]) {
    const posts = await ok(p, make("posts", { readers: ["*"] }));
    const gallery = await ok(p, make("gallery", { readers: ["*"] }));
    const follows = await ok(p, make("follows", { readers: ["*"] }));
    for (const [prop, value] of [["posts", posts], ["gallery", gallery], ["follows", follows]] as const) await ok(p, { do: "set", scope: p.id, prop, value });
    places[p.id] = { posts, gallery, follows };
  }
  await n.settle();
  for (const p of [ana, ben, cy]) for (const o of [ana, ben, cy]) if (o !== p) await fetch(p, o.id);
});
afterAll(() => n.stop());

const of = (p: Person) => {
  const x = places[p.id];
  if (x === undefined) throw new Error("no places");
  return x;
};

/** What the follow button does. */
async function follow(from: Person, to: Person, sitePlaces: (keyof ReturnType<typeof of>)[]): Promise<void> {
  await ok(from, { do: "relate", scope: of(from).follows, rel: "follows", to: to.id });
  await ok(from, { do: "invite", target: of(from).follows, recipient: to.id, roles: ["read"] });
  for (const k of sitePlaces) await perform(from, { do: "fetch", scope: of(to)[k] });
}
const perform = (p: Person, a: Action) => performAction(p.device, p.id, a);

test("a follow of a person reaches them by invite: their device takes it up, and their notices and backlinks see it", async () => {
  await follow(ana, ben, ["posts"]);
  await n.settle();
  const inbox = ben.device.world.inboxOf(ben.id);
  if (inbox === undefined) throw new Error("ben's device doesn't know his inbox");
  await fetch(ben, inbox);
  const invited = ben.device.world.invitations(ben.id);
  expect(invited).toContain(of(ana).follows);
  for (const s of invited) await fetch(ben, s);
  expect(backlinks(ben.device, ben.id, "follows")).toEqual([of(ana).follows]);
  const list = notices(ben.device, ben.who, { n: 20, settings: {}, defaults: ["rel/follows"] });
  expect(list.map((x) => [x.by, x.causes, x.places])).toEqual([[ana.id, ["rel/follows"], ["being"]]]);
});

test("a feed of what's followed reads each followed person's places the site names, and the viewer's own", async () => {
  const quip = await ok(ben, say(of(ben).posts, "a post"));
  const photo = await ok(ben, say(of(ben).gallery, "a photo"));
  const mine = await ok(ana, say(of(ana).gallery, "my photo"));
  await n.settle();
  await fetch(ana, of(ben).gallery);
  await fetch(ana, of(ben).posts);
  expect(feed(ana.device, ana.who, of(ana).follows, "follows", 10, ["posts"], [])).toEqual([quip]);
  expect(feed(ana.device, ana.who, of(ana).follows, "follows", 10, ["gallery"], [ana.id]).sort()).toEqual([mine, photo].sort());
  // A place followed as it is, without places named: as before.
  expect(feed(ana.device, ana.who, of(ana).follows, "follows", 10)).toEqual([]);
});

test("a private account's places refuse a follower until the account grants them read; going private keeps followers", async () => {
  // Cy goes private on her gallery, keeping ana, who already followed her.
  await follow(ana, cy, ["gallery"]);
  await ok(cy, { do: "grant", scope: of(cy).gallery, principal: ana.id, role: "read", until: null });
  await ok(cy, { do: "revoke", scope: of(cy).gallery, principal: "*", role: "read", deny: false });
  const secret = await ok(cy, say(of(cy).gallery, "for followers"));
  await n.settle();
  await fetch(ana, of(cy).gallery);
  expect(items(ana.device, ana.who, of(cy).gallery)).toContain(secret);
  // Ben asks: his follow is held as a request, and the gallery is refused him.
  await follow(ben, cy, ["gallery"]);
  expect(await refused(ben, { do: "fetch", scope: of(cy).gallery })).toBe("the relay won't serve it to you");
  // Confirm: a grant; now the relay serves it.
  await ok(cy, { do: "grant", scope: of(cy).gallery, principal: ben.id, role: "read", until: null });
  await n.settle();
  await fetch(ben, of(cy).gallery);
  expect(items(ben.device, ben.who, of(cy).gallery)).toContain(secret);
  // Public again: anyone reads it.
  await ok(cy, { do: "grant", scope: of(cy).gallery, principal: "*", role: "read", until: null });
});

test("whom notices are heard from: from those followed only, off, or everyone, by the most particular cause set", async () => {
  const post = await ok(ana, say(of(ana).posts, "a post to like", { openTo: of(ana).posts, writers: [`read@${of(ana).posts}`] }));
  await n.settle();
  for (const p of [ben, cy]) {
    await fetch(p, post);
    await ok(p, mark(post, "like", 1));
  }
  await n.settle();
  for (const p of [ben, cy]) {
    const inbox = ana.device.world.inboxOf(ana.id);
    if (inbox !== undefined) await fetch(ana, inbox);
    await fetch(ana, of(p).follows);
  }
  await fetch(ana, post);
  const likers = (from: Record<string, string>) => notices(ana.device, ana.who, { n: 20, settings: {}, defaults: ["born/message/mark/like"], from }).map((x) => x.by).sort();
  expect(likers({})).toEqual([ben.id, cy.id].sort());
  // Ana follows ben (from the first test), and no longer cy.
  await ok(ana, { do: "unrelate", scope: of(ana).follows, rel: "follows", to: cy.id });
  expect(likers({ "born/message/mark/like": "follows" })).toEqual([ben.id]);
  expect(likers({ "*": "follows", born: "everyone" })).toEqual([ben.id, cy.id].sort());
  expect(likers({ "born/message/mark/like": "none" })).toEqual([]);
  expect(heardFrom(ana.device, ana.id, { "*": "none" }, { by: ben.id, causes: ["rel/follows"] })).toBe(false);
});
