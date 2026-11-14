/**
 * The node's settings over the account API (DECISIONS-PROVISIONAL Round 16): who may read and change
 * them, the operator's environment winning and read-only, secrets never sent back, changes taking
 * effect on the next request, and a sign-in link that can't be sent saying why.
 */
import { afterEach, expect, test } from "bun:test";
import { Browser, deviceKey, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";

let running: TestNode | null = null;

afterEach(async () => {
  await running?.stop();
  running = null;
});

/** A node with an owner (made by its setup link) and a member who joined by the owner's invite. */
async function withOwner(env: Record<string, string | undefined> = {}): Promise<{ n: TestNode; owner: Browser; member: Browser; memberAccount: string }> {
  running = await testNode({ SIGNUPS: undefined, ...env });
  const n = running;
  const owner = new Browser(n.node);
  const setup = new URLSearchParams(new URL((await n.node.setupLink()) ?? "").hash.slice(1)).get("setup");
  expect((await withDeviceKey(owner, await deviceKey(), { signup: { name: "owner", setup } })).body.ok).toBe(true);
  const me = await owner.me();
  const invite = await owner.post("invite", { as: (me.beings as string[])[0], maxUses: 1 });
  const member = new Browser(n.node);
  const token = String(invite.body.token);
  expect((await withDeviceKey(member, await deviceKey(), { signup: { name: "member", invite: token } })).body.ok).toBe(true);
  const members = (await owner.post("node/members", {})).body.members as { id: string; names: string[] }[];
  return { n, owner, member, memberAccount: members.find((m) => m.names.includes("member"))?.id ?? "" };
}

test("only the owner and admins read or change the node's settings; only the owner makes admins", async () => {
  const { owner, member, memberAccount } = await withOwner();
  const stranger = new Browser(running?.node ?? (await testNode()).node);
  expect((await stranger.post("node/settings", {})).status).toBe(401);
  expect((await member.post("node/settings", {})).body).toEqual({ ok: false, reason: "only the node's owner and admins can change its settings" });
  expect((await member.post("node/admin", { account: memberAccount, admin: true })).status).toBe(403);
  expect((await owner.post("node/admin", { account: memberAccount, admin: true })).body.ok).toBe(true);
  expect((await member.me()).admin).toBe(true);
  expect((await member.post("node/settings", {})).body.ok).toBe(true);
  expect((await member.post("node/admin", { account: memberAccount, admin: false })).status).toBe(403);
});

test("a change takes effect on the next request, without a restart", async () => {
  const { owner } = await withOwner();
  const b = new Browser(running?.node ?? (await testNode()).node);
  expect((await withDeviceKey(b, await deviceKey(), { signup: { name: "stranger" } })).body.ok).toBe(false);
  expect((await owner.post("node/change", { change: { set: "signups", value: "open" } })).body.ok).toBe(true);
  expect((await b.me()).signups).toBe("open");
  expect((await withDeviceKey(b, await deviceKey(), { signup: { name: "stranger" } })).body.ok).toBe(true);
  expect((await owner.post("node/change", { change: { set: "invites", value: "owner" } })).body.ok).toBe(true);
  expect((await b.me()).mayInvite).toBe(false);
});

test("what the operator set in the environment is shown as theirs and can't be changed", async () => {
  const { owner } = await withOwner({ SIGNUPS: "invite", SMTP: "127.0.0.1:2525", SMTP_PASSWORD: "hunter2" });
  const s = (await owner.post("node/settings", {})).body.settings as { signups: { value: string; env: string | null }; smtp: { host: { value: string; env: string | null }; password: { value: boolean; env: string | null } } };
  expect(s.signups).toEqual({ value: "invite", env: "SIGNUPS" });
  expect(s.smtp.host).toEqual({ value: "127.0.0.1", env: "SMTP" });
  expect(s.smtp.password).toEqual({ value: true, env: "SMTP_PASSWORD" });
  expect((await owner.post("node/change", { change: { set: "signups", value: "open" } })).body).toEqual({ ok: false, reason: "Who may sign up is set by the operator (SIGNUPS)." });
  expect((await owner.post("node/change", { change: { set: "smtp", value: { host: "elsewhere" } } })).body.ok).toBe(false);
  expect((await owner.post("node/change", { change: { set: "smtp", value: { from: "hi@example.test" } } })).body.ok).toBe(true);
});

test("secrets are never sent back: an SMTP password, a provider's secret, an app's secret after it's made", async () => {
  const { owner } = await withOwner();
  expect((await owner.post("node/change", { change: { set: "smtp", value: { host: "127.0.0.1", port: 2525, tls: "none", user: "u", password: "s3cret-password" } } })).body.ok).toBe(true);
  expect((await owner.post("node/change", { change: { set: "provider", value: { id: "dex", name: "Dex", issuer: "http://127.0.0.1:5556/dex", clientId: "c", clientSecret: "s3cret-provider", scopes: ["openid"] } } })).body.ok).toBe(true);
  const app = await owner.post("node/change", { change: { add: "client", value: { name: "An app", redirectUris: ["https://app.example/cb"], confidential: true } } });
  expect(typeof app.body.secret).toBe("string");
  const text = JSON.stringify((await owner.post("node/settings", {})).body);
  for (const secret of ["s3cret-password", "s3cret-provider", String(app.body.secret)]) expect(text).not.toContain(secret);
  // A password left out keeps the one saved.
  expect((await owner.post("node/change", { change: { set: "smtp", value: { user: "v" } } })).body.ok).toBe(true);
  expect(JSON.stringify((await owner.post("node/settings", {})).body)).toContain('"password":{"value":true');
});

test("a sign-in link that can't be sent says why, and where an admin fixes it", async () => {
  const { owner } = await withOwner();
  const b = new Browser(running?.node ?? (await testNode()).node);
  const unset = await b.post("magic/request", { address: "someone@example.test" });
  expect(unset.status).toBe(503);
  expect(unset.body).toEqual({ ok: false, reason: "The link couldn't be sent. This node has no mail server set up, so it can't send email.", fix: "email" });
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = free.port ?? 1;
  await free.stop(true);
  expect((await owner.post("node/change", { change: { set: "smtp", value: { host: "127.0.0.1", port, tls: "none" } } })).body.ok).toBe(true);
  const refused = await b.post("magic/request", { address: "someone-else@example.test" });
  expect(String(refused.body.reason)).toContain(`Nothing is taking mail at 127.0.0.1:${String(port)}`);
  const test = await owner.post("node/smtp/test", { to: "owner@example.test" });
  expect(test.body.ok).toBe(false);
  expect(String(test.body.reason)).toContain("Nothing is taking mail");
});

test("admins list and revoke any invite to the node", async () => {
  const { owner, member } = await withOwner();
  const me = await member.me();
  const made = await member.post("invite", { as: (me.beings as string[])[0], maxUses: 2 });
  const list = (await owner.post("node/invites", {})).body.invites as { id: string; by: string | null; state: string; uses: number }[];
  const theirs = list.find((i) => i.by === "member");
  expect(theirs?.state).toBe("live");
  expect((await owner.post("node/invite/revoke", { id: theirs?.id ?? "" })).body.ok).toBe(true);
  expect((await owner.post("invite/about", { token: String(made.body.token) })).body.live).toBe(false);
  expect((await member.post("node/invite/revoke", { id: theirs?.id ?? "" })).status).toBe(403);
});
