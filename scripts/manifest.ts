/**
 * A channel's manifest (src/launcher/manifest.ts) from version archives, with this release first.
 * Older releases are carried over from the channel's current manifest when one is given.
 *
 *   bun run scripts/manifest.ts CHANNEL BASE_URL [PREVIOUS_MANIFEST] -- ARCHIVE...
 *
 * BASE_URL is where the archives will be served from. Prints the manifest; sign it separately
 * (`minisign -S -m`), and attest it in CI.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { decodeManifest, type Archive, type Release } from "../src/launcher/manifest.ts";
import { PROTOCOL } from "../src/protocol.ts";
import { FORMAT, READS } from "../src/store.ts";
import pkg from "../package.json" with { type: "json" };

const args = process.argv.slice(2);
const split = args.indexOf("--");
const [channel, base, previous] = split < 0 ? args : args.slice(0, split);
const archives = split < 0 ? [] : args.slice(split + 1);
if (channel === undefined || base === undefined || archives.length === 0) {
  console.error("usage: manifest.ts CHANNEL BASE_URL [PREVIOUS_MANIFEST] -- ARCHIVE...");
  process.exit(2);
}
const byPlatform: Record<string, Archive> = {};
for (const path of archives) {
  const m = new RegExp(`^antisocial-network-${pkg.version.replaceAll(".", "\\.")}-(.+)\\.tar\\.gz$`).exec(basename(path));
  if (m?.[1] === undefined) throw new Error(`${path} isn't an archive of ${pkg.version}`);
  const bytes = readFileSync(path);
  byPlatform[m[1]] = { url: new URL(basename(path), base.endsWith("/") ? base : `${base}/`).href, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
}
const release: Release = { version: pkg.version, protocol: { speaks: PROTOCOL, oldest: 1 }, data: { reads: READS, writes: FORMAT }, archives: byPlatform };
const older = previous === undefined ? [] : decodeManifest(readFileSync(previous)).versions.filter((r) => r.version !== pkg.version);
console.log(JSON.stringify({ channel, versions: [release, ...older] }, null, 2));
