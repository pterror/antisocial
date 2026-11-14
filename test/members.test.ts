/**
 * Removing members: an account from the node, by its owner and admins, and a member from a space
 * (a kick), by whoever the core lets revoke there.
 */
import { afterEach, expect, test } from "bun:test";
import { hosted, type Hosted } from "../src/accounts/hosted.ts";
import { perform } from "../src/actions.ts";
import { api, MEMBERSHIP } from "../src/http.ts";
import { make } from "../src/inputs.ts";
import { buildWorld } from "../src/world.ts";
import { Browser, ORIGIN, clock, deviceKey, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";

const after: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const f of after.splice(0)) await f();
});

const APP_REDIRECT = "http://app.test/callback";
const S256 = async (v: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))).toString("base64url");
const tokenOf = (link: string, k: "setup" | "invite"): string => new URLSearchParams(new URL(link).hash.slice(1)).get(k) ?? "";

interface Joined {
  browser: Browser;
  key: Awaited<ReturnType<typeof deviceKey>>;
  being: string;
}

async function setUp(node: Hosted): Promise<Joined> {
  const browser = new Browser(node);
  const key = await deviceKey();
  const up = await withDeviceKey(browser, key, { signup: { name: "owner", setup: tokenOf((await node.setupLink()) ?? "", "setup") } });
  expect(up.body.owner).toBe(true);
  return { browser, key, being: String(up.body.being) };
}

async function join(node: Hosted, name: string, invite: string): Promise<Joined & { granted: string[] }> {
  const browser = new Browser(node);
  const key = await deviceKey();
  const up = await withDeviceKey(browser, key, { signup: { name, invite } });
  expect(up.body.ok).toBe(true);
  return { browser, key, being: String(up.body.being), granted: up.body.granted as string[] };
}

const nodeInvite = async (by: Joined, maxUses = 1) => String((await by.browser.post("invite", { as: by.being, maxUses })).body.token);

/** A member's account id, as the node's members list shows it to its owner. */
async function idOf(owner: Joined, name: string): Promise<string> {
  const members = (await owner.browser.post("node/members", {})).body.members as { id: string; names: string[] }[];
  return members.find((m) => m.names.includes(name))?.id ?? "";
}

async function node(env: Record<string, string | undefined> = {}): Promise<TestNode> {
  const n = await testNode({ SIGNUPS: undefined, OIDC_CLIENTS: JSON.stringify([{ id: "app", name: "Some app", redirectUris: [APP_REDIRECT] }]), ...env });
  after.push(n.stop);
  return n;
}

test("who may remove a member from the node: the owner and admins; never the owner, nor themselves; an admin only by the owner", async () => {
  const { node: n } = await node();
  const owner = await setUp(n);
  const token = await nodeInvite(owner, 5);
  const admin = await join(n, "admin", token);
  const admin2 = await join(n, "admin two", token);
  const member = await join(n, "member", token);
  const other = await join(n, "other", token);
  const account = new Map<Joined, string>();
  for (const [who, name] of [[owner, "owner"], [admin, "admin"], [admin2, "admin two"], [member, "member"], [other, "other"]] as const) account.set(who, await idOf(owner, name));
  for (const a of [admin, admin2]) expect((await owner.browser.post("node/admin", { account: account.get(a), admin: true })).body.ok).toBe(true);
  const remove = (by: Joined, who: Joined) => by.browser.post("node/remove", { account: account.get(who) ?? "" });

  expect(await remove(member, other)).toEqual({ status: 403, body: { ok: false, reason: "only the node's owner and admins remove members" } });
  expect((await remove(admin, owner)).body).toEqual({ ok: false, reason: "Nobody can remove the node's owner." });
  expect((await remove(admin, admin2)).body).toEqual({ ok: false, reason: "Only the node's owner can remove an admin." });
  expect((await remove(admin, admin)).body).toEqual({ ok: false, reason: "You can't remove your own account here." });
  expect((await remove(owner, owner)).body).toEqual({ ok: false, reason: "You can't remove your own account here." });
  expect((await owner.browser.me()).signedIn).toBe(true);
  expect((await admin2.browser.me()).signedIn).toBe(true);

  expect((await remove(admin, member)).body).toEqual({ ok: true, revoked: [], refused: [] });
  expect((await remove(owner, admin2)).body.ok).toBe(true);
  expect((await remove(owner, admin2)).body).toEqual({ ok: false, reason: "There's no such member." });
  const left = ((await owner.browser.post("node/members", {})).body.members as { names: string[] }[]).map((m) => m.names[0]);
  expect(left.sort()).toEqual(["admin", "other", "owner"]);
});

test("a removed account's sessions and provider tokens stop at once, and its methods no longer sign in", async () => {
  const { node: n } = await node();
  const owner = await setUp(n);
  const m = await join(n, "member", await nodeInvite(owner));
  const second = new Browser(n);
  expect((await withDeviceKey(second, m.key)).body.ok).toBe(true);
  const copied = new Browser(n);
  for (const [k, v] of m.browser.cookies) copied.cookies.set(k, v);

  // A provider token the member's session got for an app.
  const verifier = "v".repeat(43);
  const q = new URLSearchParams({ response_type: "code", client_id: "app", redirect_uri: APP_REDIRECT, scope: "openid", state: "s", nonce: "n", code_challenge: await S256(verifier), code_challenge_method: "S256" });
  const path = `/oauth/authorize?${q.toString()}`;
  const consented = await m.browser.request(path, { method: "POST", body: new URLSearchParams({ decision: "allow" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  const code = new URL(consented.headers.get("location") ?? "").searchParams.get("code") ?? "";
  const exchanged = await m.browser.request("/oauth/token", { method: "POST", origin: null, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: APP_REDIRECT, client_id: "app", code_verifier: verifier }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  const access = ((await exchanged.json()) as { access_token: string }).access_token;
  const userinfo = () => new Browser(n).request("/oauth/userinfo", { origin: null, headers: { authorization: `Bearer ${access}` } });
  expect((await userinfo()).status).toBe(200);

  expect((await owner.browser.post("node/remove", { account: await idOf(owner, "member") })).body.ok).toBe(true);
  for (const b of [m.browser, second, copied]) expect((await b.me()).signedIn).toBe(false);
  expect((await userinfo()).status).toBe(401);
  expect((await withDeviceKey(new Browser(n), m.key)).body).toEqual({ ok: false, reason: "not recognised" });
  // The claim is freed: removal isn't a ban, so a new invite makes a new account with the same key.
  const again = await withDeviceKey(new Browser(n), m.key, { signup: { name: "back", invite: await nodeInvite(owner) } });
  expect(again.body.ok).toBe(true);
  expect(again.body.being).not.toBe(m.being);
});

test("removing an account revokes, through the core, the space roles its invites granted, and says which it couldn't", async () => {
  const scenario = await buildWorld();
  const c = clock();
  const n = await hosted({ relay: scenario.relay.url, origin: ORIGIN, shell: () => new Response(""), version: "test", env: { ACCOUNTS_PEPPER: "p" }, now: c.now, others: [...scenario.devices.values()] });
  after.push(async () => {
    for (const d of scenario.devices.values()) d.close();
    n.device.close();
    await scenario.relay.stop();
  });
  const answer = api({ ...scenario, hosted: { device: n.device, mayActAs: n.routes.mayActAs, inviteLink: n.inviteLink, invitesTo: n.invitesTo, revokeInviteTo: n.revokeInviteTo, paused: n.paused } });
  const entry = (k: string) => scenario.directory.entries.find((e) => e.key === k)?.id ?? "";
  const server = entry("server");
  const priya = entry("priya");
  const owner = await setUp(n);

  const inviteTo = async (scope: string) => {
    const r = await answer(new Request(`${ORIGIN}/api/invite?device=${encodeURIComponent("priya's phone")}&as=${encodeURIComponent(priya)}`, { method: "POST", body: JSON.stringify({ scope }) }));
    return tokenOf(((await r.json()) as { link: string }).link, "invite");
  };
  const newcomer = await join(n, "newcomer", await inviteTo(server));
  expect(newcomer.granted).toEqual(MEMBERSHIP.map((r) => `${r}@${server}`));
  expect(await n.device.fetch(server, n.device.identity(newcomer.being))).toBe(true);

  // A space whose inviter then loses admin: the core refuses revoking as them.
  const phone = scenario.devices.get("priya's phone");
  const laptop = scenario.devices.get("tomek's laptop");
  if (phone === undefined || laptop === undefined) throw new Error("the scenario's devices");
  const tomek = entry("tomek");
  const made = await perform(phone, priya, make("place.server", { name: "side room", readers: [tomek], writers: [tomek], admins: [tomek] }));
  if (!made.ok || made.made === undefined) throw new Error("made");
  const side = made.made;
  await phone.settle();
  expect(await laptop.fetch(side, laptop.identity(tomek))).toBe(true);
  const sideInvite = await answer(new Request(`${ORIGIN}/api/invite?device=${encodeURIComponent("tomek's laptop")}&as=${encodeURIComponent(tomek)}`, { method: "POST", body: JSON.stringify({ scope: side }) }));
  expect(await newcomer.browser.post("invite/accept", { token: tokenOf(((await sideInvite.json()) as { link: string }).link, "invite") })).toEqual({ status: 200, body: { ok: true, granted: MEMBERSHIP.map((r) => `${r}@${side}`), refused: [] } });
  expect((await perform(phone, priya, { do: "revoke", scope: side, principal: tomek, role: "admin", deny: false })).ok).toBe(true);
  await phone.settle();
  await laptop.settle();

  const removed = await owner.browser.post("node/remove", { account: await idOf(owner, "newcomer") });
  expect(removed.body.ok).toBe(true);
  expect(removed.body.revoked).toEqual(MEMBERSHIP.map((role) => ({ role, scope: server, name: "pond people 🐸" })));
  const refused = removed.body.refused as { role: string; scope: string; name: string | null; reason: string }[];
  expect(refused.map((g) => `${g.role}@${g.scope}`)).toEqual(MEMBERSHIP.map((r) => `${r}@${side}`));
  expect(refused.map((g) => g.name)).toEqual(MEMBERSHIP.map(() => "side room"));
  for (const g of refused) expect(g.reason).toContain("admin");

  await n.device.settle();
  expect(await n.device.fetch(server, n.device.identity(newcomer.being))).toBe(false);
  const roles = (await phone.fetch(server, phone.identity(priya))) ? (phone.world.state(server)?.roles[newcomer.being] ?? []) : null;
  expect(roles).toEqual([]);
});

test("a kick revokes membership through the core; one the core refuses comes back with its reason", async () => {
  const scenario = await buildWorld();
  after.push(async () => {
    for (const d of scenario.devices.values()) d.close();
    await scenario.relay.stop();
  });
  const answer = api(scenario);
  const entry = (k: string) => scenario.directory.entries.find((e) => e.key === k)?.id ?? "";
  const [server, priya, tomek, dae] = [entry("server"), entry("priya"), entry("tomek"), entry("dae")];
  // A kick is the moderation module's revoke-membership: write, then read, each an act the core judges.
  const kick = async (device: string, as: string, member: string) => {
    for (const role of ["write", "read"]) {
      const r = await answer(new Request(`${ORIGIN}/api/act?device=${encodeURIComponent(device)}&as=${encodeURIComponent(as)}`, { method: "POST", body: JSON.stringify({ do: "revoke", scope: server, principal: member, role, deny: false }) }));
      const body = (await r.json()) as Record<string, unknown>;
      if (!r.ok || body.ok === false) return { status: r.status, body };
    }
    return { status: 200, body: { ok: true } };
  };
  const laptop = scenario.devices.get("tomek's laptop");
  if (laptop === undefined) throw new Error("tomek's laptop");
  expect(await laptop.fetch(server, laptop.identity(tomek))).toBe(true);

  // Tomek is a member, not an admin: the core refuses his revoke, and says why.
  const refused = await kick("tomek's laptop", tomek, dae);
  expect(refused.body.ok).toBe(false);
  expect(String(refused.body.reason)).toContain("admin");

  expect(await kick("priya's phone", priya, tomek)).toEqual({ status: 200, body: { ok: true } });
  // Membership only: a named role he holds (the seed's frog spotters) stays; whether a kick takes roles too is the user's to decide.
  expect(scenario.devices.get("priya's phone")?.world.state(server)?.roles[tomek] ?? []).not.toContainAnyValues(["read", "write"]);
  await laptop.settle();
  expect(await laptop.fetch(server, laptop.identity(tomek))).toBe(false);
});
