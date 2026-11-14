import { afterEach, expect, test } from "bun:test";
import { perform } from "../src/actions.ts";
import { make } from "../src/inputs.ts";
import { DAY, LIFETIME } from "../src/accounts/accounts.ts";
import { memoryLimiter } from "../src/accounts/limit.ts";
import { Browser, deviceKey, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";

let running: TestNode | null = null;
afterEach(async () => {
  await running?.stop();
  running = null;
});

async function start(env: Record<string, string> = {}): Promise<TestNode> {
  running = await testNode(env);
  return running;
}

test("signing up with only a device key: no email, and the key alone signs in again", async () => {
  const { node } = await start();
  const key = await deviceKey();
  const b = new Browser(node);
  const up = await withDeviceKey(b, key, { signup: { name: "wren" } });
  expect(up.body.ok).toBe(true);
  const being = String(up.body.being);
  expect(node.device.world.state(being)?.props.name).toBe("wren");
  const me = await b.me();
  expect(me.methods).toEqual([expect.objectContaining({ kind: "device-key" })]);
  expect(JSON.stringify(me)).not.toContain("@");

  const other = new Browser(node);
  const back = await withDeviceKey(other, key);
  expect(back.body).toMatchObject({ ok: true, being });
});

test("a device key's failures: tampered signature, replayed challenge, another node's signature, an expired challenge, an unknown key", async () => {
  const { node, clock } = await start();
  const key = await deviceKey();
  const b = new Browser(node);
  await withDeviceKey(b, key, { signup: { name: "x" } });

  const fresh = async () => String((await b.post("device-key/challenge", {})).body.challenge);
  let challenge = await fresh();
  const good = await key.sign(challenge);
  const tampered = Buffer.from(good, "base64url");
  tampered[5] = (tampered[5] ?? 0) ^ 1;
  expect((await b.post("device-key", { publicKey: key.publicKey, challenge, signature: tampered.toString("base64url") })).body).toEqual({ ok: false, reason: "not recognised" });
  // The tampered try spent the challenge, so even the good signature over it is refused now.
  expect((await b.post("device-key", { publicKey: key.publicKey, challenge, signature: good })).body.ok).toBe(false);

  challenge = await fresh();
  const signature = await key.sign(challenge);
  expect((await b.post("device-key", { publicKey: key.publicKey, challenge, signature })).body.ok).toBe(true);
  expect((await b.post("device-key", { publicKey: key.publicKey, challenge, signature })).body.ok).toBe(false);

  challenge = await fresh();
  expect((await b.post("device-key", { publicKey: key.publicKey, challenge, signature: await key.sign(challenge, "http://evil.test") })).body.ok).toBe(false);

  challenge = await fresh();
  clock.pass(5 * 60 * 1000 + 1);
  expect((await b.post("device-key", { publicKey: key.publicKey, challenge, signature: await key.sign(challenge) })).body.ok).toBe(false);

  const stranger = await deviceKey();
  expect((await withDeviceKey(new Browser(node), stranger)).body).toEqual({ ok: false, reason: "not recognised" });
});

test("recovery codes: each works once, from any browser; a new set replaces the old; guessing is limited", async () => {
  const { node } = await start();
  const b = new Browser(node);
  await withDeviceKey(b, await deviceKey(), { signup: { name: "dae" } });
  const made = await b.post("recovery/codes", {});
  const codes = made.body.codes as string[];
  expect(codes).toHaveLength(10);
  expect(new Set(codes).size).toBe(10);

  const lost = new Browser(node);
  const first = codes[0] ?? "";
  expect((await lost.post("recovery", { code: first.toLowerCase().replace(/-/g, " ") })).body.ok).toBe(true);
  expect((await new Browser(node).post("recovery", { code: first })).body).toEqual({ ok: false, reason: "not recognised" });
  expect((await lost.me()).methods).toContainEqual(expect.objectContaining({ kind: "recovery", left: 9 }));

  const again = await b.post("recovery/codes", {});
  expect((again.body.codes as string[])[0]).not.toBe(codes[1]);
  expect((await new Browser(node).post("recovery", { code: codes[1] ?? "" })).body.ok).toBe(false);
  expect((await b.me()).methods).toEqual([expect.objectContaining({ kind: "device-key" }), expect.objectContaining({ kind: "recovery", left: 10 })]);

  const guesser = new Browser(node, "10.9.9.9");
  const tries = [];
  for (let i = 0; i < 8; i++) tries.push((await guesser.post("recovery", { code: `AAAA-BBBB-CCCC-${String(1000 + i)}` })).status);
  expect(tries.slice(0, 5).every((s) => s === 400)).toBe(true);
  expect(tries.slice(5).every((s) => s === 429)).toBe(true);
});

test("invites: single and multi-use, expiry, use limit, revocation, and the roles they grant", async () => {
  const { node, clock } = await start({ SIGNUPS: "invite" });
  expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "nobody" } })).body).toEqual({ ok: false, reason: "this node signs up by invite only" });

  // The first account on an invite-only node here comes by an invite put straight into the store.
  const { digest } = await import("../src/accounts/tokens.ts");
  await node.routes.accounts.store.putInvite(`invite:${digest("seed")}`, { by: null, to: null, expires: clock.now() + DAY, uses: 0, maxUses: 1, grants: [], revoked: false, made: 0 });
  const priya = new Browser(node);
  const up = await withDeviceKey(priya, await deviceKey(), { signup: { name: "priya", invite: "seed" } });
  expect(up.body.ok).toBe(true);
  const priyaId = String(up.body.being);

  const chat = await perform(node.device, priyaId, make("place.chat", { name: "pond people", readers: [priyaId], writers: [priyaId] }));
  if (!chat.ok || chat.made === undefined) throw new Error("no chat");
  await node.device.settle();

  const single = await priya.post("invite", { as: priyaId, maxUses: 1, lasts: DAY, grants: [{ scope: chat.made, role: "write" }, { scope: chat.made, role: "read", until: clock.now() + 30 * DAY }] });
  const token = String(single.body.token);
  const tomek = await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "tomek", invite: token } });
  expect(tomek.body).toMatchObject({ ok: true, granted: [`write@${chat.made}`, `read@${chat.made}`], refused: [] });
  expect([...(node.device.world.state(chat.made)?.roles[String(tomek.body.being)] ?? [])].sort()).toEqual(["read", "write"]);
  expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "late", invite: token } })).body).toEqual({ ok: false, reason: "invite used up" });

  const multi = String((await priya.post("invite", { as: priyaId, maxUses: 2, lasts: DAY })).body.token);
  for (const name of ["a", "b"]) expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name, invite: multi } })).body.ok).toBe(true);
  expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "c", invite: multi } })).body.reason).toBe("invite used up");

  const short = String((await priya.post("invite", { as: priyaId, maxUses: 5, lasts: 60_000 })).body.token);
  clock.pass(60_000);
  expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "d", invite: short } })).body.reason).toBe("invite expired");

  const revoked = String((await priya.post("invite", { as: priyaId, maxUses: 5, lasts: DAY })).body.token);
  expect((await priya.post("invite/revoke", { token: revoked })).body.ok).toBe(true);
  expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "e", invite: revoked } })).body.reason).toBe("invite revoked");
  expect((await withDeviceKey(new Browser(node), await deviceKey(), { signup: { name: "f", invite: "made-up" } })).body.reason).toBe("invite unknown");

  expect((await priya.post("invite", { as: String(tomek.body.being), maxUses: 1, lasts: DAY })).status).toBe(403);
});

test("signing in with a key already linked uses no invite", async () => {
  const { node } = await start({ SIGNUPS: "invite" });
  const { digest } = await import("../src/accounts/tokens.ts");
  await node.routes.accounts.store.putInvite(`invite:${digest("seed")}`, { by: null, to: null, expires: Date.now() + DAY, uses: 0, maxUses: 2, grants: [], revoked: false, made: 0 });
  const key = await deviceKey();
  expect((await withDeviceKey(new Browser(node), key, { signup: { name: "a", invite: "seed" } })).body.ok).toBe(true);
  const store = node.routes.accounts.store;
  // The same key again is a sign-in, not a signup, so it uses nothing.
  expect((await withDeviceKey(new Browser(node), key, { signup: { name: "a", invite: "seed" } })).body.ok).toBe(true);
  expect((await store.invite(`invite:${digest("seed")}`))?.uses).toBe(1);
});

test("sessions end at their absolute and idle ends, on sign-out, and everywhere at once", async () => {
  const { node, clock } = await start();
  const key = await deviceKey();
  const a = new Browser(node);
  await withDeviceKey(a, key, { signup: { name: "gloria" } });
  const b = new Browser(node);
  await withDeviceKey(b, key);
  const c = new Browser(node);
  await withDeviceKey(c, key);
  expect((await b.me()).signedIn).toBe(true);

  await b.post("sign-out", {});
  expect((await b.me()).signedIn).toBe(false);
  expect((await a.me()).signedIn).toBe(true);

  const stolen = new Map(c.cookies);
  await a.post("sign-out-everywhere", {});
  expect((await c.me()).signedIn).toBe(false);
  const replay = new Browser(node);
  for (const [k, v] of stolen) replay.cookies.set(k, v);
  expect((await replay.me()).signedIn).toBe(false);

  // Left alone, a session lasts to its absolute end: at AAL1 there's no shorter inactivity timeout.
  const idle = new Browser(node);
  await withDeviceKey(idle, key);
  clock.pass(LIFETIME.session - 1000);
  expect((await idle.me()).signedIn).toBe(true);
  clock.pass(1000);
  expect((await idle.me()).signedIn).toBe(false);

  // Used every day, it still ends at its absolute end.
  const kept = new Browser(node);
  await withDeviceKey(kept, key);
  for (let t = 0; t < LIFETIME.session - DAY; t += DAY) {
    clock.pass(DAY);
    expect((await kept.me()).signedIn).toBe(true);
  }
  clock.pass(DAY);
  expect((await kept.me()).signedIn).toBe(false);

  const forged = new Browser(node);
  forged.cookies.set("as_session", "not-a-session");
  expect((await forged.me()).signedIn).toBe(false);
});

test("linking and unlinking: by the person, only soon after signing in, never the last way in, and unlinking ends its sessions", async () => {
  const { node, clock } = await start();
  const phone = await deviceKey();
  const laptop = await deviceKey();
  const a = new Browser(node);
  await withDeviceKey(a, phone, { signup: { name: "tomek" } });
  expect((await withDeviceKey(a, laptop, { link: true })).body.ok).toBe(true);
  const methods = (await a.me()).methods as { id: string; kind: string }[];
  expect(methods).toHaveLength(2);

  const onLaptop = new Browser(node);
  await withDeviceKey(onLaptop, laptop);
  const laptopMethod = methods[1]?.id ?? "";

  // Someone else's key can't be linked a second time.
  const other = new Browser(node);
  await withDeviceKey(other, await deviceKey(), { signup: { name: "other" } });
  expect((await withDeviceKey(other, laptop, { link: true })).body).toEqual({ ok: false, reason: "that is already linked to an account" });

  clock.pass(LIFETIME.fresh + 1);
  expect((await a.post("unlink", { method: laptopMethod })).status).toBe(403);
  await withDeviceKey(a, phone);
  expect((await a.post("unlink", { method: laptopMethod })).body.ok).toBe(true);
  expect((await onLaptop.me()).signedIn).toBe(false);
  expect((await withDeviceKey(new Browser(node), laptop)).body.ok).toBe(false);

  const last = ((await a.me()).methods as { id: string }[])[0]?.id ?? "";
  expect((await a.post("unlink", { method: last })).body).toEqual({ ok: false, reason: "an account keeps at least one way to sign in" });
});

test("cross-site requests are refused: no Origin, another Origin, or a form post", async () => {
  const { node } = await start();
  const a = new Browser(node);
  await withDeviceKey(a, await deviceKey(), { signup: { name: "x" } });
  expect((await a.post("sign-out-everywhere", {}, { origin: null })).status).toBe(403);
  expect((await a.post("sign-out-everywhere", {}, { origin: "http://evil.test" })).status).toBe(403);
  expect((await a.post("sign-out-everywhere", {}, { type: "text/plain" })).status).toBe(403);
  expect((await a.me()).signedIn).toBe(true);
});

test("the hosted device is used only as a being the session's account holds", async () => {
  const { api } = await import("../src/http.ts");
  const { node } = await start();
  const a = new Browser(node);
  const up = await withDeviceKey(a, await deviceKey(), { signup: { name: "mine" } });
  const being = String(up.body.being);
  const b = new Browser(node);
  const theirs = String((await withDeviceKey(b, await deviceKey(), { signup: { name: "theirs" } })).body.being);
  const answer = api({ devices: new Map(), directory: { entries: [] }, hosted: { device: node.device, mayActAs: node.routes.mayActAs, inviteLink: node.inviteLink, invitesTo: node.invitesTo, revokeInviteTo: node.revokeInviteTo, paused: node.paused } });
  const view = (who: Browser, as: string) =>
    answer(new Request(`http://node.test/api/view?device=${encodeURIComponent(node.device.name)}&as=${encodeURIComponent(as)}&scope=${encodeURIComponent(as)}`, { headers: { cookie: [...who.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } }));
  expect((await view(a, being)).status).toBe(200);
  expect((await view(a, theirs)).status).toBe(403);
  expect((await view(new Browser(node), being)).status).toBe(403);
});

test("a limiter refills over time and forgets the oldest keys past its size", () => {
  const l = memoryLimiter({ burst: 2, every: 1000 }, 2);
  expect([l.take("a", 0), l.take("a", 0), l.take("a", 0)]).toEqual([true, true, false]);
  expect(l.take("a", 1000)).toBe(true);
  l.take("b", 1000);
  l.take("c", 1000);
  expect(l.take("a", 1000)).toBe(true);
});
