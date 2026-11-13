/**
 * Versions side by side under a launcher's home, and which one runs.
 *
 *   <root>/versions/<version>/   one release: its own Bun (`bun`, `bun.exe` on Windows) and the
 *                                release directory (`server.js`, `ui/`, `native/`, `pkg/`)
 *   <root>/current, previous     the version that runs, and the one before it (text, one line)
 *   <root>/failed                the last version that failed its health check; not installed again
 *   <root>/data/                 the node's data; no update touches it
 *
 * Pointers are replaced by renaming a new file over them, so a reader sees the old or the new one,
 * never half of either. A version directory is unpacked beside its final name and renamed into place.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export class VersionsError extends Error {}

export interface Home {
  root: string;
  versions: string;
  data: string;
}

export function home(root: string, data?: string): Home {
  const h = { root, versions: join(root, "versions"), data: data ?? join(root, "data") };
  mkdirSync(h.versions, { recursive: true });
  mkdirSync(h.data, { recursive: true });
  return h;
}

const SAFE = /^[0-9A-Za-z][0-9A-Za-z.+_-]*$/;

function dirOf(h: Home, version: string): string {
  if (!SAFE.test(version)) throw new VersionsError(`${version} isn't a version name`);
  return join(h.versions, version);
}

type Pointer = "current" | "previous" | "failed";

export function pointer(h: Home, name: Pointer): string | null {
  const p = join(h.root, name);
  if (!existsSync(p)) return null;
  const v = readFileSync(p, "utf8").trim();
  return v === "" ? null : v;
}

function setPointer(h: Home, name: Pointer, version: string | null): void {
  const p = join(h.root, name);
  if (version === null) {
    rmSync(p, { force: true });
    return;
  }
  writeFileSync(`${p}.new`, `${version}\n`);
  renameSync(`${p}.new`, p);
}

export function installed(h: Home): string[] {
  return readdirSync(h.versions).filter((d) => SAFE.test(d) && isVersion(join(h.versions, d)));
}

const bunName = process.platform === "win32" ? "bun.exe" : "bun";

function isVersion(dir: string): boolean {
  return existsSync(join(dir, bunName)) && existsSync(join(dir, "server.js"));
}

/** Unpacks a release archive (a gzipped tar of the version directory's contents) as `version`. */
export async function unpack(h: Home, version: string, archive: string, run: (argv: string[]) => Promise<number>): Promise<void> {
  const dir = dirOf(h, version);
  if (isVersion(dir)) return;
  const partial = join(h.versions, `.${version}.partial`);
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  const code = await run(["tar", "-xzf", archive, "-C", partial]);
  if (code !== 0 || !isVersion(partial)) {
    rmSync(partial, { recursive: true, force: true });
    throw new VersionsError(`${archive} didn't unpack into a version (needs ${bunName} and server.js at its top)`);
  }
  rmSync(dir, { recursive: true, force: true });
  renameSync(partial, dir);
}

/** The command that runs `version` with `args`. */
export function command(h: Home, version: string, args: readonly string[]): string[] {
  const dir = dirOf(h, version);
  if (!isVersion(dir)) throw new VersionsError(`${version} isn't installed`);
  return [join(dir, bunName), join(dir, "server.js"), ...args];
}

/** Makes `version` the one that runs, keeping the one that ran as `previous`. */
export function use(h: Home, version: string): void {
  if (!isVersion(dirOf(h, version))) throw new VersionsError(`${version} isn't installed`);
  const was = pointer(h, "current");
  if (was === version) return;
  if (was !== null) setPointer(h, "previous", was);
  setPointer(h, "current", version);
}

/** Goes back to `previous` after `current` failed, remembering the failure. */
export function switchBack(h: Home): string {
  const failed = pointer(h, "current");
  const back = pointer(h, "previous");
  if (back === null) throw new VersionsError("there's no previous version to go back to");
  setPointer(h, "current", back);
  setPointer(h, "previous", null);
  setPointer(h, "failed", failed);
  return back;
}

/** Removes every installed version but `current` and `previous`. */
export function prune(h: Home): void {
  const keep = new Set([pointer(h, "current"), pointer(h, "previous")]);
  for (const v of installed(h)) if (!keep.has(v)) rmSync(dirOf(h, v), { recursive: true, force: true });
}
