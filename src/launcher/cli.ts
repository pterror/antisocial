#!/usr/bin/env bun
/**
 * The launcher: owns the installed versions of a node and keeps it current. Built into one
 * executable per platform (`bun build --compile`); it needs nothing else installed, and each
 * version it installs carries its own Bun.
 *
 *   antisocial-launcher run      start the current version (installing the channel's newest if none),
 *                                then check the channel every `checkEvery` ms and on SIGHUP
 *   antisocial-launcher install  install and switch to the channel's newest without running it
 *   antisocial-launcher check    say whether the channel has a newer trusted version
 *   antisocial-launcher use V    run V from the next start
 *   antisocial-launcher versions what's installed, and which is current, previous and failed
 *
 * Options: --root DIR (also ANTISOCIAL_HOME; default per platform, below). The configuration is
 * `<root>/launcher.json`:
 *
 *   { "manifest": "https://…/stable.json", "roots": [{ "kind": "minisign", "keys": ["RW…"] }],
 *     "args": ["relay", "--port", "8788", "--data", "{data}/relay.log"],
 *     "health": "http://127.0.0.1:8788/healthz", "healthTimeout": 60000, "checkEvery": 86400000 }
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { notifyReady } from "../notify.ts";
import type { Root } from "./trust.ts";
import { check, install, startCurrent, update, UpdateError, type LauncherConfig, type Running, type UpdateNeeds } from "./update.ts";
import { home, installed, pointer, use, type Home } from "./versions.ts";

export interface Config extends LauncherConfig {
  /** How often `run` checks the channel, in ms; null: only on SIGHUP. */
  checkEvery: number | null;
}

export function defaultRoot(): string {
  const env = process.env.ANTISOCIAL_HOME;
  if (env !== undefined && env !== "") return env;
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "antisocial-network");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "antisocial-network");
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "antisocial-network");
}

export class ConfigError extends Error {}

export function readConfig(h: Home): Config {
  const path = join(h.root, "launcher.json");
  if (!existsSync(path)) throw new ConfigError(`no configuration at ${path}`);
  const o = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (typeof o !== "object" || o === null) throw new ConfigError(`${path} isn't an object`);
  const c = o as Record<string, unknown>;
  const strings = (v: unknown, what: string): string[] => {
    if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) throw new ConfigError(`${what} isn't a list of strings`);
    return v;
  };
  if (typeof c.manifest !== "string" || typeof c.health !== "string") throw new ConfigError("manifest and health must be URLs");
  if (!Array.isArray(c.roots)) throw new ConfigError("roots isn't a list");
  const roots = c.roots.map((r: unknown): Root => {
    const x = (typeof r === "object" && r !== null ? r : {}) as Record<string, unknown>;
    if (x.kind === "minisign") return { kind: "minisign", keys: strings(x.keys, "minisign keys") };
    if (x.kind === "sigstore" && typeof x.repo === "string") return { kind: "sigstore", repo: x.repo };
    if (x.kind === "release-identity") return { kind: "release-identity", command: strings(x.command, "release-identity command") };
    throw new ConfigError(`unknown trust root ${JSON.stringify(r)}`);
  });
  const ms = (v: unknown, fallback: number | null): number | null => (v === undefined ? fallback : v === null ? null : typeof v === "number" && v > 0 ? v : fallback);
  return { manifest: c.manifest, roots, args: strings(c.args, "args"), health: c.health, healthTimeout: ms(c.healthTimeout, 60_000) ?? 60_000, checkEvery: ms(c.checkEvery, 86_400_000) };
}

/** What the launcher does in the world: fetching, running commands and nodes, logging. */
export const needs: UpdateNeeds = {
  async fetch(url) {
    const res = await fetch(url).catch(() => null);
    return res?.ok === true ? new Uint8Array(await res.arrayBuffer()) : null;
  },
  async run(argv) {
    const p = Bun.spawn(argv, { stdout: "inherit", stderr: "inherit" });
    return p.exited;
  },
  start(argv) {
    // The node's readiness is the launcher's to report, after its health check.
    const env = { ...process.env };
    delete env.NOTIFY_SOCKET;
    const p = Bun.spawn(argv, { stdout: "inherit", stderr: "inherit", env });
    return {
      exited: p.exited,
      stop: async () => {
        p.kill("SIGTERM");
        const done = await Promise.race([p.exited.then(() => true), Bun.sleep(10_000).then(() => false)]);
        if (!done) p.kill("SIGKILL");
        await p.exited;
      },
    };
  },
  log: (line) => {
    console.log(`launcher: ${line}`);
  },
};

async function run(h: Home, c: Config): Promise<void> {
  const first = pointer(h, "current") === null ? (await update(h, c, needs, null)).running : await startCurrent(h, c, needs);
  if (first === null) throw new UpdateError("the channel offers nothing for this platform");
  const s: { running: Running; busy: boolean } = { running: first, busy: false };
  notifyReady(`running ${first.version}`);
  const checkNow = async () => {
    if (s.busy) return;
    s.busy = true;
    try {
      const out = await update(h, c, needs, s.running);
      if (out.running === null) throw new UpdateError("nothing runs after the update");
      s.running = out.running;
      if (out.outcome.kind !== "current") notifyReady(`running ${s.running.version}`);
    } catch (e) {
      needs.log(`update failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      s.busy = false;
    }
  };
  if (c.checkEvery !== null) setInterval(() => void checkNow(), c.checkEvery);
  process.on("SIGHUP", () => void checkNow());
  const stop = async () => {
    await s.running.stop();
    process.exit(0);
  };
  process.on("SIGTERM", () => void stop());
  process.on("SIGINT", () => void stop());
  // A node that exits by itself ends the launcher, so the service manager restarts both.
  for (;;) {
    const was = s.running;
    const code = await was.exited;
    if (s.running === was && !s.busy) process.exit(code === 0 ? 1 : code);
    await Bun.sleep(100);
  }
}

export async function main(argv: string[]): Promise<void> {
  const { positionals, values } = parseArgs({ args: argv, allowPositionals: true, options: { root: { type: "string" } } });
  const h = home(values.root ?? defaultRoot());
  const [cmd = "run", arg] = positionals;
  switch (cmd) {
    case "run":
      await run(h, readConfig(h));
      return;
    case "install": {
      const c = readConfig(h);
      const r = await check(h, c, needs);
      if (r === null) {
        console.log(`current: ${pointer(h, "current") ?? "none"}`);
        return;
      }
      await install(h, c, needs, r);
      use(h, r.version);
      console.log(`installed ${r.version}`);
      return;
    }
    case "check": {
      const r = await check(h, readConfig(h), needs);
      console.log(r === null ? "no newer trusted version" : `newer: ${r.version}`);
      return;
    }
    case "use":
      if (arg === undefined) throw new ConfigError("use which version?");
      use(h, arg);
      return;
    case "versions":
      console.log(JSON.stringify({ installed: installed(h), current: pointer(h, "current"), previous: pointer(h, "previous"), failed: pointer(h, "failed") }));
      return;
    default:
      console.error(`unknown command ${cmd}; use run, install, check, use or versions`);
      process.exit(2);
  }
}

if (import.meta.main) await main(process.argv.slice(2));
