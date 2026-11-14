/**
 * Read state, end to end over the relay: what a being hasn't read in a channel and a server, its
 * read position kept as its own private state through the generic actions any program uses, and
 * read back by the same projection.
 */
import { afterEach, expect, test } from "bun:test";
import { make, say } from "../src/inputs.ts";
import { unreads } from "../src/unreads.ts";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let world: Net | null = null;
afterEach(async () => {
  await world?.stop();
  world = null;
});

/** Keeps `place` read to `item` for `p`, as the page does: a `reads` thing of their own, named by their prefs' `reads` setting. */
async function readTo(p: Person, place: string, item: string): Promise<void> {
  const being = p.device.world.state(p.id);
  let prefs = being?.props.prefs;
  if (typeof prefs !== "string") {
    prefs = await ok(p, make("prefs"));
    await ok(p, { do: "set", scope: p.id, prop: "prefs", value: prefs });
  }
  const settings = p.device.world.state(prefs)?.props.settings;
  let reads = typeof settings === "object" && settings !== null && !Array.isArray(settings) ? settings.reads : undefined;
  if (typeof reads !== "string") {
    reads = await ok(p, make("reads"));
    await ok(p, { do: "set", scope: prefs, prop: "settings", value: { reads } });
  }
  const at = p.device.world.state(item)?.history[0]?.at ?? 0;
  await ok(p, { do: "set", scope: reads, prop: place, value: { item, at } });
}

test("unread items and mentions since the read position, which the reader keeps and moves", async () => {
  world = await net("alice", "bob", "carol");
  const { alice, bob, carol } = world.people as Record<"alice" | "bob" | "carol", Person>;
  const server = await ok(alice, make("place.server", { name: "pond", readers: [bob.id], writers: [alice.id, bob.id] }));
  const general = await ok(alice, make("place.channel", { in: server, name: "general", readers: [`read@${server}`], writers: [`write@${server}`] }));
  const quiet = await ok(alice, make("place.channel", { in: server, name: "quiet", readers: [`read@${server}`], writers: [`write@${server}`] }));
  await fetch(bob, server);
  const first = await ok(bob, say(general, "frogs"));
  await ok(bob, say(general, "more frogs"));
  await ok(bob, say(general, "@everyone pond meeting"));
  await Bun.sleep(2);
  const mine = await ok(alice, say(general, "on my way"));
  await world.settle();
  await fetch(alice, server);

  const before = unreads(alice.device, alice.who, [general, quiet, server]);
  expect(before[general]).toMatchObject({ unread: 3, mentions: 1, read: null, places: [] });
  expect(before[general]?.first?.item).toBe(first);
  expect(before[general]?.newest?.item).toBe(mine);
  expect(before[quiet]).toMatchObject({ unread: 0, mentions: 0, first: null });
  expect(before[server]).toMatchObject({ unread: 3, mentions: 1, places: [general] });

  // Reading to the end moves the position; the server has nothing unread left.
  await readTo(alice, general, before[general]?.newest?.item ?? "");
  expect(unreads(alice.device, alice.who, [server])[server]).toMatchObject({ unread: 0, mentions: 0, places: [] });

  await Bun.sleep(2);
  const fourth = await ok(bob, say(general, "where is everyone"));
  await world.settle();
  expect(unreads(alice.device, alice.who, [general])[general]).toMatchObject({ unread: 1, mentions: 0 });
  expect(unreads(alice.device, alice.who, [general])[general]?.first?.item).toBe(fourth);
  // Positions are the reader's own: bob has only what alice wrote unread, and a being that can't read the server is told nothing of it.
  expect(unreads(bob.device, bob.who, [general])[general]?.unread).toBe(1);
  expect(unreads(carol.device, carol.who, [server, general])).toEqual({});
});
