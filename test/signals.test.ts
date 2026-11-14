/**
 * Signals over the relay: a typing signal made on one device reaches a reader of the chat on
 * another, and never a device whose being can't read it, neither forwarded nor asked for. A relay
 * older than version 3 can't carry them, and nothing breaks.
 */
import { afterEach, expect, test } from "bun:test";
import { make } from "../src/inputs.ts";
import { Device, beingOf } from "../src/device.ts";
import { startRelay } from "../src/relay.ts";
import { fetch, net, ok, type Net } from "./helpers.ts";

let world: Net | null = null;
afterEach(async () => {
  await world?.stop();
  world = null;
});

async function until(done: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`not reached in ${String(ms)} ms`);
    await Bun.sleep(10);
  }
}

test("a typing signal reaches the chat's reader on another device and not someone who can't read the chat", async () => {
  world = await net("alice", "bob", "carol");
  const { alice, bob, carol } = world.people as Record<"alice" | "bob" | "carol", NonNullable<Net["people"][string]>>;
  const chat = await ok(alice, make("place.chat", { readers: [bob.id], writers: [alice.id, bob.id] }));
  await fetch(bob, chat);
  expect(await carol.device.fetch(chat, carol.who)).toBe(false);
  await world.settle();

  const heard: string[] = [];
  bob.device.onSignal((scope) => heard.push(scope));
  const carolHeard: string[] = [];
  carol.device.onSignal((scope) => carolHeard.push(scope));
  alice.device.signal(alice.who, chat, { typing: true });
  await until(() => heard.includes(chat));

  const got = await bob.device.signals(chat, bob.who);
  expect(got.map((s) => [s.as, s.payload])).toEqual([[alice.id, { typing: true }]]);
  await world.settle();
  expect(carolHeard).toEqual([]);
  // Asking the relay outright is refused too, and what the device holds isn't shown to a being that can't read it.
  expect(await carol.device.signals(chat, carol.who)).toEqual([]);
  expect(carol.device.world.liveSignals(chat)).toEqual([]);
  // The signal never became history.
  expect(bob.device.world.state(chat)?.history.length).toBe(alice.device.world.state(chat)?.history.length);

  // A reader taken out of the chat stops hearing it, though their subscription is still there.
  await ok(alice, { do: "revoke", scope: chat, principal: bob.id, role: "read", deny: false });
  await world.settle();
  heard.length = 0;
  alice.device.signal(alice.who, chat, { typing: false });
  await world.settle();
  expect(heard).toEqual([]);
});

test("a reader who subscribes after a signal was made gets it by asking the relay", async () => {
  world = await net("alice", "bob");
  const { alice, bob } = world.people as Record<"alice" | "bob", NonNullable<Net["people"][string]>>;
  alice.device.signal(alice.who, alice.id, { presence: "dnd" });
  await world.settle();
  const got = await bob.device.signals(alice.id, bob.who);
  expect(got.map((s) => [s.as, s.payload])).toEqual([[alice.id, { presence: "dnd" }]]);
});

test("a device on a version 2 relay keeps its signals to itself and goes on working", async () => {
  const relay = startRelay({ protocol: 2 });
  const a = new Device("a");
  const b = new Device("b");
  try {
    await a.connect(relay.url);
    await b.connect(relay.url);
    expect(a.protocol).toBe(2);
    const alice = a.makeBeing("alice");
    const bob = b.makeBeing("bob");
    await a.settle();
    await b.fetch(beingOf(alice), bob);
    a.signal(alice, beingOf(alice), { presence: "online" });
    await a.settle();
    expect(await b.signals(beingOf(alice), bob)).toEqual([]);
    expect((await a.signals(beingOf(alice), alice)).length).toBe(1);
  } finally {
    a.close();
    b.close();
    await relay.stop();
  }
});
