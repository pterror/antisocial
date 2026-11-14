/**
 * Writing to disk so that what was acknowledged survives a crash: a file replaced whole, and a
 * journal of records appended with fsync. Every function here returns only once its bytes are
 * durable (POSIX: fsync of the file, and of its directory when a name changed).
 */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, ftruncateSync, writeSync } from "node:fs";
import { dirname } from "node:path";

export class DurableError extends Error {}

export function fsyncDir(dir: string): void {
  const fd = openSync(dir, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Replaces `path` with `bytes`: a reader, or a reopen after a crash, sees the old file or the new one, never part of either. */
export function writeAtomic(path: string, bytes: Uint8Array | string): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeSync(fd, typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  fsyncDir(dirname(path));
}

/**
 *   record: u32 payload length | u32 CRC-32 of the payload | payload     (little-endian)
 *
 * A record is whole or absent after a crash: a torn last record is cut off on open. A record that
 * fails its check with whole records after it is damage, not a torn write, and the journal refuses
 * to open, leaving the file as it was.
 */
export class Journal {
  private failed: string | null = null;
  private end = 0;
  private closed = false;

  private constructor(
    readonly path: string,
    private readonly fd: number,
  ) {}

  /** Opens (making it if missing) and returns what it holds. */
  static open(path: string): { journal: Journal; records: Uint8Array[] } {
    mkdirSync(dirname(path), { recursive: true });
    const fresh = !existsSync(path);
    const bytes = fresh ? new Uint8Array() : new Uint8Array(readFileSync(path));
    const records: Uint8Array[] = [];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = 0;
    while (at + 8 <= bytes.length) {
      const length = view.getUint32(at, true);
      const end = at + 8 + length;
      if (end > bytes.length) break;
      const payload = bytes.subarray(at + 8, end);
      if (Bun.hash.crc32(payload) !== view.getUint32(at + 4, true)) {
        if (end < bytes.length) throw new DurableError(`${path} is damaged at byte ${String(at)}, with records after it; it was left as it is`);
        break;
      }
      records.push(payload);
      at = end;
    }
    const fd = openSync(path, fresh ? "w+" : "r+", 0o600);
    if (at < bytes.length) {
      ftruncateSync(fd, at);
      fsyncSync(fd);
    }
    if (fresh) fsyncDir(dirname(path));
    const journal = new Journal(path, fd);
    journal.end = at;
    return { journal, records };
  }

  /** Appends one record; durable when this returns. After a failed write the journal takes nothing more. */
  append(payload: Uint8Array): void {
    if (this.failed !== null) throw new DurableError(`${this.path} stopped after a failed write: ${this.failed}`);
    const frame = new Uint8Array(8 + payload.length);
    const view = new DataView(frame.buffer);
    view.setUint32(0, payload.length, true);
    view.setUint32(4, Bun.hash.crc32(payload), true);
    frame.set(payload, 8);
    try {
      let written = 0;
      while (written < frame.length) written += writeSync(this.fd, frame, written, frame.length - written, this.end + written);
      fsyncSync(this.fd);
      this.end += frame.length;
    } catch (e) {
      this.failed = e instanceof Error ? e.message : String(e);
      throw new DurableError(`${this.path}: ${this.failed}`);
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    closeSync(this.fd);
  }
}
