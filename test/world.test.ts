import { afterAll, expect, test } from "bun:test";
import { perform } from "../src/actions.ts";
import { say } from "../src/inputs.ts";
import { items, view } from "../src/views.ts";
import { buildWorld } from "../src/world.ts";

const s = await buildWorld();
afterAll(async () => {
  for (const d of s.devices.values()) d.close();
  await s.relay.stop();
});

const id = (name: string): string => {
  const e = s.directory.entries.find((x) => x.name === name);
  if (!e) throw new Error(`no ${name}`);
  return e.id;
};
const device = (name: string) => {
  const d = s.devices.get(name);
  if (!d) throw new Error(`no ${name}`);
  return d;
};
const settleAll = async () => {
  for (const d of s.devices.values()) await d.settle();
  for (const d of s.devices.values()) await d.settle();
};

test("dave, who knows only mira's page, reads the game on it but not the chat it came from", async () => {
  const dave = device("dave's desktop");
  const me = dave.identity(id("dave"));
  expect(await perform(dave, id("dave"), { do: "fetch", scope: id("noughts (game)") })).toEqual({ ok: true });
  expect(view(dave, me, id("mira's corner (page)"), 2).contains?.[0]?.kind).toBe("game.tictactoe");
  expect((await perform(dave, id("dave"), { do: "fetch", scope: id("the group (chat)") })).ok).toBe(false);
});

test("a move made on the phone shows up wherever the game is held, and the game's rules refuse a second one", async () => {
  const phone = device("alice's phone");
  const game = id("noughts (game)");
  expect(await perform(phone, id("alice"), { do: "verb", scope: game, verb: "move", args: { cell: 0 } })).toEqual({ ok: true });
  expect(await perform(phone, id("alice"), { do: "verb", scope: game, verb: "move", args: { cell: 1 } })).toEqual({ ok: false, reason: "not your turn" });
  await settleAll();
  expect(device("bob's laptop").world.state(game)?.props.cells).toBe("o   x    ");
});

test("only bob, invited through his inbox, can see that mira is alice", () => {
  const bob = device("bob's laptop");
  const carol = device("carol's tablet");
  expect(view(bob, bob.identity(id("bob")), id("mira"), 2).linkedTo?.map((n) => n.name)).toEqual(["alice"]);
  expect(view(carol, carol.identity(id("carol")), id("mira"), 2).linkedTo).toEqual([]);
});

test("a post is one op and reaches another member's device live through the relay", async () => {
  const chat = id("the group (chat)");
  const bob = device("bob's laptop");
  const posted = await perform(bob, id("bob"), say(chat, "live?"));
  expect(posted.ok).toBe(true);
  await settleAll();
  const carol = device("carol's tablet");
  const texts = items(carol, carol.identity(id("carol")), chat).map((i) => carol.world.state(i)?.props.text);
  expect(texts).toContain("live?");
});

test("a refused post leaves nothing on the relay and shows nowhere", async () => {
  const bob = device("bob's laptop");
  const page = id("mira's corner (page)");
  expect(await perform(bob, id("bob"), { do: "fetch", scope: page })).toEqual({ ok: true });
  const out = await perform(bob, id("bob"), say(page, "guestbook: nice page"));
  expect(out).toEqual({ ok: false, reason: "you can't put things in there" });
  await settleAll();
  const [stray] = [...bob.refusedHere];
  expect(stray).toBeDefined();
  expect(s.relay.world.holds(stray ?? "")).toBe(false);
  expect(items(bob, bob.identity(id("bob")), page)).not.toContain(stray);
  const dave = device("dave's desktop");
  expect(dave.world.holds(stray ?? "")).toBe(false);
});

test("the playlist is writable by whoever can write the chat it was put in", async () => {
  const bob = device("bob's laptop");
  const list = id("songs for the drive (list)");
  expect(await perform(bob, id("bob"), { do: "fetch", scope: list })).toEqual({ ok: true });
  expect(await perform(bob, id("bob"), { do: "change", scope: list, prop: "doc", changes: [{ list: "items", push: { title: "b", where: "x" } }] })).toEqual({ ok: true });
});
