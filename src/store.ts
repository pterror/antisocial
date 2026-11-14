/**
 * A relay's data on disk, in one of these formats:
 *
 *   format 1: one file, an append-only log: magic "ANLG" | u32 format | record*
 *             record: u8 type | u32 length | payload; type 1 framed wire-form ops, type 2 a blob
 *             (u16 hash length | hash (UTF-8) | bytes). Replayed whole into memory at start.
 *   format 2: a directory: `format` (the number, as text), `ops/` (the core's disk store, opened
 *             with `World.openDisk` and versioned by the core), `blobs/<hash>` (each written whole).
 *
 * Formats change over two releases where they can (the first reads and appends to a new format,
 * the release after makes it), so going back one release is safe. An older format is upgraded on
 * open after the original is kept beside it (`<path>.v<format>`). A format this code can't read is
 * refused, untouched.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { World } from "./core.ts";
import { fsyncDir, writeAtomic } from "./durable.ts";

const MAGIC = [0x41, 0x4e, 0x4c, 0x47];

export class StoreError extends Error {}

/** Blobs kept by hash, each durable once `put` returns. */
export interface Blobs {
  get(hash: string): Uint8Array | undefined;
  put(hash: string, bytes: Uint8Array): void;
}

/** A relay's data, opened. */
export interface Data {
  path: string;
  format: number;
  world: World;
  blobs: Blobs;
}

/** How data in one format is opened, and made new. */
export interface Layout {
  open(path: string, name: string): Data;
  make(path: string, name: string): Data;
}

export interface Formats {
  /** Every format this code opens, by number. */
  layouts: ReadonlyMap<number, Layout>;
  /** The format this code makes new data in and upgrades older data to. */
  writes: number;
  /** Upgrades to `writes`, by the format they upgrade from: each reads the kept original and returns the new data at `to`, opened. */
  upgrades: ReadonlyMap<number, (kept: string, to: string, name: string) => Data>;
}

/** The format-1 log's records, for upgrading it. */
export function records(bytes: Uint8Array): { type: number; payload: Uint8Array }[] {
  const out: { type: number; payload: Uint8Array }[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 5 <= bytes.length; ) {
    const length = view.getUint32(at + 1, true);
    if (at + 5 + length > bytes.length) break;
    out.push({ type: view.getUint8(at), payload: bytes.subarray(at + 5, at + 5 + length) });
    at += 5 + length;
  }
  return out;
}

export function format1Header(): Uint8Array {
  const out = new Uint8Array(8);
  out.set(MAGIC);
  new DataView(out.buffer).setUint32(4, 1, true);
  return out;
}

export function diskBlobs(dir: string): Blobs {
  mkdirSync(dir, { recursive: true });
  const file = (hash: string) => {
    if (!/^[A-Za-z0-9_-]+$/.test(hash)) throw new StoreError(`not a blob hash: ${hash}`);
    return join(dir, hash);
  };
  return {
    get: (hash) => {
      const f = file(hash);
      return existsSync(f) ? new Uint8Array(readFileSync(f)) : undefined;
    },
    put: (hash, bytes) => {
      if (!existsSync(file(hash))) writeAtomic(file(hash), bytes);
    },
  };
}

const MARKER = "format";

/** Format 2 at `path`, made if missing; the marker is written last, so a directory without it was never finished. */
export const format2: Layout = {
  open: (path, name) => ({ path, format: 2, world: World.openDisk(name, join(path, "ops")), blobs: diskBlobs(join(path, "blobs")) }),
  make: (path, name) => {
    const data = format2.open(path, name);
    data.world.sync();
    writeAtomic(join(path, MARKER), "2\n");
    return data;
  },
};

/** Format 1's ops and blobs, from the kept log at `kept`, into new format-2 data at `to`. */
function upgrade1to2(kept: string, to: string, name: string): Data {
  const data = format2.open(to, name);
  for (const r of records(new Uint8Array(readFileSync(kept)))) {
    if (r.type === 1) data.world.receiveWire(r.payload);
    else if (r.type === 2) {
      const hashLength = new DataView(r.payload.buffer, r.payload.byteOffset).getUint16(0, true);
      data.blobs.put(new TextDecoder().decode(r.payload.subarray(2, 2 + hashLength)), r.payload.subarray(2 + hashLength));
    }
  }
  data.world.sync();
  const failed = data.world.failure();
  if (failed !== undefined) throw new StoreError(`upgrading ${kept}: ${failed}`);
  writeAtomic(join(to, MARKER), "2\n");
  return data;
}

export const FORMATS: Formats = { layouts: new Map([[2, format2]]), writes: 2, upgrades: new Map([[1, upgrade1to2]]) };

/** The data format this code writes. */
export const FORMAT = FORMATS.writes;
/** The data formats this code opens or upgrades. */
export const READS = [...new Set([...FORMATS.layouts.keys(), ...FORMATS.upgrades.keys()])].sort();

/** The format of the data at `path`: null when there's none, "unfinished" for a directory whose making was interrupted. */
export function formatOf(path: string): number | null | "unfinished" {
  if (!existsSync(path)) return null;
  if (statSync(path).isDirectory()) {
    const marker = join(path, MARKER);
    if (!existsSync(marker)) return readdirSync(path).length === 0 ? null : "unfinished";
    return Number(readFileSync(marker, "utf8").trim());
  }
  const bytes = new Uint8Array(readFileSync(path).subarray(0, 8));
  if (bytes.length < 8 || MAGIC.some((b, i) => bytes[i] !== b)) throw new StoreError(`${path} isn't a relay's data`);
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
}

/**
 * Opens the data at `path`, making it if missing. Older data is upgraded to the format this code
 * writes: the original is first moved to `<path>.v<format>`, where it stays, then the new data is
 * written at `path`. An upgrade interrupted before it finished is started again from the kept copy.
 */
export function openData(path: string, name: string, formats: Formats = FORMATS): Data {
  mkdirSync(dirname(path), { recursive: true });
  const kept = (f: number) => `${path}.v${String(f)}`;
  const layout = (f: number) => formats.layouts.get(f) ?? fail(`no layout for format ${String(f)}`);
  const upgrade = (from: number): Data => {
    const up = formats.upgrades.get(from) ?? fail(`no upgrade from data format ${String(from)}`);
    rmSync(path, { recursive: true, force: true });
    return up(kept(from), path, name);
  };
  const format = formatOf(path);
  if (format === null || format === "unfinished") {
    const interrupted = [...formats.upgrades.keys()].find((f) => existsSync(kept(f)));
    if (interrupted !== undefined) return upgrade(interrupted);
    if (format === "unfinished") rmSync(path, { recursive: true, force: true });
    return layout(formats.writes).make(path, name);
  }
  if (formats.layouts.has(format) && format >= formats.writes) return layout(format).open(path, name);
  if (format > formats.writes) {
    throw new StoreError(`${path} is format ${String(format)}, from a newer version; this one reads ${READS.join(", ")}. Run a newer version, or the copy an upgrade kept (${path}.v<format>).`);
  }
  renameSync(path, kept(format));
  fsyncDir(dirname(path));
  return upgrade(format);
}

function fail(why: string): never {
  throw new StoreError(why);
}
