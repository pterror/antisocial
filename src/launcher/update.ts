/**
 * Running the current version, and replacing it with a channel's newest: fetch the manifest,
 * check it against every trust root, download this platform's archive, check its hash and size
 * (and roots that sign archives), unpack it beside the current version, stop the node, switch,
 * start the new version and wait for its health check. If it doesn't come up healthy, stop it,
 * switch back, start the previous version again, and say why.
 *
 * Switching back is safe for data because a data format changes over two releases (the first reads
 * it, the second writes it; see src/store.ts), so the version before can always read what the
 * failed one wrote.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodeManifest, platform, type Release } from "./manifest.ts";
import { trustArchive, trustManifest, type Root, type TrustNeeds } from "./trust.ts";
import { command, pointer, prune, switchBack, unpack, use, type Home } from "./versions.ts";

export class UpdateError extends Error {}

export interface LauncherConfig {
  /** The channel's manifest URL (http, https or file). */
  manifest: string;
  roots: Root[];
  /** Arguments to the node's server.js; `{data}` is replaced by the data directory. */
  args: string[];
  /** A URL that answers 2xx once the node serves. */
  health: string;
  /** How long a starting node has to answer its health check, in ms. */
  healthTimeout: number;
}

export interface Running {
  version: string;
  stop(): Promise<void>;
  exited: Promise<number>;
}

export interface UpdateNeeds extends TrustNeeds {
  start: (argv: string[]) => Omit<Running, "version">;
  log: (line: string) => void;
}

export type Outcome = { kind: "current"; version: string | null } | { kind: "updated"; from: string | null; to: string } | { kind: "switched back"; from: string; failed: string; reason: string };

/** Starts the current version and waits for its health check. */
export async function startCurrent(h: Home, c: LauncherConfig, n: UpdateNeeds): Promise<Running> {
  const version = pointer(h, "current");
  if (version === null) throw new UpdateError("no version is installed; run an update first");
  return start(h, c, n, version);
}

async function start(h: Home, c: LauncherConfig, n: UpdateNeeds, version: string): Promise<Running> {
  const child = n.start(command(h, version, c.args.map((a) => a.replaceAll("{data}", h.data))));
  const running = { version, ...child };
  const reason = await healthy(c, running.exited);
  if (reason !== null) {
    await running.stop();
    throw new UpdateError(`${version} didn't come up: ${reason}`);
  }
  return running;
}

/** Null once the health check answers; why not, if the node exits or the time runs out first. */
async function healthy(c: LauncherConfig, exited: Promise<number>): Promise<string | null> {
  const node: { exit: number | null } = { exit: null };
  void exited.then((code) => (node.exit = code));
  const end = Date.now() + c.healthTimeout;
  while (Date.now() < end) {
    if (node.exit !== null) return `it exited (${String(node.exit)})`;
    const ok = await fetch(c.health, { signal: AbortSignal.timeout(1000) }).then(
      (r) => r.ok,
      () => false,
    );
    if (ok) return null;
    await Bun.sleep(100);
  }
  return `no answer from ${c.health} in ${String(c.healthTimeout)} ms`;
}

/** The newest release for this platform, if it's trusted, not current and not the one that failed last. */
export async function check(h: Home, c: LauncherConfig, n: UpdateNeeds): Promise<Release | null> {
  const bytes = await n.fetch(c.manifest);
  if (bytes === null) throw new UpdateError(`no manifest at ${c.manifest}`);
  const path = join(h.root, "manifest.json");
  writeFileSync(path, bytes);
  await trustManifest(c.roots, c.manifest, bytes, path, n);
  const newest = decodeManifest(bytes).versions.find((r) => r.archives[platform()] !== undefined);
  if (newest === undefined) return null;
  if (newest.version === pointer(h, "current") || newest.version === pointer(h, "failed")) return null;
  return newest;
}

export async function install(h: Home, c: LauncherConfig, n: UpdateNeeds, r: Release): Promise<void> {
  const a = r.archives[platform()];
  if (a === undefined) throw new UpdateError(`${r.version} has no archive for ${platform()}`);
  const url = new URL(a.url, c.manifest).href;
  const bytes = await n.fetch(url);
  if (bytes === null) throw new UpdateError(`no archive at ${url}`);
  if (bytes.length !== a.size) throw new UpdateError(`${url} is ${String(bytes.length)} bytes; the manifest says ${String(a.size)}`);
  if (createHash("sha256").update(bytes).digest("hex") !== a.sha256) throw new UpdateError(`${url} doesn't match the manifest's hash`);
  const path = join(h.root, `download-${r.version}.tar.gz`);
  writeFileSync(path, bytes);
  await trustArchive(c.roots, path, n);
  await unpack(h, r.version, path, n.run);
}

/** Replaces `running` (if any) with the channel's newest; returns what runs afterwards and what happened. */
export async function update(h: Home, c: LauncherConfig, n: UpdateNeeds, running: Running | null): Promise<{ running: Running | null; outcome: Outcome }> {
  const r = await check(h, c, n);
  const from = pointer(h, "current");
  if (r === null) return { running, outcome: { kind: "current", version: from } };
  await install(h, c, n, r);
  await running?.stop();
  use(h, r.version);
  try {
    const next = await start(h, c, n, r.version);
    prune(h);
    n.log(`updated ${from ?? "nothing"} → ${r.version}`);
    return { running: next, outcome: { kind: "updated", from, to: r.version } };
  } catch (e) {
    if (!(e instanceof UpdateError) || from === null) throw e;
    const back = switchBack(h);
    n.log(`${r.version} failed (${e.message}); switched back to ${back}`);
    return { running: await start(h, c, n, back), outcome: { kind: "switched back", from: back, failed: r.version, reason: e.message } };
  }
}
