/**
 * A relay's data formats (`src/store.ts`): a format-1 log upgraded to the core's disk store with the
 * original kept, an upgrade interrupted and finished on the next open, and a newer format refused,
 * untouched. Each open of a disk store is its own directory or its own process: the core has no way
 * to close a world, so a directory stays locked until its process ends (CORE-FINDINGS 17).
 */
import { afterEach, expect, test } from "bun:test";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { World } from "../src/core.ts";
import { beingOf } from "../src/device.ts";
import { format1Header, formatOf, openData, StoreError } from "../src/store.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "antisocial-formats-"));
  cleanup.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function record(type: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, type);
  view.setUint32(1, payload.length, true);
  out.set(payload, 5);
  return out;
}

/** A format-1 log as the release before this one wrote it: a being, a chat, a message, and a blob. */
function format1Log(path: string): { being: string; chat: string; hash: string; bytes: Uint8Array } {
  const w = new World("old");
  const who = w.makeBeing(w.newKey(), "old");
  const chat = w.create(who, "place.chat", { props: { name: "c" }, grants: [{ principal: "*", role: "read" }] });
  w.postIn(who, chat, "kept");
  const bytes = new TextEncoder().encode("a blob");
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("base64url");
  writeFileSync(path, format1Header());
  for (const scope of w.heldScopes()) appendFileSync(path, record(1, w.opsOfWire(scope)));
  const h = new TextEncoder().encode(hash);
  const blob = new Uint8Array(2 + h.length + bytes.length);
  new DataView(blob.buffer).setUint16(0, h.length, true);
  blob.set(h, 2);
  blob.set(bytes, 2 + h.length);
  appendFileSync(path, record(2, blob));
  return { being: beingOf(who), chat, hash, bytes };
}

test("a format-1 log is upgraded to format 2 with everything in it, and the log is kept beside it", () => {
  const path = join(tempDir(), "relay.log");
  const old = format1Log(path);
  const data = openData(path, "relay");
  expect(data.format).toBe(2);
  expect(formatOf(path)).toBe(2);
  expect(formatOf(`${path}.v1`)).toBe(1);
  expect(data.world.holds(old.being)).toBe(true);
  expect(data.world.holds(old.chat)).toBe(true);
  expect(data.world.countIn(old.chat)).toBe(1);
  expect(data.blobs.get(old.hash)).toEqual(old.bytes);
});

test("an upgrade interrupted before it finished is done again from the kept log", () => {
  const path = join(tempDir(), "relay.log");
  const old = format1Log(path);
  writeFileSync(`${path}.v1`, readFileSync(path));
  rmSync(path);
  mkdirSync(join(path, "ops"), { recursive: true });
  writeFileSync(join(path, "ops", "half-written"), "x");
  expect(formatOf(path)).toBe("unfinished");
  const data = openData(path, "relay");
  expect(formatOf(path)).toBe(2);
  expect(data.world.countIn(old.chat)).toBe(1);
  expect(existsSync(join(path, "ops", "half-written"))).toBe(false);
});

test("data in a newer format is refused, untouched", () => {
  const path = join(tempDir(), "relay");
  mkdirSync(path);
  writeFileSync(join(path, "format"), "3\n");
  writeFileSync(join(path, "something"), "newer");
  expect(() => openData(path, "relay")).toThrow(StoreError);
  expect(readFileSync(join(path, "something"), "utf8")).toBe("newer");
  expect(formatOf(path)).toBe(3);
});
