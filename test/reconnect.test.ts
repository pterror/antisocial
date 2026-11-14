import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { perform } from "../src/actions.ts";
import { beingOf, Device } from "../src/device.ts";
import { LinkError } from "../src/link.ts";
import { say } from "../src/inputs.ts";
import { PROTOCOL } from "../src/protocol.ts";
import { startRelay } from "../src/relay.ts";
import { page } from "../src/views.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

const quick = { min: 20, max: 200 };

function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = s.port;
  void s.stop(true);
  if (port === undefined) throw new Error("no port");
  return port;
}

/** A relay as its own process, as a node runs it, so it can be killed outright. */
async function relayProcess(port: number, data: string): Promise<Bun.Subprocess<"ignore", "pipe", "inherit">> {
  const proc = Bun.spawn(["bun", "run", join(import.meta.dir, "../src/cli.ts"), "relay", "--port", String(port), "--data", data], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const reader = proc.stdout.getReader();
  let out = "";
  while (!out.includes("relay: ws://")) {
    const chunk = await reader.read();
    if (chunk.done) throw new Error(`relay exited before serving: ${out}`);
    out += new TextDecoder().decode(chunk.value);
  }
  reader.releaseLock();
  return proc;
}

/** Polls, since losing and regaining the relay isn't a change to the replica that `onChange` reports. */
async function until(device: Device, done: () => boolean | Promise<boolean>, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`${device.name}: not reached in ${String(ms)} ms`);
    await Bun.sleep(20);
  }
}

test("devices reconnect to a relay that was killed, subscribe again, and send again what it didn't take", async () => {
  const dir = mkdtempSync(join(tmpdir(), "antisocial-reconnect-"));
  cleanup.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const port = freePort();
  const url = `ws://localhost:${String(port)}`;
  const data = join(dir, "relay.log");
  let relay = await relayProcess(port, data);
  cleanup.push(() => {
    relay.kill("SIGKILL");
  });

  const alice = new Device("alice's phone", undefined, quick);
  const bob = new Device("bob's laptop", undefined, quick);
  cleanup.push(() => {
    alice.close();
    bob.close();
  });
  await alice.connect(url);
  await bob.connect(url);
  const a = beingOf(alice.makeBeing("alice"));
  const b = bob.makeBeing("bob");
  const chat = await perform(alice, a, { do: "make", kind: "place.chat", in: null, props: { name: "c" }, relations: [], readers: ["*"], writers: ["*"], admins: [], until: null });
  if (!chat.ok || chat.made === undefined) throw new Error("no chat");
  const chan = chat.made;
  await alice.settle();
  expect(await bob.fetch(chan, b)).toBe(true);

  relay.kill("SIGKILL");
  await relay.exited;
  await until(alice, () => !alice.connected);
  const posted = await perform(alice, a, say(chan, "said while the relay was down"));
  expect(posted.ok).toBe(true);

  relay = await relayProcess(port, data);
  // Read from bob's replica without asking the relay: only a resubscription or catching up brings it.
  const heldByBob = () => bob.world.newestIn(chan, 10).length;
  await until(bob, () => heldByBob() === 1);
  expect(alice.protocol).toBe(PROTOCOL);
  expect(bob.protocol).toBe(PROTOCOL);
  await until(alice, () => alice.connected);
  expect((await perform(alice, a, say(chan, "said after it came back"))).ok).toBe(true);
  await until(bob, () => heldByBob() === 2);
  expect((await page(bob, b, chan, undefined, 10)).ids.length).toBe(2);
}, 30_000);

test("each connection agrees its version again, so a relay that changed version is spoken to as it now is", async () => {
  const port = freePort();
  let relay = startRelay({ port });
  const device = new Device("device", undefined, quick);
  cleanup.push(() => {
    device.close();
  });
  await device.connect(relay.url);
  expect(device.protocol).toBe(PROTOCOL);
  for (const v of [1, 2, PROTOCOL]) {
    await relay.stop();
    relay = startRelay({ port, protocol: v });
    await until(device, async () => device.connected && device.protocol === v && (await device.settle().then(() => true)));
  }
  cleanup.push(() => relay.stop());
});

test("a close on hello that a version 1 relay wouldn't send is a lost connection, not version 1", async () => {
  const server = Bun.serve({
    port: 0,
    fetch: (req, srv) => (srv.upgrade(req) ? undefined : new Response(null, { status: 400 })),
    websocket: {
      message(ws) {
        ws.close(1011, "going away");
      },
    },
  });
  cleanup.push(() => server.stop(true));
  const device = new Device("device", undefined, quick);
  cleanup.push(() => {
    device.close();
  });
  let error: unknown;
  await device.connect(`ws://localhost:${String(server.port)}`).catch((e: unknown) => (error = e));
  expect(error).toBeInstanceOf(LinkError);
  expect(device.connected).toBe(false);
});
