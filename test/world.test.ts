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

const id = (key: string): string => {
  const e = s.directory.entries.find((x) => x.key === key);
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
  const dave = device("Gloria's computer");
  const me = dave.identity(id("gloria"));
  expect(await perform(dave, id("gloria"), { do: "fetch", scope: id("game") })).toEqual({ ok: true });
  expect(view(dave, me, id("page"), 2).contains?.[0]?.kind).toBe("game.tictactoe");
  expect((await perform(dave, id("gloria"), { do: "fetch", scope: id("groupchat") })).ok).toBe(false);
});

test("a move made on the phone shows up wherever the game is held, and the game's rules refuse a second one", async () => {
  const phone = device("priya's phone");
  const game = id("game");
  expect(await perform(phone, id("priya"), { do: "verb", scope: game, verb: "move", args: { cell: 0 } })).toEqual({ ok: true });
  expect(await perform(phone, id("priya"), { do: "verb", scope: game, verb: "move", args: { cell: 1 } })).toEqual({ ok: false, reason: "not your turn" });
  await settleAll();
  expect(device("tomek's laptop").world.state(game)?.props.cells).toBe("o   x    ");
});

test("only bob, invited through his inbox, can see that mira is alice", () => {
  const bob = device("tomek's laptop");
  const carol = device("dae's tablet");
  expect(view(bob, bob.identity(id("tomek")), id("wren"), 2).linkedTo?.map((n) => n.name)).toEqual(["priya ✿"]);
  expect(view(carol, carol.identity(id("dae")), id("wren"), 2).linkedTo).toEqual([]);
});

test("a post is one op and reaches another member's device live through the relay", async () => {
  const chat = id("groupchat");
  const bob = device("tomek's laptop");
  const posted = await perform(bob, id("tomek"), say(chat, "live?"));
  expect(posted.ok).toBe(true);
  await settleAll();
  const carol = device("dae's tablet");
  const texts = items(carol, carol.identity(id("dae")), chat).map((i) => carol.world.state(i)?.props.text);
  expect(texts).toContain("live?");
});

test("a refused post leaves nothing on the relay and shows nowhere", async () => {
  const bob = device("tomek's laptop");
  const page = id("page");
  expect(await perform(bob, id("tomek"), { do: "fetch", scope: page })).toEqual({ ok: true });
  const out = await perform(bob, id("tomek"), say(page, "guestbook: nice page"));
  expect(out).toEqual({ ok: false, reason: "you can't put things in there" });
  await settleAll();
  const [stray] = [...bob.refusedHere];
  expect(stray).toBeDefined();
  expect(s.relay.world.holds(stray ?? "")).toBe(false);
  expect(items(bob, bob.identity(id("tomek")), page)).not.toContain(stray);
  const dave = device("Gloria's computer");
  expect(dave.world.holds(stray ?? "")).toBe(false);
});

test("the playlist is writable by whoever can write the chat it was put in", async () => {
  const bob = device("tomek's laptop");
  const list = id("playlist");
  expect(await perform(bob, id("tomek"), { do: "fetch", scope: list })).toEqual({ ok: true });
  expect(await perform(bob, id("tomek"), { do: "change", scope: list, prop: "doc", changes: [{ list: "items", push: { title: "b", where: "x" } }] })).toEqual({ ok: true });
});
