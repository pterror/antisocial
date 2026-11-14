/**
 * Profiles are things of their own, related to beings many-to-many: a being presents a profile when
 * it relates to it by `presents` and the profile relates back by `presenter`. One being can present
 * several (everywhere, and one per space); one profile can be presented by several beings.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make, presentProfile, profile } from "../src/inputs.ts";
import { nameOf, profileOf, profilesIn, view } from "../src/views.ts";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person;
let server = "";
let team = "";
beforeAll(async () => {
  n = await net("alice", "bob", "carol");
  ({ alice, bob, carol } = n.people as Record<"alice" | "bob" | "carol", Person>);
  for (const p of [alice, bob, carol]) {
    const mine = await ok(p, profile(p.id, p.id, { name: `${p.device.name.split("'")[0] ?? ""} (shown)`, handle: p.device.name.split("'")[0] ?? "" }));
    await ok(p, presentProfile(p.id, mine));
  }
  server = await ok(alice, make("place.server", { name: "pond", readers: [bob.id, carol.id], writers: [alice.id, bob.id, carol.id] }));
  await fetch(bob, server);
  await fetch(carol, server);
  const nick = await ok(bob, profile(bob.id, server, { name: "frogking" }, server));
  await ok(bob, presentProfile(bob.id, nick));
  // Carol makes a profile claiming Bob as its presenter; Bob never presents it.
  await ok(carol, profile(bob.id, server, { name: "bob is a toad" }, server));
  // A profile Alice and Carol both present, as a team; Bob relates to it, but it doesn't name him.
  team = await ok(alice, make("profile", { in: server, readers: [`read@${server}`], props: { name: "pond council", for: server }, relations: [{ rel: "presenter", to: alice.id }, { rel: "presenter", to: carol.id }] }));
  await ok(alice, presentProfile(alice.id, team));
  await fetch(carol, team);
  await ok(carol, presentProfile(carol.id, team));
  await ok(bob, presentProfile(bob.id, team));
  await n.settle();
  for (const p of [alice, bob, carol]) for (const o of [alice, bob, carol]) await fetch(p, o.id);
  await n.settle();
});
afterAll(() => n.stop());

test("a being is shown by the profile it presents, everywhere", () => {
  expect(nameOf(alice.device, bob.id, alice.who)).toBe("bob (shown)");
  expect(view(alice.device, alice.who, bob.id, 0).profile).toMatchObject({ name: "bob (shown)", handle: "bob", here: false });
  expect(view(alice.device, alice.who, bob.id, 0).owner).toBeDefined();
});

test("in a space, its own profile for that space shows, with the rest from everywhere's", () => {
  expect(profileOf(alice.device, alice.who, bob.id, server)).toMatchObject({ name: "frogking", handle: "bob", here: true });
  expect(profileOf(alice.device, alice.who, bob.id, "elsewhere")).toMatchObject({ name: "bob (shown)", here: false });
});

test("a profile that names a being who doesn't present it shows nothing for them", () => {
  expect(profilesIn(alice.device, alice.who, server)[bob.id]?.name).toBe("frogking");
});

test("one profile, presented by two beings, shows for both; relating to it alone isn't presenting it", () => {
  const here = profilesIn(alice.device, alice.who, server);
  expect(here[alice.id]?.name).toBe("pond council");
  expect(here[carol.id]?.name).toBe("pond council");
  expect(here[bob.id]?.id).not.toBe(team);
});
