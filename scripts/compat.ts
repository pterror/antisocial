/**
 * Upgrade and downgrade across versions on the wire: this checkout against an older one (OLD, a
 * git ref; default the commit before protocol versions existed), each way round.
 *
 * - an old relay with a new device (a node updated before its relay)
 * - a new relay with an old device (a relay updated before its nodes)
 *
 * The old ref is checked out as a git worktree under WORK (default: a temp dir), with this
 * checkout's node_modules and the core's path, and removed afterwards.
 *
 *   nix develop -c bun run scripts/compat.ts
 */
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { perform } from "../src/actions.ts";
import { beingOf, Device } from "../src/device.ts";
import { say } from "../src/inputs.ts";
import { startRelay } from "../src/relay.ts";
import { page } from "../src/views.ts";

const OLD = process.env.OLD ?? "7cdb52a";
const root = new URL("..", import.meta.url).pathname;
const core = join(root, "../../../exoplace/antisocial/bindings");
const work = mkdtempSync(join(process.env.WORK ?? tmpdir(), "antisocial-compat-"));
const old = join(work, "old");
const failures: string[] = [];
const check = (what: string, ok: boolean) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures.push(what);
};

const git = (...args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", root, ...args], { stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr.toString()}`);
};
git("worktree", "add", "--detach", old, OLD);
try {
  symlinkSync(join(root, "node_modules"), join(old, "node_modules"));
  const tsconfig = (await Bun.file(join(old, "tsconfig.json")).json()) as { compilerOptions: { paths: Record<string, string[]> } };
  tsconfig.compilerOptions.paths["antisocial/*"] = [`${core}/*`];
  writeFileSync(join(old, "tsconfig.json"), JSON.stringify(tsconfig));

  // An old device, run by the old code: makes a being and a public channel with one message, prints both ids.
  writeFileSync(
    join(old, "old-device.ts"),
    `import { Device, beingOf } from "./src/device.ts";
import { perform } from "./src/actions.ts";
import { make, say } from "./src/inputs.ts";
const d = new Device("old device");
await d.connect(process.argv[2]);
const me = beingOf(d.makeBeing("old"));
const chan = await perform(d, me, make("place.chat", { name: "old", readers: ["*"], writers: ["*"] }));
if (!chan.ok || chan.made === undefined) throw new Error("old device couldn't make a channel");
const msg = await perform(d, me, say(chan.made, "from an old device"));
if (!msg.ok) throw new Error("old device couldn't post");
await d.settle();
console.log(JSON.stringify({ chan: chan.made }));
d.close();
process.exit(0);
`,
  );
  writeFileSync(
    join(old, "old-relay.ts"),
    `import { startRelay } from "./src/relay.ts";
const r = startRelay(0);
console.log(r.url);
`,
  );

  // A new relay, an old device.
  {
    const relay = startRelay();
    // Spawned without blocking: the relay answering it runs in this process.
    const run = Bun.spawn(["bun", "run", join(old, "old-device.ts"), relay.url], { cwd: old, stdout: "pipe", stderr: "pipe" });
    const exitCode = await run.exited;
    const out = (await new Response(run.stdout).text()).trim().split("\n").at(-1) ?? "";
    check("an old device connects to a new relay and posts", exitCode === 0 && out.startsWith("{"));
    if (exitCode === 0) {
      const { chan } = JSON.parse(out) as { chan: string };
      const d = new Device("new device");
      await d.connect(relay.url);
      const me = d.makeBeing("new");
      await d.fetch(chan, me);
      const p = await page(d, me, chan, undefined, 50);
      check("a new device reads what the old device posted, through the new relay", p.ids.length === 1);
      d.close();
    } else console.error(await new Response(run.stderr).text());
    await relay.stop();
  }

  // An old relay, a new device.
  {
    const proc = Bun.spawn(["bun", "run", join(old, "old-relay.ts")], { cwd: old, stdout: "pipe", stderr: "inherit" });
    const reader = proc.stdout.getReader();
    const first = await reader.read();
    const url = new TextDecoder().decode(first.value).trim().split("\n")[0] ?? "";
    const a = new Device("new device a");
    await a.connect(url);
    check("a new device falls back to version 1 with an old relay", a.protocol === 1);
    const me = beingOf(a.makeBeing("a"));
    const chan = await perform(a, me, { do: "make", kind: "place.chat", in: null, props: { name: "c" }, relations: [], readers: ["*"], writers: ["*"], admins: [], until: null });
    const posted = chan.ok && chan.made !== undefined ? await perform(a, me, say(chan.made, "through an old relay")) : chan;
    await a.settle();
    const b = new Device("new device b");
    await b.connect(url);
    const them = b.makeBeing("b");
    const made = chan.ok ? chan.made : undefined;
    const ok = made !== undefined && posted.ok && (await b.fetch(made, them)) && (await page(b, them, made, undefined, 50)).ids.length === 1;
    check("two new devices talk through an old relay", ok);
    a.close();
    b.close();
    proc.kill();
    await proc.exited;
  }
} finally {
  git("worktree", "remove", "--force", old);
  rmSync(work, { recursive: true, force: true });
}
if (failures.length > 0) process.exit(1);
