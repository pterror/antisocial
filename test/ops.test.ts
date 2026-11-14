import { afterEach, expect, test } from "bun:test";
import { Device } from "../src/device.ts";
import { page } from "../src/views.ts";
import { PROTOCOL } from "../src/protocol.ts";
import { startRelay, type Relay } from "../src/relay.ts";
import { cast, channel, Loader } from "../scripts/load.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function relayWithChannel(n: number, options: Parameters<typeof startRelay>[0] = {}): Promise<{ relay: Relay; chan: string }> {
  const relay = startRelay(options);
  const loader = new Loader();
  await loader.connect(relay.url);
  const chan = channel(loader, cast(loader, 7), n);
  await loader.push();
  loader.close();
  cleanup.push(() => relay.stop());
  return { relay, chan };
}

async function reader(url: string, speaks?: number): Promise<{ device: Device; me: ReturnType<Device["makeBeing"]> }> {
  const device = new Device("reader", speaks);
  await device.connect(url);
  const me = device.makeBeing("reader");
  cleanup.push(() => {
    device.close();
  });
  return { device, me };
}

test("a channel far past one fetch pages back to its first message, newest first, each once", async () => {
  const { relay, chan } = await relayWithChannel(650);
  const { device, me } = await reader(relay.url);
  expect(device.protocol).toBe(PROTOCOL);
  expect(await device.fetch(chan, me)).toBe(true);
  const seen: string[] = [];
  let after: string | undefined;
  for (;;) {
    const p = await page(device, me, chan, after, 50);
    seen.push(...p.ids);
    if (p.next === null) break;
    after = p.next;
  }
  expect(seen.length).toBe(650);
  expect(new Set(seen).size).toBe(650);
  const at = seen.map((id) => device.world.state(id)?.history[0]?.at ?? -1);
  expect(at.every((t, i) => t >= 0 && (i === 0 || t <= (at[i - 1] ?? 0)))).toBe(true);
});

test("a new device and a version 1 relay agree on version 1, and paging stops at what was fetched", async () => {
  const { relay, chan } = await relayWithChannel(300, { protocol: 1 });
  const { device, me } = await reader(relay.url);
  expect(device.protocol).toBe(1);
  expect(await device.fetch(chan, me)).toBe(true);
  const first = await page(device, me, chan, undefined, 150);
  expect(first.ids.length).toBe(150);
  const second = await page(device, me, chan, first.next ?? undefined, 150);
  // The relay sent its newest 200 to the fetch; a version 1 relay has no way to send older ones.
  expect(second.ids.length).toBe(50);
  expect(second.next).toBeNull();
});

test("a version 1 device on a new relay is served as before", async () => {
  const { relay, chan } = await relayWithChannel(120);
  const { device, me } = await reader(relay.url, 1);
  expect(device.protocol).toBe(1);
  expect(await device.fetch(chan, me)).toBe(true);
  expect((await page(device, me, chan, undefined, 200)).ids.length).toBe(120);
});

