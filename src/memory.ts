/**
 * Whether a relay has the memory to hold its log. Until the core has an on-disk store
 * (CORE-FINDINGS 4), a relay replays its whole log into memory at start and keeps it there, so a
 * log that doesn't fit is an out-of-memory kill at every start. Refusing to start, with the numbers,
 * is a stopgap until that store lands.
 *
 * Measured on Linux x64 with the native backend (a public channel of chat messages):
 * - the log takes about 570 bytes per op;
 * - replaying it costs about 6.4 KB of RSS per op (60k ops: 381 MB);
 * - a relay that took its ops over the network sits at about 13 KB of RSS per op (SCALE.md:
 *   1.3 GB at 100k, 12.9 GB at 1M), which is the figure used here, since that's what it reaches
 *   once it serves.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { totalmem } from "node:os";

export const BYTES_PER_OP_IN_LOG = 570;
export const MEMORY_PER_OP = 13 * 1024;
/** RSS of a relay with an empty log, rounded up. */
export const MEMORY_BASE = 150 * 1024 * 1024;

export function memoryNeeded(logBytes: number): number {
  return MEMORY_BASE + Math.ceil(logBytes / BYTES_PER_OP_IN_LOG) * MEMORY_PER_OP;
}

/** The memory this process may use, and where that figure comes from. */
export function memoryAvailable(): { bytes: number; from: string } {
  const limits: { bytes: number; from: string }[] = [];
  if (process.platform === "linux") {
    const cgroup = cgroupLimit();
    if (cgroup !== null) limits.push({ bytes: cgroup, from: "the cgroup's memory.max" });
    const avail = /^MemAvailable:\s+(\d+) kB/m.exec(readText("/proc/meminfo") ?? "");
    if (avail?.[1] !== undefined) limits.push({ bytes: Number(avail[1]) * 1024, from: "MemAvailable in /proc/meminfo" });
  }
  if (limits.length === 0) limits.push({ bytes: totalmem(), from: "the machine's total memory" });
  return limits.reduce((a, b) => (b.bytes < a.bytes ? b : a));
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function cgroupLimit(): number | null {
  const line = readText("/proc/self/cgroup")?.split("\n").find((l) => l.startsWith("0::"));
  if (line === undefined) return null;
  const max = readText(`/sys/fs/cgroup${line.slice(3)}/memory.max`)?.trim();
  return max === undefined || max === "max" ? null : Number(max);
}

const mb = (b: number) => `${String(Math.ceil(b / 1024 / 1024))} MB`;

/** Why a relay with the log at `path` shouldn't start with `available` memory, or null if it fits. */
export function refusal(path: string, available: { bytes: number; from: string }): string | null {
  const log = existsSync(path) ? statSync(path).size : 0;
  const need = memoryNeeded(log);
  if (need <= available.bytes) return null;
  return [
    `not starting: the log at ${path} (${mb(log)}, about ${String(Math.ceil(log / BYTES_PER_OP_IN_LOG))} ops) needs about ${mb(need)} of memory`,
    `(${mb(MEMORY_BASE)} plus ${String(MEMORY_PER_OP / 1024)} KB per op), and ${mb(available.bytes)} is available (${available.from}).`,
    "A relay holds its whole log in memory. Give it more memory, or start with --skip-memory-check to try anyway.",
  ].join(" ");
}
