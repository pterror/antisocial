/**
 * A relay's data on disk: an append-only log of what it took, replayed into a fresh replica at start.
 *
 *   file:   magic "ANLG" | u32 format version | record*
 *   record: u8 type | u32 length | payload
 *   type 1: framed wire-form ops, as pushed (the core's own form, versioned by the core)
 *   type 2: a blob: u16 hash length | hash (UTF-8) | bytes
 *
 * All integers little-endian. Replaying ops a replica already holds changes nothing, so a record
 * may repeat ops. Records are appended without fsync: a crash can lose the newest records, never
 * reorder or corrupt earlier ones.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { World } from "./core.ts";

const MAGIC = [0x41, 0x4e, 0x4c, 0x47];

/** The log format this code writes. Bump only when an older reader would misread the file. */
export const FORMAT = 1;

/**
 * Upgrades from older formats, by the format they upgrade from; each rewrites the whole file.
 * Empty while only format 1 exists.
 */
const migrations = new Map<number, (bytes: Uint8Array) => Uint8Array>();

export class StoreError extends Error {}

export interface Store {
  path: string;
  appendOps(wire: Uint8Array): void;
  appendBlob(hash: string, bytes: Uint8Array): void;
}

function header(format: number): Uint8Array {
  const out = new Uint8Array(8);
  out.set(MAGIC);
  new DataView(out.buffer).setUint32(4, format, true);
  return out;
}

function record(type: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, type);
  view.setUint32(1, payload.length, true);
  out.set(payload, 5);
  return out;
}

/** The format a log file says it is in. */
export function formatOf(bytes: Uint8Array): number {
  if (bytes.length < 8 || MAGIC.some((b, i) => bytes[i] !== b)) throw new StoreError("not a relay log");
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
}

/**
 * Open the log at `path` (made if missing), replay it into `world`, and return it for appending.
 * A log in an older format is upgraded in place after a copy is kept beside it (`path.v<old>`), so
 * the older version can still be run on that copy. A log in a newer format than this code knows is
 * refused, never read or written.
 */
export function openStore(path: string, world: World): { store: Store; ops: number; blobs: number } {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) writeFileSync(path, header(FORMAT));
  let bytes: Uint8Array = new Uint8Array(readFileSync(path));
  let format = formatOf(bytes);
  if (format > FORMAT) throw new StoreError(`${path} is format ${String(format)}, from a newer version; this one reads up to ${String(FORMAT)}. Run the newer version, or the copy an upgrade kept (${path}.v${String(FORMAT)}).`);
  if (format < FORMAT) {
    copyFileSync(path, `${path}.v${String(format)}`);
    while (format < FORMAT) {
      const up = migrations.get(format);
      if (!up) throw new StoreError(`no upgrade from log format ${String(format)}`);
      bytes = up(bytes);
      format = formatOf(bytes);
    }
    writeFileSync(path, bytes);
  }
  let ops = 0;
  let blobs = 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  while (at + 5 <= bytes.length) {
    const type = view.getUint8(at);
    const length = view.getUint32(at + 1, true);
    if (at + 5 + length > bytes.length) break;
    const payload = bytes.subarray(at + 5, at + 5 + length);
    if (type === 1) ops += world.receiveWire(payload);
    else if (type === 2) {
      const hashLength = new DataView(payload.buffer, payload.byteOffset).getUint16(0, true);
      const hash = new TextDecoder().decode(payload.subarray(2, 2 + hashLength));
      if (world.takeBlob(hash, payload.subarray(2 + hashLength))) blobs++;
    }
    at += 5 + length;
  }
  // A torn last record is cut off, so what's appended next starts on a record boundary.
  if (at < bytes.length) truncateSync(path, at);
  return {
    ops,
    blobs,
    store: {
      path,
      appendOps: (wire) => {
        appendFileSync(path, record(1, wire));
      },
      appendBlob: (hash, data) => {
        const h = new TextEncoder().encode(hash);
        const payload = new Uint8Array(2 + h.length + data.length);
        new DataView(payload.buffer).setUint16(0, h.length, true);
        payload.set(h, 2);
        payload.set(data, 2 + h.length);
        appendFileSync(path, record(2, payload));
      },
    },
  };
}
