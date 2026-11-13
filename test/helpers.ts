import { expect } from "bun:test";
import { perform, type Action } from "../src/actions.ts";
import type { Identity } from "../src/core.ts";
import { beingOf, Device } from "../src/device.ts";
import { startRelay, type Relay } from "../src/relay.ts";

export interface Person {
  device: Device;
  who: Identity;
  id: string;
}

export interface Net {
  relay: Relay;
  people: Record<string, Person>;
  /** Wait until the relay has taken everything sent and every device has what it forwarded. */
  settle(): Promise<void>;
  stop(): Promise<void>;
}

/** A relay and one device per name, each holding one being, every being known to every device. */
export async function net(...names: string[]): Promise<Net> {
  const relay = startRelay();
  const people: Record<string, Person> = {};
  for (const name of names) {
    const device = new Device(`${name}'s device`);
    await device.connect(relay.url);
    const who = device.makeBeing(name);
    people[name] = { device, who, id: beingOf(who) };
  }
  const all = Object.values(people);
  // Forwards to a device are sent before the answer to any request it makes later, so settling the
  // senders and then everyone means every forward has landed.
  const settle = async () => {
    for (const p of all) await p.device.settle();
    for (const p of all) await p.device.settle();
  };
  await settle();
  for (const p of all) for (const o of all) if (o !== p) expect(await perform(p.device, p.id, { do: "fetch", scope: o.id })).toEqual({ ok: true });
  return {
    relay,
    people,
    settle,
    stop: async () => {
      for (const p of all) p.device.close();
      await relay.stop();
    },
  };
}

/** Perform and expect it to work; returns what it made, if anything. */
export async function ok(p: Person, action: Action): Promise<string> {
  const out = await perform(p.device, p.id, action);
  if (!out.ok) throw new Error(`${action.do} by ${p.device.name} failed: ${out.reason}`);
  await p.device.settle();
  return out.made ?? "";
}

/** Perform and expect the core to refuse it; returns the reason. */
export async function refused(p: Person, action: Action): Promise<string> {
  const out = await perform(p.device, p.id, action);
  if (out.ok) throw new Error(`${action.do} by ${p.device.name} was expected to be refused`);
  return out.reason;
}

export const fetch = (p: Person, scope: string) => ok(p, { do: "fetch", scope });
