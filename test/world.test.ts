import { afterAll, expect, test } from "bun:test";
import { perform } from "../src/actions.ts";
import { view } from "../src/views.ts";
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
const settleAll = () => Promise.all([...s.devices.values()].map((d) => d.settle()));

test("dave, who knows only mira's page, reads the game on it but not the chat it came from", async () => {
  const dave = device("dave's desktop");
  expect(await perform(dave, id("dave"), { do: "fetch", scope: id("noughts (game)") })).toEqual({ ok: true });
  expect(view(dave, id("mira's corner (page)"), 2).contains?.[0]?.kind).toBe("game.tictactoe");
  expect((await perform(dave, id("dave"), { do: "fetch", scope: id("the group (chat)") })).ok).toBe(false);
});

test("a move made on the phone shows up wherever the game is held, and the game's rules refuse a second one", async () => {
  const phone = device("alice's phone");
  const game = id("noughts (game)");
  expect(await perform(phone, id("alice"), { do: "verb", scope: game, verb: "move", args: { cell: 0 } })).toEqual({ ok: true });
  expect(await perform(phone, id("alice"), { do: "verb", scope: game, verb: "move", args: { cell: 1 } })).toEqual({ ok: false, reason: "not your turn" });
  await settleAll();
  await Bun.sleep(50);
  expect(device("bob's laptop").world.state(game)?.props.cells).toBe("o   x    ");
});

test("only bob can see that mira is alice", () => {
  expect(view(device("bob's laptop"), id("mira"), 2).linkedTo?.map((n) => n.name)).toEqual(["alice"]);
  expect(view(device("carol's tablet"), id("mira"), 2).linkedTo).toEqual([]);
});

test("a post reaches another member's device live through the relay", async () => {
  const chat = id("the group (chat)");
  expect((await perform(device("bob's laptop"), id("bob"), { do: "post", into: chat, text: "live?", embed: null })).ok).toBe(true);
  await settleAll();
  await Bun.sleep(50);
  const texts = (view(device("carol's tablet"), chat, 1).contains ?? []).map((t) => t.props?.text);
  expect(texts).toContain("live?");
});

test("the playlist is writable by whoever can write the chat it was put in", async () => {
  const bob = device("bob's laptop");
  const list = id("songs for the drive (list)");
  expect(await perform(bob, id("bob"), { do: "fetch", scope: list })).toEqual({ ok: true });
  expect(await perform(bob, id("bob"), { do: "add", scope: list, prop: "doc", list: "items", value: { title: "b", where: "x" } })).toEqual({ ok: true });
});
