/**
 * Tokens a program holds: one credential beside the cookie, limited to some beings and, unless made
 * with them, without the account's rights over the node; ended by expiry, revoking, signing out
 * everywhere and removal. And the CSRF rule they live under: the cookie needs the node's Origin, a
 * bearer token doesn't, and no request may carry another origin's.
 */
import { afterEach, expect, test } from "bun:test";
import { api } from "../src/http.ts";
import { Browser, deviceKey, ORIGIN, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";
import { DAY } from "../src/accounts/lifetimes.ts";

let running: TestNode | null = null;
afterEach(async () => {
  await running?.stop();
  running = null;
});

async function start(env: Record<string, string | undefined> = {}): Promise<TestNode> {
  running = await testNode(env);
  return running;
}

/** A program: no cookies, no Origin, its token in a header. */
function program(t: TestNode, token: string) {
  const call = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${token}`);
    return t.node.routes.answer(new Request(`${ORIGIN}${path}`, { ...init, headers }), "10.9.9.9");
  };
  return {
    post: async (path: string, body: object) => {
      const r = (await call(`/account/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } })) ?? new Response("{}", { status: 404 });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    },
    me: async () => (await (await call("/account/api/me"))?.json()) as Record<string, unknown>,
    request: (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set("authorization", `Bearer ${token}`);
      return new Request(url, { ...init, headers });
    },
  };
}

async function member(t: TestNode, name: string) {
  const b = new Browser(t.node);
  const up = await withDeviceKey(b, await deviceKey(), { signup: { name } });
  return { browser: b, being: String(up.body.being) };
}

const mint = async (b: Browser, o: object) => (await b.post("tokens/make", o)).body;

test("a sign-in asked for a bearer answers the session's token and sets no cookie; the token works as the cookie does", async () => {
  const t = await start();
  const b = new Browser(t.node, "10.0.0.1", ORIGIN);
  const key = await deviceKey();
  const { body } = await b.post("device-key/challenge", {}, { origin: null });
  const up = await b.post("device-key", { publicKey: key.publicKey, challenge: String(body.challenge), signature: await key.sign(String(body.challenge)), signup: { name: "bot" }, bearer: true }, { origin: null });
  expect(up.body.ok).toBe(true);
  expect(b.cookies.size).toBe(0);
  const p = program(t, String(up.body.token));
  expect((await p.me()).signedIn).toBe(true);
  expect((await p.me()).beings).toEqual([up.body.being]);
});

test("a token acts only as the beings it was made for, and has the node's rights only if made with them", async () => {
  const t = await start({ SIGNUPS: undefined });
  const setup = await t.node.setupLink();
  const owner = new Browser(t.node);
  const o = await withDeviceKey(owner, await deviceKey(), { signup: { name: "owner", setup: new URL(setup ?? "").hash.slice("#setup=".length) } });
  const ownerBeing = String(o.body.being);
  const plain = await mint(owner, { label: "reader" });
  expect(plain.ok).toBe(true);
  expect((await program(t, String(plain.token)).post("node/settings", {})).status).toBe(403);
  expect((await program(t, String(plain.token)).me()).owner).toBe(false);
  const admin = await mint(owner, { label: "ops", admin: true });
  expect((await program(t, String(admin.token)).post("node/settings", {})).body.ok).toBe(true);

  const answer = api({ devices: new Map(), directory: { entries: [] }, hosted: { device: t.node.device, mayActAs: t.node.routes.mayActAs, inviteLink: t.node.inviteLink, invitesTo: t.node.invitesTo, revokeInviteTo: t.node.revokeInviteTo, paused: t.node.paused } });
  const view = (token: string, as: string) => answer(program(t, token).request(`${ORIGIN}/api/view?device=${encodeURIComponent(t.node.device.name)}&as=${encodeURIComponent(as)}&scope=${encodeURIComponent(as)}`));
  const someone = await member(t, "someone");
  expect((await view(String(plain.token), ownerBeing)).status).toBe(200);
  expect((await view(String(plain.token), someone.being)).status).toBe(403);
  expect((await mint(owner, { beings: [someone.being] })).ok).toBe(false);

  const limited = await mint(owner, { beings: [ownerBeing] });
  expect((await view(String(limited.token), ownerBeing)).status).toBe(200);
  // Never wider than what makes it: a limited token can't make one with all beings' reach or the node's rights, nor manage the account's tokens.
  const narrower = await program(t, String(limited.token)).post("tokens/make", { admin: true });
  expect(narrower.body.ok).toBe(false);
  const again = await program(t, String(limited.token)).post("tokens/make", {});
  expect(again.body.ok).toBe(true);
  expect((await program(t, String(again.body.token)).post("tokens", {})).status).toBe(403);
  const listed = (await owner.post("tokens", {})).body.tokens as { id: string; beings: string[] | null; admin: boolean }[];
  expect(listed.find((x) => x.id === again.body.id)?.beings).toEqual([ownerBeing]);
  expect(JSON.stringify(listed)).not.toContain(String(again.body.token));
});

test("a token ends at its expiry, when revoked, when its account signs out everywhere, and when its account is removed", async () => {
  const t = await start({ SIGNUPS: undefined });
  const setup = await t.node.setupLink();
  const owner = new Browser(t.node);
  const ownerKey = await deviceKey();
  await withDeviceKey(owner, ownerKey, { signup: { name: "owner", setup: new URL(setup ?? "").hash.slice("#setup=".length) } });
  const freshOwner = async () => {
    const b = new Browser(t.node);
    await withDeviceKey(b, ownerKey, {});
    return b;
  };
  const live = async (token: unknown) => (await program(t, String(token)).me()).signedIn === true;

  const short = await mint(owner, { lasts: DAY });
  expect(await live(short.token)).toBe(true);
  t.clock.pass(DAY + 1);
  expect(await live(short.token)).toBe(false);
  expect((await mint(owner, { lasts: 400 * DAY })).ok).toBe(false);

  const revoked = await mint(owner, {});
  expect((await owner.post("tokens/revoke", { id: revoked.id })).body.ok).toBe(true);
  expect(await live(revoked.token)).toBe(false);

  const ownerBeing = ((await owner.me()).beings as string[])[0] ?? "";
  const join = async (name: string) => {
    const b = new Browser(t.node);
    await withDeviceKey(b, await deviceKey(), { signup: { name, invite: String((await (await freshOwner()).post("invite", { as: ownerBeing })).body.token) } });
    return b;
  };

  const friend = await join("friend");
  const everywhere = await mint(friend, {});
  await program(t, String(everywhere.token)).post("sign-out-everywhere", {});
  expect(await live(everywhere.token)).toBe(false);
  expect((await friend.me()).signedIn).toBe(false);

  // No idle end: past a session's whole life, a token made for longer still works.
  const idle = await mint(await join("idle"), { lasts: 60 * DAY });
  t.clock.pass(31 * DAY);
  expect(await live(idle.token)).toBe(true);

  const removedToken = await mint(await join("friend2"), {});
  const members = (await (await freshOwner()).post("node/members", {})).body.members as { id: string; names: string[] }[];
  const id = members.find((m) => m.names.includes("friend2"))?.id ?? "";
  expect((await (await freshOwner()).post("node/remove", { account: id })).body.ok).toBe(true);
  expect(await live(removedToken.token)).toBe(false);
});

test("the cookie needs the node's Origin; a bearer token needs none; no request may carry another origin's", async () => {
  const t = await start();
  const a = await member(t, "a");
  const tok = String((await mint(a.browser, {})).token);
  expect((await a.browser.post("tokens", {}, { origin: null })).status).toBe(403);
  expect((await program(t, tok).post("tokens", {})).status).toBe(200);
  const foreign = await t.node.routes.answer(new Request(`${ORIGIN}/account/api/tokens`, { method: "POST", body: "{}", headers: { "content-type": "application/json", authorization: `Bearer ${tok}`, origin: "http://evil.test" } }), "x");
  expect(foreign?.status).toBe(403);

  // The hosted device's actions follow the same rule.
  const answer = api({ devices: new Map(), directory: { entries: [] }, hosted: { device: t.node.device, mayActAs: t.node.routes.mayActAs, inviteLink: t.node.inviteLink, invitesTo: t.node.invitesTo, revokeInviteTo: t.node.revokeInviteTo, paused: t.node.paused } });
  const act = (headers: Record<string, string>) =>
    answer(new Request(`${ORIGIN}/api/act?device=${encodeURIComponent(t.node.device.name)}&as=${encodeURIComponent(a.being)}`, { method: "POST", body: JSON.stringify({ do: "set", scope: a.being, prop: "bio", value: "hi" }), headers }));
  const cookie = [...a.browser.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  expect((await act({ cookie })).status).toBe(403);
  expect((await act({ cookie, origin: ORIGIN })).status).toBe(200);
  expect((await act({ authorization: `Bearer ${tok}` })).status).toBe(200);
  expect((await act({ authorization: `Bearer ${tok}`, origin: "http://evil.test" })).status).toBe(403);
});
