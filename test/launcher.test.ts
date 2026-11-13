/**
 * The launcher's whole cycle against a manifest served from local files: a first install, an
 * update, an update whose version fails its health check and is switched back from, and manifests
 * or archives that no trust root accepts. Signed with a minisign key made for the test.
 *
 * The versions are stand-ins (a few lines of server.js that answer the health check, or exit),
 * since what's tested is the launcher, not the node; each one's `bun` links to the Bun running
 * the test rather than carrying a copy.
 */
import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { needs, type Config } from "../src/launcher/cli.ts";
import { platform } from "../src/launcher/manifest.ts";
import { TrustError } from "../src/launcher/trust.ts";
import { check, update, UpdateError, type Running } from "../src/launcher/update.ts";
import { home, pointer } from "../src/launcher/versions.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

const quiet = { ...needs, log: () => undefined };

/** What `p` was rejected with, or null if it resolved. */
const failure = (p: Promise<unknown>): Promise<unknown> => p.then(() => null, (e: unknown) => e);

function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = s.port;
  void s.stop(true);
  if (port === undefined) throw new Error("no port");
  return port;
}

const GOOD = (v: string) => `
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
Bun.serve({ port, fetch: (r) => new URL(r.url).pathname === "/version" ? Response.json({ version: ${JSON.stringify(v)} }) : new Response("ok") });
process.on("SIGTERM", () => process.exit(0));
`;
const BAD = `process.exit(3);`;

function setUp() {
  const dir = mkdtempSync(join(tmpdir(), "antisocial-launcher-"));
  cleanup.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const site = join(dir, "site");
  mkdirSync(join(site, "archives"), { recursive: true });
  const keys = join(dir, "keys");
  mkdirSync(keys);
  const gen = Bun.spawnSync(["minisign", "-G", "-W", "-p", join(keys, "test.pub"), "-s", join(keys, "test.key")]);
  if (gen.exitCode !== 0) throw new Error(`minisign -G failed: ${gen.stderr.toString()}`);
  const publicKey = readFileSync(join(keys, "test.pub"), "utf8").split("\n")[1] ?? "";

  const server = Bun.serve({ port: 0, fetch: (r) => {
    const file = Bun.file(join(site, new URL(r.url).pathname));
    return file.size > 0 ? new Response(file) : new Response(null, { status: 404 });
  } });
  cleanup.push(() => server.stop(true));
  const base = `http://localhost:${String(server.port)}`;

  const releases: { version: string; sha256: string; size: number }[] = [];
  const pack = (version: string, serverJs: string) => {
    const src = join(dir, "src", version);
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "server.js"), serverJs);
    symlinkSync(process.execPath, join(src, "bun"));
    const archive = join(site, "archives", `${version}.tar.gz`);
    const tar = Bun.spawnSync(["tar", "-czf", archive, "-C", src, "."]);
    if (tar.exitCode !== 0) throw new Error("tar failed");
    const bytes = readFileSync(archive);
    releases.unshift({ version, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length });
  };
  const publish = (key = join(keys, "test.key")) => {
    const manifest = {
      channel: "test",
      versions: releases.map((r) => ({ version: r.version, protocol: { speaks: 2, oldest: 1 }, data: { reads: [1], writes: 1 }, archives: { [platform()]: { url: `archives/${r.version}.tar.gz`, sha256: r.sha256, size: r.size } } })),
    };
    writeFileSync(join(site, "stable.json"), JSON.stringify(manifest));
    const sign = Bun.spawnSync(["minisign", "-S", "-s", key, "-m", join(site, "stable.json"), "-t", "test release"]);
    if (sign.exitCode !== 0) throw new Error(`minisign -S failed: ${sign.stderr.toString()}`);
  };

  const port = freePort();
  const h = home(join(dir, "home"));
  const config: Config = {
    manifest: `${base}/stable.json`,
    roots: [{ kind: "minisign", keys: [publicKey] }],
    args: ["serve", "--port", String(port), "--data", "{data}"],
    health: `http://127.0.0.1:${String(port)}/healthz`,
    healthTimeout: 5000,
    checkEvery: null,
  };
  const versionServed = async () => ((await (await fetch(`http://127.0.0.1:${String(port)}/version`)).json()) as { version: string }).version;
  return { dir, site, keys, h, config, pack, publish, versionServed };
}

test("installs, updates, and switches back from a version that fails its health check", async () => {
  const s = setUp();
  let running: Running | null = null;
  cleanup.push(async () => {
    await running?.stop();
  });

  s.pack("1.0.0", GOOD("1.0.0"));
  s.publish();
  let out = await update(s.h, s.config, quiet, running);
  running = out.running;
  expect(out.outcome).toEqual({ kind: "updated", from: null, to: "1.0.0" });
  expect(await s.versionServed()).toBe("1.0.0");

  s.pack("1.1.0", GOOD("1.1.0"));
  s.publish();
  out = await update(s.h, s.config, quiet, running);
  running = out.running;
  expect(out.outcome).toEqual({ kind: "updated", from: "1.0.0", to: "1.1.0" });
  expect(await s.versionServed()).toBe("1.1.0");
  expect(pointer(s.h, "previous")).toBe("1.0.0");

  s.pack("1.2.0", BAD);
  s.publish();
  out = await update(s.h, s.config, quiet, running);
  running = out.running;
  expect(out.outcome.kind).toBe("switched back");
  expect(running?.version).toBe("1.1.0");
  expect(await s.versionServed()).toBe("1.1.0");
  expect(pointer(s.h, "current")).toBe("1.1.0");
  expect(pointer(s.h, "failed")).toBe("1.2.0");
  // The failed version isn't offered again; a newer one would be.
  expect(await check(s.h, s.config, quiet)).toBeNull();
}, 30_000);

test("refuses a manifest no trust root accepts, and an archive that isn't the one the manifest names", async () => {
  const s = setUp();
  s.pack("1.0.0", GOOD("1.0.0"));
  s.publish();

  expect(await failure(check(s.h, { ...s.config, roots: [] }, quiet))).toBeInstanceOf(TrustError);

  const other = join(s.keys, "other");
  Bun.spawnSync(["minisign", "-G", "-W", "-p", `${other}.pub`, "-s", `${other}.key`]);
  s.publish(`${other}.key`);
  expect(String(await failure(check(s.h, s.config, quiet)))).toMatch(/isn't trusted/);

  s.publish();
  writeFileSync(join(s.site, "stable.json"), readFileSync(join(s.site, "stable.json"), "utf8").replace("1.0.0", "1.0.1"));
  expect(String(await failure(check(s.h, s.config, quiet)))).toMatch(/doesn't match/);

  s.publish();
  writeFileSync(join(s.site, "archives", "1.0.0.tar.gz"), "not the archive");
  expect(await failure(update(s.h, s.config, quiet, null))).toBeInstanceOf(UpdateError);
  expect(pointer(s.h, "current")).toBeNull();
});

test("every configured root must accept: a release-identity hook that refuses stops the update", async () => {
  const s = setUp();
  s.pack("1.0.0", GOOD("1.0.0"));
  s.publish();
  expect((await check(s.h, { ...s.config, roots: [...s.config.roots, { kind: "release-identity", command: ["true"] }] }, quiet))?.version).toBe("1.0.0");
  expect(await failure(check(s.h, { ...s.config, roots: [...s.config.roots, { kind: "release-identity", command: ["false"] }] }, quiet))).toBeInstanceOf(TrustError);
});
