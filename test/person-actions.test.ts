/**
 * Mute, block and restrict as bundles of primitives, each undone by its inverse, and how views honour
 * them: muted authors' items marked for the muter alone, restricted authors' items in someone's things
 * shown only to them and the owner, and no notices from those quieted.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Action, Json } from "../src/actions.ts";
import { make, say } from "../src/inputs.ts";
import { items, view } from "../src/views.ts";
import { notices } from "../src/notifications.ts";
import { inForce, personActionsOptions, run, type PersonActionsNeeds } from "../public/space/modules/person-actions.tsx";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person;
let posts = "", post = "", bobReply = "", carolReply = "", prefs = "";
const setPrefs = async (settings: Record<string, Json>) => {
  await ok(alice, { do: "set", scope: prefs, prop: "settings", value: settings });
  await n.settle();
};
beforeAll(async () => {
  n = await net("alice", "bob", "carol");
  ({ alice, bob, carol } = n.people as Record<"alice" | "bob" | "carol", Person>);
  prefs = await ok(alice, make("prefs", {}));
  await ok(alice, { do: "set", scope: alice.id, prop: "prefs", value: prefs });
  posts = await ok(alice, make("posts", { readers: [bob.id, carol.id] }));
  post = await ok(alice, say(posts, "first light", { openTo: posts, writers: [`read@${posts}`] }));
  for (const p of [bob, carol]) for (const s of [posts, post]) await fetch(p, s);
  bobReply = await ok(bob, say(post, "lovely"));
  carolReply = await ok(carol, say(post, "agreed"));
  await n.settle();
  for (const p of [alice, bob, carol]) for (const s of [bobReply, carolReply]) await fetch(p, s);
});
afterAll(() => n.stop());

test("a muted author's items are marked for the muter alone, still listed; a quieted one sends no notices", async () => {
  await setPrefs({ mute: [bob.id], quiet: [carol.id] });
  expect(view(alice.device, alice.who, bobReply, 0).muted).toBe(true);
  expect(view(alice.device, alice.who, carolReply, 0).muted).toBeUndefined();
  expect(view(carol.device, carol.who, bobReply, 0).muted).toBeUndefined();
  expect(items(alice.device, alice.who, post)).toContain(bobReply);
  const heard = notices(alice.device, alice.who, { n: 20, settings: {}, defaults: ["*"] }).map((x) => x.by);
  expect(heard).toContain(bob.id);
  expect(heard).not.toContain(carol.id);
  await setPrefs({});
});

test("a restricted author's items in the owner's things are shown only to them and the owner", async () => {
  await ok(alice, { do: "relate", scope: alice.id, rel: "restricts", to: bob.id });
  for (const p of [bob, carol]) await fetch(p, alice.id);
  await n.settle();
  expect(items(alice.device, alice.who, post)).toContain(bobReply);
  expect(items(bob.device, bob.who, post)).toContain(bobReply);
  expect(items(carol.device, carol.who, post)).not.toContain(bobReply);
  expect(items(carol.device, carol.who, post)).toContain(carolReply);
  await ok(alice, { do: "unrelate", scope: alice.id, rel: "restricts", to: bob.id });
  await fetch(carol, alice.id);
  await n.settle();
  expect(items(carol.device, carol.who, post)).toContain(bobReply);
});

test("a bundle runs its primitives in order and its undo runs their inverses", async () => {
  const settings: Record<string, Json> = {};
  const acts: Action[] = [];
  const needs: PersonActionsNeeds = {
    me: () => "me",
    shownPerson: () => null,
    setting: (key) => ({ get: () => settings[key], set: (v) => { settings[key] = v; return Promise.resolve({ ok: true }); } }),
    restricted: () => [],
    places: () => ["my-posts", "my-follows"],
    act: (a) => { acts.push(a); return Promise.resolve({ ok: true }); },
    more: () => [],
    personMore: () => [],
    icon: () => null,
  };
  const [, block] = personActionsOptions.decode({}).actions;
  if (block === undefined) throw new Error("no block");
  expect(await run(block, needs, "them", false)).toEqual({ ok: true });
  expect(settings).toEqual({ mute: ["them"], quiet: ["them"] });
  expect(acts).toEqual([{ do: "revoke", scope: "my-posts", principal: "them", role: "read", deny: true }, { do: "revoke", scope: "my-follows", principal: "them", role: "read", deny: true }]);
  expect(inForce(block, needs, "them")).toBe(true);
  await run(block, needs, "them", true);
  expect(settings).toEqual({ mute: [], quiet: [] });
  expect(acts.slice(2).map((a) => a.do)).toEqual(["grant", "grant"]);
  expect(inForce(block, needs, "them")).toBe(false);
});

test("a refused primitive stops the bundle there, with the core's reason", async () => {
  const needs: PersonActionsNeeds = { me: () => "me", shownPerson: () => null, setting: () => ({ get: () => undefined, set: () => Promise.resolve({ ok: true }) }), restricted: () => [], places: () => ["p"], act: () => Promise.resolve({ ok: false, reason: "needs admin" }), more: () => [], personMore: () => [], icon: () => null };
  expect(await run({ label: "x", undo: "y", does: ["restrict", "mute"] }, needs, "them", false)).toEqual({ ok: false, reason: "needs admin" });
});

test("an unknown primitive is refused when the composition loads", () => {
  expect(() => personActionsOptions.decode({ actions: [{ label: "Nuke", does: ["erase"] }] })).toThrow();
});
