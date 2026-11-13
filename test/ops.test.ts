import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beingOf, Device } from "../src/device.ts";
import { page } from "../src/views.ts";
import { startRelay, type Relay } from "../src/relay.ts";
import { FORMAT, formatOf, StoreError } from "../src/store.ts";
import { cast, channel, Loader } from "../scripts/load.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "antisocial-ops-"));
  cleanup.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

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
  expect(device.protocol).toBe(2);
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

test("a relay with a data file serves what it took after a restart", async () => {
  const data = join(tempDir(), "relay.log");
  const first = await relayWithChannel(80, { data });
  await first.relay.stop();
  const again = startRelay({ data });
  cleanup.push(() => again.stop());
  const { device, me } = await reader(again.url);
  expect(await device.fetch(first.chan, me)).toBe(true);
  expect((await page(device, me, first.chan, undefined, 200)).ids.length).toBe(80);
  // What the reader made after the restart is in the same file.
  await device.settle();
  const restarted = startRelay({ data });
  cleanup.push(() => restarted.stop());
  expect(restarted.world.holds(beingOf(me))).toBe(true);
});

test("a torn last record is cut off and the log stays appendable", async () => {
  const data = join(tempDir(), "relay.log");
  const { relay, chan } = await relayWithChannel(10, { data });
  await relay.stop();
  appendFileSync(data, new Uint8Array([1, 200, 0, 0, 0, 9, 9]));
  const again = startRelay({ data });
  await again.stop();
  expect(readFileSync(data).length).toBeGreaterThan(8);
  const third = startRelay({ data });
  cleanup.push(() => third.stop());
  expect(third.world.holds(chan)).toBe(true);
});

test("a log from a newer format is refused, untouched", () => {
  const data = join(tempDir(), "relay.log");
  const bytes = new Uint8Array([0x41, 0x4e, 0x4c, 0x47, FORMAT + 1, 0, 0, 0]);
  writeFileSync(data, bytes);
  expect(() => startRelay({ data })).toThrow(StoreError);
  expect(formatOf(new Uint8Array(readFileSync(data)))).toBe(FORMAT + 1);
});
