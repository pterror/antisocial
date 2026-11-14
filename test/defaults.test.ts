/**
 * A node's account defaults (DECISIONS-PROVISIONAL Round 12): signups by invite only, the owner's
 * setup link, who may invite to the node and to a space, the operator's socket, and the lifetimes.
 */
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askAdmin, serveAdmin } from "../src/accounts/admin.ts";
import { hosted } from "../src/accounts/hosted.ts";
import { DAY, LIFETIME, MINUTE } from "../src/accounts/lifetimes.ts";
import { LINK_MS } from "../src/accounts/magic.ts";
import { ACCESS_MS, CODE_MS } from "../src/accounts/provider.ts";
import { api, MEMBERSHIP } from "../src/http.ts";
import { buildWorld } from "../src/world.ts";
import { Browser, ORIGIN, clock, deviceKey, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";

let running: TestNode | null = null;
const after: (() => Promise<void>)[] = [];
afterEach(async () => {
  await running?.stop();
  running = null;
  for (const f of after.splice(0)) await f();
});

async function start(env: Record<string, string | undefined> = {}): Promise<TestNode> {
  running = await testNode({ SIGNUPS: undefined, ...env });
  return running;
}

const tokenOf = (link: string, k: "setup" | "invite"): string => new URLSearchParams(new URL(link).hash.slice(1)).get(k) ?? "";

test("by default a node signs up by invite only; SIGNUPS=open lets anyone in, by every method", async () => {
  const { node } = await start();
  const b = new Browser(node);
  expect((await withDeviceKey(b, await deviceKey(), { signup: { name: "stranger" } })).body).toEqual({ ok: false, reason: "this node signs up by invite only" });
  expect((await b.me()).signups).toBe("invite");
  expect((await node.routes.accounts.store.methods("anything")).length).toBe(0);
  await running?.stop();

  const open = await start({ SIGNUPS: "open" });
  expect((await withDeviceKey(new Browser(open.node), await deviceKey(), { signup: { name: "anyone" } })).body.ok).toBe(true);
});

test("the setup link: makes the owner with only a name, works once, is cancelled by a newer one, never times out, and is gone once there's an owner", async () => {
  const { node, clock: c } = await start();
  const first = await node.setupLink();
  const second = await node.setupLink();
  expect(first).not.toBeNull();
  expect(second?.startsWith(`${ORIGIN}/account#setup=`)).toBe(true);

  const cancelled = await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "early", setup: tokenOf(first ?? "", "setup") } });
  expect(cancelled.body).toEqual({ ok: false, reason: "this setup link is no longer good" });

  c.pass(365 * DAY);
  const owner = new Browser(node);
  const made = await withDeviceKey(owner, await deviceKey(), { signup: { name: "priya", setup: tokenOf(second ?? "", "setup") } });
  expect(made.body).toMatchObject({ ok: true, owner: true });
  expect((await owner.me()).owner).toBe(true);

  const again = await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "late", setup: tokenOf(second ?? "", "setup") } });
  expect(again.body).toEqual({ ok: false, reason: "this setup link is no longer good" });
  expect(await node.setupLink()).toBeNull();
});

test("node invites: any member may make one by default; with INVITES=owner only the owner may", async () => {
  for (const policy of [undefined, "owner"] as const) {
    const { node } = await start({ INVITES: policy });
    const owner = new Browser(node);
    const o = await withDeviceKey(owner, await deviceKey(), { signup: { name: "owner", setup: tokenOf((await node.setupLink()) ?? "", "setup") } });
    const invite = String((await owner.post("invite", { as: String(o.body.being) })).body.token);
    const member = new Browser(node);
    const m = await withDeviceKey(member, await deviceKey(), { signup: { name: "member", invite } });
    expect(m.body.ok).toBe(true);
    const theirs = await member.post("invite", { as: String(m.body.being) });
    if (policy === undefined) {
      expect(theirs.body.ok).toBe(true);
      expect((await member.me()).mayInvite).toBe(true);
    } else {
      expect(theirs).toEqual({ status: 403, body: { ok: false, reason: "only the node's owner makes invites here" } });
      expect((await member.me()).mayInvite).toBe(false);
    }
    await running?.stop();
    running = null;
  }
});

test("the operator's socket: a setup link while there's no owner, then invites that grant nothing", async () => {
  const { node } = await start();
  const dir = await mkdtemp(join(tmpdir(), "admin-"));
  const path = join(dir, "run", "admin.sock");
  const admin = serveAdmin(path, node);
  after.push(async () => {
    await admin.stop();
    await rm(dir, { recursive: true, force: true });
  });
  expect((await Bun.file(path).stat()).mode & 0o777).toBe(0o600);
  const setup = await askAdmin(path, "setup-link");
  const owner = new Browser(node);
  expect((await withDeviceKey(owner, await deviceKey(), { signup: { name: "op", setup: tokenOf(String(setup.body.link), "setup") } })).body.owner).toBe(true);
  expect((await askAdmin(path, "setup-link")).status).toBe(409);

  const invite = await askAdmin(path, "invite", { maxUses: 1 });
  const joined = await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "friend", invite: tokenOf(String(invite.body.link), "invite") } });
  expect(joined.body).toMatchObject({ ok: true, owner: false, granted: [], refused: [] });
});

test("an invite to a space: only its admins make one; it makes an account with just a name and grants membership, or joins an existing account", async () => {
  const scenario = await buildWorld();
  const c = clock();
  const node = await hosted({ relay: scenario.relay.url, origin: ORIGIN, shell: () => new Response(""), version: "test", env: { ACCOUNTS_PEPPER: "p" }, now: c.now, others: [...scenario.devices.values()] });
  after.push(async () => {
    for (const d of scenario.devices.values()) d.close();
    node.device.close();
    await scenario.relay.stop();
  });
  const answer = api({ ...scenario, hosted: { device: node.device, mayActAs: node.routes.mayActAs, inviteLink: node.inviteLink, invitesTo: node.invitesTo, revokeInviteTo: node.revokeInviteTo, paused: node.paused } });
  const entry = (k: string) => scenario.directory.entries.find((e) => e.key === k);
  const server = entry("server")?.id ?? "";
  const priya = entry("priya")?.id ?? "";
  const tomek = entry("tomek")?.id ?? "";
  const ask = async (device: string, as: string, scope: string) => {
    const r = await answer(new Request(`${ORIGIN}/api/invite?device=${encodeURIComponent(device)}&as=${encodeURIComponent(as)}`, { method: "POST", body: JSON.stringify({ scope }) }));
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };

  // Tomek is a member of the server, not an admin.
  expect(await ask("tomek's laptop", tomek, server)).toEqual({ status: 403, body: { ok: false, reason: "only an admin of this space can invite to it" } });

  const made = await ask("priya's phone", priya, server);
  expect(made.body.ok).toBe(true);
  expect(made.body.lasts).toBe(LIFETIME.invite);
  const token = tokenOf(String(made.body.link), "invite");
  const b = new Browser(node);
  expect((await b.post("invite/about", { token })).body).toEqual({ live: true, to: "pond people 🐸" });

  // The default node is invite-only, and this invite is enough: a name and a key made without asking.
  const joined = await withDeviceKey(b, await deviceKey(), { signup: { name: "newcomer", invite: token } });
  expect(joined.body).toMatchObject({ ok: true, granted: MEMBERSHIP.map((r) => `${r}@${server}`), refused: [] });
  const newcomer = String(joined.body.being);
  expect(await node.device.fetch(server, node.device.identity(newcomer))).toBe(true);
  const roles = node.device.world.state(server)?.roles[newcomer] ?? [];
  for (const r of MEMBERSHIP) expect(roles).toContain(r);
  expect((await b.post("invite/about", { token })).body.live).toBe(false);

  // Someone already on the node accepts another space's invite with the account they have.
  const forum = entry("forum")?.id ?? "";
  const second = tokenOf(String((await ask("priya's phone", priya, forum)).body.link), "invite");
  const accepted = await b.post("invite/accept", { token: second });
  expect(accepted.body).toEqual({ ok: true, granted: MEMBERSHIP.map((r) => `${r}@${forum}`), refused: [] });
  expect(await node.device.fetch(forum, node.device.identity(newcomer))).toBe(true);

  // Expired: the default lifetime, chosen by the maker when they say.
  const late = tokenOf(String((await ask("priya's phone", priya, server)).body.link), "invite");
  c.pass(LIFETIME.invite);
  expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "late", invite: late } })).body).toEqual({ ok: false, reason: "invite expired" });
});

test("lifetimes are the cited ones, and each is enforced at its end", async () => {
  expect(LIFETIME.session).toBe(30 * DAY);
  expect(LIFETIME.idle).toBeGreaterThanOrEqual(LIFETIME.session);
  expect(LIFETIME.fresh).toBe(10 * MINUTE);
  expect(LINK_MS).toBe(10 * MINUTE);
  expect(CODE_MS).toBeLessThanOrEqual(10 * MINUTE);
  expect(ACCESS_MS).toBe(10 * MINUTE);
  expect(LIFETIME.invite).toBe(7 * DAY);

  const { node, clock: c } = await start({ SIGNUPS: "open" });
  const a = new Browser(node);
  const key = await deviceKey();
  await withDeviceKey(a, key, { signup: { name: "fresh" } });
  c.pass(LIFETIME.fresh);
  expect((await withDeviceKey(a, await deviceKey(), { link: true })).body.ok).toBe(true);
  c.pass(1);
  expect((await withDeviceKey(a, await deviceKey(), { link: true })).status).toBe(403);
  c.pass(LIFETIME.session - LIFETIME.fresh - 2);
  expect((await a.me()).signedIn).toBe(true);
  c.pass(1);
  expect((await a.me()).signedIn).toBe(false);
});
