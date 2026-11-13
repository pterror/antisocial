/**
 * A data format change over two releases, rolled back one release. Format 2 here exists only in
 * this test (format 1's records with a CRC-32 of each payload): release A reads it and appends to
 * it but still makes format 1; release B upgrades to it. Going back from B to A keeps everything.
 */
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { perform } from "../src/actions.ts";
import { beingOf, Device } from "../src/device.ts";
import { say } from "../src/inputs.ts";
import { memoryNeeded, refusal } from "../src/memory.ts";
import { startRelay } from "../src/relay.ts";
import { format1, formatOf, header, records, StoreError, type Codec, type Formats } from "../src/store.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "antisocial-formats-"));
  cleanup.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

const format2: Codec = {
  read(bytes, at) {
    const r = format1.read(bytes, at);
    if (r === null || r.next + 4 > bytes.length) return null;
    const crc = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(r.next, true);
    return crc === Bun.hash.crc32(r.payload) ? { ...r, next: r.next + 4 } : null;
  },
  record(type, payload) {
    const r = format1.record(type, payload);
    const out = new Uint8Array(r.length + 4);
    out.set(r);
    new DataView(out.buffer).setUint32(r.length, Bun.hash.crc32(payload), true);
    return out;
  },
};

const upgrade1to2 = (bytes: Uint8Array): Uint8Array => {
  const parts = [header(2), ...records(bytes, format1).map((r) => format2.record(r.type, r.payload))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const beforeA: Formats = { codecs: new Map([[1, format1]]), writes: 1, upgrades: new Map() };
const releaseA: Formats = { codecs: new Map([[1, format1], [2, format2]]), writes: 1, upgrades: new Map() };
const releaseB: Formats = { codecs: new Map([[1, format1], [2, format2]]), writes: 2, upgrades: new Map([[1, upgrade1to2]]) };

/** Runs a relay of `release` on `data`, posts `n` messages into a public chat (made if `chat` is null), and stops it. */
async function session(release: Formats, data: string, chat: string | null, n: number): Promise<{ chat: string; held: number }> {
  const relay = startRelay({ data, formats: release });
  const device = new Device("writer");
  await device.connect(relay.url);
  const who = device.makeBeing("writer");
  const me = beingOf(who);
  let c = chat;
  if (c === null) {
    const made = await perform(device, me, { do: "make", kind: "place.chat", in: null, props: { name: "c" }, relations: [], readers: ["*"], writers: ["*"], admins: [], until: null });
    if (!made.ok || made.made === undefined) throw new Error("no chat");
    c = made.made;
  } else {
    expect(await device.fetch(c, who)).toBe(true);
  }
  for (let i = 0; i < n; i++) expect((await perform(device, me, say(c, `message ${String(i)}`))).ok).toBe(true);
  await device.settle();
  const held = relay.world.newestIn(c, 1000).length;
  device.close();
  await relay.stop();
  return { chat: c, held };
}

test("a format change rolled back one release keeps everything, and the release before that refuses it", async () => {
  const data = join(tempDir(), "relay.log");
  const { chat } = await session(releaseA, data, null, 5);
  expect(formatOf(new Uint8Array(readFileSync(data)))).toBe(1);

  expect((await session(releaseB, data, chat, 5)).held).toBe(10);
  expect(formatOf(new Uint8Array(readFileSync(data)))).toBe(2);
  expect(formatOf(new Uint8Array(readFileSync(`${data}.v1`)))).toBe(1);

  // Back to A: it reads what B wrote, and appends in B's format rather than going back to 1.
  expect((await session(releaseA, data, chat, 5)).held).toBe(15);
  expect(formatOf(new Uint8Array(readFileSync(data)))).toBe(2);

  expect((await session(releaseB, data, chat, 0)).held).toBe(15);
  expect(() => startRelay({ data, formats: beforeA })).toThrow(StoreError);
}, 30_000);

test("a relay refuses to start when its log won't fit in memory, and says why", async () => {
  const data = join(tempDir(), "relay.log");
  writeFileSync(data, header(1));
  // A sparse file: the check reads only the log's size.
  truncateSync(data, 2 ** 40);
  expect(refusal(data, { bytes: 2 ** 30, from: "a test" })).toContain("needs about");
  expect(refusal(data, { bytes: memoryNeeded(2 ** 40), from: "a test" })).toBeNull();

  const proc = Bun.spawn(["bun", "run", join(import.meta.dir, "../src/cli.ts"), "relay", "--port", "0", "--data", data], { stdout: "pipe", stderr: "pipe" });
  expect(await proc.exited).toBe(78);
  expect(await new Response(proc.stderr).text()).toMatch(/not starting: .* needs about .* of memory/);
});
