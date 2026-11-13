/**
 * A relay's data on disk: an append-only log of what it took, replayed into a fresh replica at start.
 *
 *   file:   magic "ANLG" | u32 format version | record*
 *   format 1 record: u8 type | u32 length | payload
 *   type 1: framed wire-form ops, as pushed (the core's own form, versioned by the core)
 *   type 2: a blob: u16 hash length | hash (UTF-8) | bytes
 *
 * All integers little-endian. Replaying ops a replica already holds changes nothing, so a record
 * may repeat ops. Records are appended without fsync: a crash can lose the newest records, never
 * reorder or corrupt earlier ones.
 *
 * Formats change over two releases, so going back one release is always safe: the first release
 * reads (and appends to) a log in the new format but never makes one; the release after it
 * upgrades older logs to the new format on open. A log in a format this code can't read is refused,
 * untouched.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { World } from "./core.ts";

const MAGIC = [0x41, 0x4e, 0x4c, 0x47];

/** How one format lays out records. */
export interface Codec {
  /** The record at `at`: its type, payload and where the next starts; null if it's torn (runs past the end or fails its own check). */
  read(bytes: Uint8Array, at: number): { type: number; payload: Uint8Array; next: number } | null;
  record(type: number, payload: Uint8Array): Uint8Array;
}

export const format1: Codec = {
  read(bytes, at) {
    if (at + 5 > bytes.length) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const length = view.getUint32(at + 1, true);
    if (at + 5 + length > bytes.length) return null;
    return { type: view.getUint8(at), payload: bytes.subarray(at + 5, at + 5 + length), next: at + 5 + length };
  },
  record(type, payload) {
    const out = new Uint8Array(5 + payload.length);
    const view = new DataView(out.buffer);
    view.setUint8(0, type);
    view.setUint32(1, payload.length, true);
    out.set(payload, 5);
    return out;
  },
};

export interface Formats {
  /** Every format this code reads and appends to, by number. */
  codecs: ReadonlyMap<number, Codec>;
  /** The format this code makes new logs in and upgrades older ones to. */
  writes: number;
  /** Upgrades, by the format they upgrade from; each rewrites the whole file into the next format. */
  upgrades: ReadonlyMap<number, (bytes: Uint8Array) => Uint8Array>;
}

export const FORMATS: Formats = { codecs: new Map([[1, format1]]), writes: 1, upgrades: new Map() };

/** The log format this code writes. */
export const FORMAT = FORMATS.writes;
/** The log formats this code reads. */
export const READS = [...FORMATS.codecs.keys()];

export class StoreError extends Error {}

export interface Store {
  path: string;
  appendOps(wire: Uint8Array): void;
  appendBlob(hash: string, bytes: Uint8Array): void;
}

export function header(format: number): Uint8Array {
  const out = new Uint8Array(8);
  out.set(MAGIC);
  new DataView(out.buffer).setUint32(4, format, true);
  return out;
}

/** The format a log file says it is in. */
export function formatOf(bytes: Uint8Array): number {
  if (bytes.length < 8 || MAGIC.some((b, i) => bytes[i] !== b)) throw new StoreError("not a relay log");
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
}

/**
 * Open the log at `path` (made if missing), replay it into `world`, and return it for appending.
 * A log in a format older than `writes` is upgraded in place after a copy is kept beside it
 * (`path.v<old>`). A log in a newer format this code reads is read and appended to in its own
 * format. Any other format is refused.
 */
export function openStore(path: string, world: World, formats: Formats = FORMATS): { store: Store; ops: number; blobs: number } {
  mkdirSync(dirname(path), { recursive: true });
  if (!existsSync(path)) writeFileSync(path, header(formats.writes));
  let bytes: Uint8Array = new Uint8Array(readFileSync(path));
  let format = formatOf(bytes);
  if (!formats.codecs.has(format) && format > formats.writes) {
    throw new StoreError(`${path} is format ${String(format)}, from a newer version; this one reads ${[...formats.codecs.keys()].join(", ")}. Run a newer version, or the copy an upgrade kept (${path}.v<format>).`);
  }
  if (format < formats.writes) {
    copyFileSync(path, `${path}.v${String(format)}`);
    while (format < formats.writes) {
      const up = formats.upgrades.get(format);
      if (!up) throw new StoreError(`no upgrade from log format ${String(format)}`);
      bytes = up(bytes);
      format = formatOf(bytes);
    }
    writeFileSync(path, bytes);
  }
  const codec = formats.codecs.get(format);
  if (!codec) throw new StoreError(`log format ${String(format)} can't be read by this version`);
  let ops = 0;
  let blobs = 0;
  let at = 8;
  for (let r = codec.read(bytes, at); r !== null; r = codec.read(bytes, at)) {
    if (r.type === 1) ops += world.receiveWire(r.payload);
    else if (r.type === 2) {
      const hashLength = new DataView(r.payload.buffer, r.payload.byteOffset).getUint16(0, true);
      const hash = new TextDecoder().decode(r.payload.subarray(2, 2 + hashLength));
      if (world.takeBlob(hash, r.payload.subarray(2 + hashLength))) blobs++;
    }
    at = r.next;
  }
  // A torn last record is cut off, so what's appended next starts on a record boundary.
  if (at < bytes.length) truncateSync(path, at);
  return {
    ops,
    blobs,
    store: {
      path,
      appendOps: (wire) => {
        appendFileSync(path, codec.record(1, wire));
      },
      appendBlob: (hash, data) => {
        const h = new TextEncoder().encode(hash);
        const payload = new Uint8Array(2 + h.length + data.length);
        new DataView(payload.buffer).setUint16(0, h.length, true);
        payload.set(h, 2);
        payload.set(data, 2 + h.length);
        appendFileSync(path, codec.record(2, payload));
      },
    },
  };
}

/** Every record of a log in `codec`'s layout, for upgrades between formats. */
export function records(bytes: Uint8Array, codec: Codec): { type: number; payload: Uint8Array }[] {
  const out: { type: number; payload: Uint8Array }[] = [];
  for (let r = codec.read(bytes, 8); r !== null; r = codec.read(bytes, r.next)) out.push({ type: r.type, payload: r.payload });
  return out;
}
