/** Magic links, sent over SMTP to mailpit (from the flake's dev shell) on free local ports, and read back through its API. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import type { Subprocess } from "bun";
import { LINK_MS } from "../src/accounts/magic.ts";
import { Browser, deviceKey, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";

let mailpit: Subprocess | null = null;
let smtp = "";
let web = "";

function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port ?? 0;
  void s.stop(true);
  return p;
}

beforeAll(async () => {
  const sp = freePort();
  const wp = freePort();
  smtp = `127.0.0.1:${String(sp)}`;
  web = `http://127.0.0.1:${String(wp)}`;
  mailpit = Bun.spawn(["mailpit", "--smtp", smtp, "--listen", `127.0.0.1:${String(wp)}`, "--database", ""], { stdout: "ignore", stderr: "ignore" });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${web}/api/v1/messages`)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(100);
  }
  throw new Error("mailpit didn't start");
});

afterAll(async () => {
  mailpit?.kill();
  await mailpit?.exited;
});

beforeEach(async () => {
  await fetch(`${web}/api/v1/messages`, { method: "DELETE" });
});

interface Listed {
  messages: { ID: string; To: { Address: string }[] }[];
}

async function inbox(address: string): Promise<string[]> {
  const list = (await (await fetch(`${web}/api/v1/messages`)).json()) as Listed;
  const mine = list.messages.filter((m) => m.To.some((t) => t.Address === address));
  return Promise.all(mine.map(async (m) => ((await (await fetch(`${web}/api/v1/message/${m.ID}`)).json()) as { Text: string }).Text));
}

async function linkFor(address: string): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const texts = await inbox(address);
    if (texts.length > 0) {
      const token = /\/account\/magic#([\w-]+)/.exec(texts[0] ?? "")?.[1];
      if (token === undefined) throw new Error("no link in the mail");
      return token;
    }
    await Bun.sleep(50);
  }
  throw new Error(`no mail for ${address}`);
}

let n: TestNode;
beforeEach(async () => {
  n = await testNode({ SMTP: smtp });
});
afterEach(async () => {
  await n.stop();
});

test("a magic link signs up, then signs in, and works once", async () => {
  const b = new Browser(n.node);
  expect((await b.post("magic/request", { address: "Tomek@Example.test " })).body.ok).toBe(true);
  const token = await linkFor("tomek@example.test");
  const landing = await b.request(`/account/magic`);
  expect(await landing.text()).toBe("<p>the shell</p>");
  expect((await b.post("magic/use", { token })).body).toEqual({ ok: false, reason: "not recognised" });
  // The refused use spent it: the person asks again and gives a name this time.
  await fetch(`${web}/api/v1/messages`, { method: "DELETE" });
  await b.post("magic/request", { address: "tomek@example.test" });
  const up = await b.post("magic/use", { token: await linkFor("tomek@example.test"), signup: { name: "tomek" } });
  expect(up.body.ok).toBe(true);
  expect((await b.me()).methods).toEqual([expect.objectContaining({ kind: "email", address: "tomek@example.test" })]);
});

test("a magic link is refused when replayed, expired, or tampered with", async () => {
  const b = new Browser(n.node);
  await b.post("magic/request", { address: "dae@example.test" });
  const token = await linkFor("dae@example.test");
  expect((await b.post("magic/use", { token, signup: { name: "dae" } })).body.ok).toBe(true);
  expect((await new Browser(n.node).post("magic/use", { token })).body.ok).toBe(false);

  await fetch(`${web}/api/v1/messages`, { method: "DELETE" });
  await b.post("magic/request", { address: "dae@example.test" });
  const late = await linkFor("dae@example.test");
  n.clock.pass(LINK_MS);
  expect((await new Browser(n.node).post("magic/use", { token: late })).body.ok).toBe(false);

  await fetch(`${web}/api/v1/messages`, { method: "DELETE" });
  n.clock.pass(10 * 60_000);
  await b.post("magic/request", { address: "dae@example.test" });
  const real = await linkFor("dae@example.test");
  expect((await new Browser(n.node).post("magic/use", { token: `${real.slice(0, -1)}${real.endsWith("A") ? "B" : "A"}` })).body.ok).toBe(false);
  expect((await new Browser(n.node).post("magic/use", { token: real })).body.ok).toBe(true);
});

test("asking for a link answers the same for any address, and a flood of asks sends at most a few", async () => {
  const known = new Browser(n.node);
  await known.post("magic/request", { address: "gloria@example.test" });
  await known.post("magic/use", { token: await linkFor("gloria@example.test"), signup: { name: "Gloria" } });

  const asker = new Browser(n.node, "10.1.1.1");
  const forKnown = await asker.post("magic/request", { address: "gloria@example.test" });
  const forUnknown = await asker.post("magic/request", { address: "nobody@example.test" });
  expect(forUnknown).toEqual(forKnown);
  expect((await asker.post("magic/request", { address: "not an address" })).status).toBe(400);

  for (let i = 0; i < 10; i++) expect((await new Browser(n.node).post("magic/request", { address: "flooded@example.test" })).body.ok).toBe(true);
  await Bun.sleep(300);
  expect((await inbox("flooded@example.test")).length).toBe(3);
});

test("an address is linked by a link only the asking account can use", async () => {
  const a = new Browser(n.node);
  await withDeviceKey(a, await deviceKey(), { signup: { name: "priya" } });
  await a.post("magic/request", { address: "priya@example.test", link: true });
  const token = await linkFor("priya@example.test");

  const other = new Browser(n.node);
  await withDeviceKey(other, await deviceKey(), { signup: { name: "other" } });
  expect((await other.post("magic/use", { token })).status).toBe(403);

  await fetch(`${web}/api/v1/messages`, { method: "DELETE" });
  await a.post("magic/request", { address: "priya@example.test", link: true });
  expect((await a.post("magic/use", { token: await linkFor("priya@example.test") })).body.ok).toBe(true);
  expect(((await a.me()).methods as { kind: string }[]).map((m) => m.kind)).toEqual(["device-key", "email"]);
});
