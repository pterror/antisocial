/**
 * A version archive for the launcher: the release directory and a Bun for one platform, as a
 * gzipped tar of the version directory's contents (src/launcher/versions.ts).
 *
 *   bun run scripts/archive.ts RELEASE_DIR BUN_BINARY PLATFORM OUT_DIR
 *
 * PLATFORM is `<os>-<arch>` as Node names them (linux-x64, linux-arm64, darwin-arm64, win32-x64).
 * Prints the archive's path.
 */
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [release, bun, platform, out] = process.argv.slice(2);
if (release === undefined || bun === undefined || platform === undefined || out === undefined) {
  console.error("usage: archive.ts RELEASE_DIR BUN_BINARY PLATFORM OUT_DIR");
  process.exit(2);
}
const version = readFileSync(join(release, "VERSION"), "utf8").trim();
const work = mkdtempSync(join(tmpdir(), "antisocial-archive-"));
try {
  cpSync(release, work, { recursive: true, dereference: true });
  cpSync(bun, join(work, platform.startsWith("win32") ? "bun.exe" : "bun"), { dereference: true });
  // Copies out of the nix store are read-only; a launcher must be able to remove a version it no longer keeps.
  if (Bun.spawnSync(["chmod", "-R", "u+w", work]).exitCode !== 0) throw new Error("chmod failed");
  mkdirSync(out, { recursive: true });
  const archive = join(out, `antisocial-network-${version}-${platform}.tar.gz`);
  const tar = Bun.spawnSync(["tar", "-czf", archive, "-C", work, "."], { stderr: "inherit" });
  if (tar.exitCode !== 0) throw new Error("tar failed");
  console.log(archive);
} finally {
  rmSync(work, { recursive: true, force: true });
}
