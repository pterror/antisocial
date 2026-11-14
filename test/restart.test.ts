/**
 * What a node keeps across a restart and a crash: the relay's ops and blobs (the core's disk store
 * and `store.ts`), and accounts, sessions, settings, invites and the provider's signing keys
 * (`src/accounts/store.ts`). A relay on disk runs as its own process, as a node runs it, since the
 * core can't close a world and free its directory within one process (CORE-FINDINGS 17).
 */
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { perform } from "../src/actions.ts";
import { hosted } from "../src/accounts/hosted.ts";
import { NodeProvider, ACCESS_MS, ROTATE_MS } from "../src/accounts/provider.ts";
import { openStore } from "../src/accounts/store.ts";
import { beingOf, Device } from "../src/device.ts";
import { say } from "../src/inputs.ts";
import { startRelay } from "../src/relay.ts";
import { page } from "../src/views.ts";
import { Browser, clock, deviceKey, ORIGIN, withDeviceKey } from "./accounts-helpers.ts";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "antisocial-restart-"));
  cleanup.push(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = s.port;
  void s.stop(true);
  if (port === undefined) throw new Error("no port");
  return port;
}

async function relayProcess(port: number, data: string): Promise<Bun.Subprocess<"ignore", "pipe", "inherit">> {
  const proc = Bun.spawn(["bun", "run", join(import.meta.dir, "../src/cli.ts"), "relay", "--port", String(port), "--data", data], { stdin: "ignore", stdout: "pipe", stderr: "inherit" });
  cleanup.push(() => {
    proc.kill("SIGKILL");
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

async function device(name: string, url: string): Promise<Device> {
  const d = new Device(name, undefined, { min: 20, max: 200 });
  await d.connect(url);
  cleanup.push(() => {
    d.close();
  });
  return d;
}

async function publicChat(d: Device, me: string): Promise<string> {
  const made = await perform(d, me, { do: "make", kind: "place.chat", in: null, props: { name: "kept" }, relations: [], readers: ["*"], writers: ["*"], admins: [], until: null });
  if (!made.ok || made.made === undefined) throw new Error("no chat");
  return made.made;
}

async function allItems(d: Device, chat: string): Promise<string[]> {
  const me = d.makeBeing("reader");
  expect(await d.fetch(chat, me)).toBe(true);
  const seen: string[] = [];
  let after: string | undefined;
  for (;;) {
    const p = await page(d, me, chat, after, 100);
    seen.push(...p.ids);
    if (p.next === null) return seen;
    after = p.next;
  }
}

test("a relay on disk keeps its ops and blobs across a restart", async () => {
  const data = join(tempDir(), "relay");
  const port = freePort();
  const url = `ws://localhost:${String(port)}`;
  const first = await relayProcess(port, data);
  const writer = await device("writer", url);
  const who = writer.makeBeing("writer");
  const me = beingOf(who);
  const chat = await publicChat(writer, me);
  for (let i = 0; i < 30; i++) expect((await perform(writer, me, say(chat, `message ${String(i)}`))).ok).toBe(true);
  const picture = new TextEncoder().encode("a picture's bytes");
  writer.attach(who, chat, "picture", picture, "image/png");
  await writer.settle();
  first.kill("SIGTERM");
  await first.exited;

  await relayProcess(port, data);
  const reader = await device("reader", url);
  expect((await allItems(reader, chat)).length).toBe(30);
  const readerWho = [...reader.beings.values()][0];
  if (readerWho === undefined) throw new Error("no reader");
  await reader.fetchBlobs(chat, readerWho);
  const hash = reader.world.state(chat)?.attached[0] ?? "";
  expect(reader.world.serveBlob(hash, chat, reader.world.proveSession(readerWho.key))).toEqual(picture);
}, 30_000);

test("a relay killed with SIGKILL mid-write keeps every op it acknowledged", async () => {
  const data = join(tempDir(), "relay");
  const port = freePort();
  const url = `ws://localhost:${String(port)}`;
  const relay = await relayProcess(port, data);
  const writer = await device("writer", url);
  const me = beingOf(writer.makeBeing("writer"));
  const chat = await publicChat(writer, me);
  await writer.settle();
  const acknowledged: string[] = [];
  const relayState = { killed: false };
  const writing = (async () => {
    for (let i = 0; !relayState.killed; i++) {
      const r = await perform(writer, me, say(chat, `message ${String(i)}`));
      if (!r.ok || r.made === undefined) continue;
      try {
        await writer.settle();
        acknowledged.push(r.made);
      } catch {
        return;
      }
    }
  })();
  while (acknowledged.length < 40) await Bun.sleep(5);
  relay.kill("SIGKILL");
  relayState.killed = true;
  await relay.exited;
  writer.close();
  await writing.catch(() => undefined);

  await relayProcess(port, data);
  const held = new Set(await allItems(await device("reader", url), chat));
  expect(acknowledged.length).toBeGreaterThanOrEqual(40);
  for (const id of acknowledged) expect(held.has(id)).toBe(true);
}, 30_000);

test("accounts, sessions, settings and invites are kept across a restart", async () => {
  const data = tempDir();
  const relay = startRelay();
  cleanup.push(() => relay.stop());
  const c = clock();
  const env = { SIGNUPS: undefined };
  const start = () => hosted({ relay: relay.url, data, origin: ORIGIN, shell: () => new Response("shell"), version: "test", env, now: c.now });

  const first = await start();
  const owner = new Browser(first);
  const setup = new URLSearchParams(new URL((await first.setupLink()) ?? "").hash.slice(1)).get("setup");
  const key = await deviceKey();
  expect((await withDeviceKey(owner, key, { signup: { name: "owner", setup } })).body.ok).toBe(true);
  const me = await owner.me();
  expect((await owner.post("node/change", { change: { set: "invites", value: "owner" } })).body.ok).toBe(true);
  const invite = await owner.post("invite", { as: (me.beings as string[])[0], maxUses: 2 });
  expect(invite.body.ok).toBe(true);
  const recovery = await owner.post("recovery/codes", {});
  expect(recovery.body.ok).toBe(true);
  first.device.close();
  first.close();

  const second = await start();
  cleanup.push(() => {
    second.device.close();
    second.close();
  });
  const again = new Browser(second);
  for (const [k, v] of owner.cookies) again.cookies.set(k, v);
  const after = await again.me();
  expect(after.signedIn).toBe(true);
  expect(after.owner).toBe(true);
  expect(after.beings).toEqual(me.beings);
  expect(await second.setupLink()).toBeNull();
  const settings = (await again.post("node/settings", {})).body.settings as { invites: { value: string } };
  expect(settings.invites.value).toBe("owner");
  const listed = (await again.post("node/invites", {})).body.invites as { key: string }[];
  expect(listed.length).toBe(1);
  const joiner = new Browser(second);
  expect((await withDeviceKey(joiner, await deviceKey(), { signup: { name: "joiner", invite: String(invite.body.token) } })).body.ok).toBe(true);
  // The pepper is kept, so a recovery code made before the restart still signs in.
  const [code] = recovery.body.codes as string[];
  expect((await new Browser(second).post("recovery", { code })).body.ok).toBe(true);
  // The same device key signs in again to the same account.
  const back = new Browser(second);
  expect((await withDeviceKey(back, key)).body.ok).toBe(true);
  expect((await back.me()).beings).toEqual(me.beings);

  const members = (await again.post("node/members", {})).body.members as { id: string; names: string[] }[];
  const joined = members.find((m) => m.names.includes("joiner"))?.id;
  expect((await again.post("node/remove", { account: joined })).body).toMatchObject({ ok: true });
  second.device.close();
  second.close();
  const third = await start();
  cleanup.push(() => {
    third.device.close();
    third.close();
  });
  const removed = new Browser(third);
  for (const [k, v] of joiner.cookies) removed.cookies.set(k, v);
  expect((await removed.me()).signedIn).toBe(false);
}, 30_000);

test("an account store killed with SIGKILL mid-write keeps every write it acknowledged", async () => {
  const dir = tempDir();
  const writer = Bun.spawn(["bun", "run", join(import.meta.dir, "store-writer.ts"), dir], { stdout: "pipe", stderr: "inherit" });
  cleanup.push(() => {
    writer.kill("SIGKILL");
  });
  const acknowledged: string[] = [];
  const reader = writer.stdout.getReader();
  let buffered = "";
  while (acknowledged.length < 200) {
    const chunk = await reader.read();
    if (chunk.done) throw new Error("the writer stopped");
    buffered += new TextDecoder().decode(chunk.value);
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    acknowledged.push(...lines);
  }
  writer.kill("SIGKILL");
  await writer.exited;
  const store = await openStore(dir);
  cleanup.push(() => {
    store.close();
  });
  for (const key of acknowledged) expect(await store.session(key)).not.toBeNull();
}, 30_000);

test("the provider's signing keys are kept, rotated, and published until their tokens expire", async () => {
  const dir = tempDir();
  const c = clock();
  const provider = async () => {
    const store = await openStore(dir, c.now);
    cleanup.push(() => {
      store.close();
    });
    return { store, provider: new NodeProvider({ issuer: ORIGIN, pepper: "p", clients: () => Promise.resolve([]), now: c.now, store }) };
  };
  const a = await provider();
  const kids = (await a.provider.jwks()).keys.map((k) => k.kid);
  expect(kids.length).toBe(2);
  a.store.close();

  const b = await provider();
  expect((await b.provider.jwks()).keys.map((k) => k.kid)).toEqual(kids);
  c.pass(ROTATE_MS);
  const rotated = (await b.provider.jwks()).keys.map((k) => k.kid);
  expect(rotated.slice(0, 2)).toEqual(kids);
  expect(rotated.length).toBe(3);
  const keys = await b.store.signingKeys();
  expect(keys.find((k) => k.kid === kids[0])?.retired).toBe(c.now());
  c.pass(ACCESS_MS);
  const later = (await b.provider.jwks()).keys.map((k) => k.kid);
  expect(later).not.toContain(kids[0]);
  expect(later).toContain(kids[1]);
});
