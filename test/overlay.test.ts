/**
 * A member's profile in one space (an overlay): made and owned by the member, readable by the
 * space's readers, born in the space; an overlay names only the being that made it.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make } from "../src/inputs.ts";
import { items, view } from "../src/views.ts";
import { overlaysIn } from "../public/space/modules/space-profile.tsx";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person;
let server = "";
beforeAll(async () => {
  n = await net("alice", "bob", "carol");
  ({ alice, bob, carol } = n.people as Record<"alice" | "bob" | "carol", Person>);
  server = await ok(alice, make("place.server", { name: "pond", readers: [bob.id, carol.id], writers: [alice.id, bob.id, carol.id] }));
  await fetch(bob, server);
  await fetch(carol, server);
  await ok(bob, make("overlay", { in: server, props: { of: server, name: "frogking" }, readers: [`read@${server}`] }));
  // Carol tries to name Bob: her overlay is hers, whatever it says.
  await ok(carol, make("overlay", { in: server, props: { of: server, name: "bob is a toad" }, readers: [`read@${server}`] }));
  await n.settle();
});
afterAll(() => n.stop());

test("a member's overlay is read by the space's readers, and names only its own maker", () => {
  const related = items(alice.device, alice.who, server).map((id) => view(alice.device, alice.who, id, 0));
  const names = overlaysIn(server, related);
  expect(names.get(bob.id)).toEqual({ name: "frogking" });
  expect(names.get(carol.id)).toEqual({ name: "bob is a toad" });
  expect([...names.keys()].sort()).toEqual([bob.id, carol.id].sort());
});

test("an overlay for another space names nobody here", () => {
  const elsewhere = overlaysIn("another", items(alice.device, alice.who, server).map((id) => view(alice.device, alice.who, id, 0)));
  expect(elsewhere.size).toBe(0);
});
