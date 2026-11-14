/**
 * A program does what the web UI does, through the same API and the same auth: a demo node over
 * real HTTP, driven by plain `fetch` with no browser, no cookies and no Origin. It sets the node up
 * by the printed setup link, joins by an invite with a key of its own (WebCrypto here, as the page
 * uses in a browser), makes tokens, acts and reads as its being, and changes the node's settings.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { signedText } from "../src/accounts/device-key.ts";
import { serveDemo, type Running } from "../src/server.ts";
import { buildUi } from "../src/ui.ts";
import { UI_API } from "../src/ui-api.ts";

let node: Running;
let base = "";

beforeAll(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  base = `http://localhost:${String(port)}`;
  node = await serveDemo({ port, ui: await buildUi(), env: { PATH: process.env.PATH, ADMIN_SOCKET: `${process.env.XDG_RUNTIME_DIR ?? "/tmp"}/antisocial-parity-${String(port)}.sock` } });
});

afterAll(async () => {
  await node.stop();
});

type Body = Record<string, unknown>;

/** A client that is nothing but HTTP: its token, if it has one, in a header. */
function client(token: string | null = null) {
  const headers = (extra: Record<string, string> = {}) => (token === null ? extra : { ...extra, authorization: `Bearer ${token}` });
  const account = async (path: string, body: object = {}): Promise<{ status: number; body: Body }> => {
    const r = await fetch(`${base}/account/api/${path}`, { method: "POST", headers: headers({ "content-type": "application/json" }), body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Body };
  };
  const q = (as: string, extra: Record<string, string>) => new URLSearchParams({ device: "this node", as, api: String(UI_API.speaks), ...extra }).toString();
  return {
    account,
    act: async (as: string, action: object): Promise<Body> => (await (await fetch(`${base}/api/act?${q(as, {})}`, { method: "POST", headers: headers(), body: JSON.stringify(action) })).json()) as Body,
    view: async (as: string, scope: string, depth = 1): Promise<{ status: number; body: Body }> => {
      const r = await fetch(`${base}/api/view?${q(as, { scope, depth: String(depth) })}`, { headers: headers() });
      return { status: r.status, body: (await r.json()) as Body };
    },
    project: async (as: string, fn: string, args: Record<string, string>): Promise<Body> => (await (await fetch(`${base}/api/project?${q(as, { fn, ...args })}`, { headers: headers() })).json()) as Body,
    attach: async (as: string, scope: string, prop: string, type: string, bytes: Uint8Array): Promise<Body> => (await (await fetch(`${base}/api/attach?${q(as, { scope, prop, type })}`, { method: "POST", headers: headers(), body: new Blob([new Uint8Array(bytes)]) })).json()) as Body,
    blob: (as: string, args: Record<string, string>) => fetch(`${base}/api/blob?${q(as, args)}`, { headers: headers() }),
  };
}

/** Joins with a key made here, by the setup link or an invite; answers the session's token and the being. */
async function join(entry: { setup?: string; invite?: string }, name: string): Promise<{ token: string; being: string }> {
  const anon = client();
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const challenge = String((await anon.account("device-key/challenge")).body.challenge);
  const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(signedText(base, challenge)))).toString("base64url");
  const joined = await anon.account("device-key", { publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey), challenge, signature, signup: { name, ...entry }, bearer: true });
  expect(joined.body.ok).toBe(true);
  return { token: String(joined.body.token), being: String(joined.body.being) };
}

const fragment = (link: string, key: string) => new URL(link).hash.slice(`#${key}=`.length);

/** The node's owner, as the first test sets it up. */
let owner = { token: "", being: "" };

test("set up, join, act and administer the node with nothing but HTTP and tokens", async () => {
  const setup = node.setupLink;
  if (setup == null) throw new Error("the demo node started with an owner");
  owner = await join({ setup: fragment(setup, "setup") }, "owner program");

  // The owner's session makes a token with the node's rights; a token without them can't change settings.
  const ops = await client(owner.token).account("tokens/make", { label: "ops", admin: true });
  expect(ops.body.ok).toBe(true);
  const admin = client(String(ops.body.token));
  expect((await admin.account("node/change", { change: { set: "signups", value: "open" } })).body.ok).toBe(true);
  expect(((await admin.account("node/settings")).body.settings as { signups: { value: string } }).signups.value).toBe("open");
  const listed = (await admin.account("node/members")).body.members as { names: string[]; role: string }[];
  // The demo's announcement program joined before the owner, as a member like any other.
  expect(listed.map((m) => [m.names, m.role])).toEqual([[["announcements"], "member"], [["owner program"], "owner"]]);
  const plain = String((await client(owner.token).account("tokens/make", { label: "plain" })).body.token);
  expect((await client(plain).account("node/settings")).status).toBe(403);

  // An invite made by a program, used by another program.
  const invite = await client(owner.token).account("invite", { as: owner.being });
  expect(invite.body.ok).toBe(true);
  const bot = await join({ invite: String(invite.body.token) }, "a bot");
  const made = await client(bot.token).account("tokens/make", { label: "bot", beings: [bot.being] });
  const me = client(String(made.body.token));

  // Acting and reading as the being, through the same endpoints the UI uses.
  const posts = await me.act(bot.being, { do: "make", kind: "posts", props: {}, readers: ["*"] });
  expect(posts.ok).toBe(true);
  const postsId = String(posts.made);
  expect((await me.act(bot.being, { do: "set", scope: bot.being, prop: "posts", value: postsId })).ok).toBe(true);
  const said = await me.act(bot.being, { do: "make", kind: "message", in: postsId, props: { text: "beep. i am a being like any other" }, readers: [`read@${postsId}`] });
  expect(said.ok).toBe(true);
  expect((await me.act(bot.being, { do: "make", kind: "mark", in: String(said.made), props: { like: 1 }, readers: [`read@${String(said.made)}`] })).ok).toBe(true);
  const follows = await me.act(bot.being, { do: "make", kind: "follows", props: {} });
  expect((await me.act(bot.being, { do: "relate", scope: String(follows.made), rel: "follows", to: postsId })).ok).toBe(true);

  const post = await me.view(bot.being, String(said.made));
  expect(post.status).toBe(200);
  expect((post.body.typed as { text: string }).text).toBe("beep. i am a being like any other");
  expect((post.body.marks as Record<string, Record<string, number>>).like).toEqual({ "1": 1 });
  const items = await me.project(bot.being, "items", { scope: postsId });
  expect(items.ids).toEqual([said.made]);
  const feed = await me.project(bot.being, "feed", { scope: String(follows.made), rel: "follows", n: "10" });
  expect(feed.ids).toEqual([said.made]);

  // The token reaches only its being, and nothing at all without it.
  expect((await me.view(owner.being, owner.being)).status).toBe(403);
  expect((await client().view(bot.being, bot.being)).status).toBe(403);

  // An avatar, as Edit profile uploads one: a profile, its bytes attached, and the view naming them.
  const shown = await me.act(bot.being, { do: "make", kind: "profile", in: bot.being, props: { name: "a bot" }, relations: [{ rel: "presenter", to: bot.being }], readers: [`read@${bot.being}`] });
  expect((await me.act(bot.being, { do: "relate", scope: bot.being, rel: "presents", to: String(shown.made) })).ok).toBe(true);
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(await me.attach(bot.being, String(shown.made), "avatar", "image/png", png)).toEqual({ ok: true });
  expect(await client().attach(bot.being, String(shown.made), "avatar", "image/png", png)).toMatchObject({ ok: false });
  const avatar = ((await me.view(bot.being, bot.being)).body.profile as { avatar: { scope: string; prop: string; blob: string } }).avatar;
  expect(avatar).toMatchObject({ scope: shown.made, prop: "avatar", type: "image/png" });
  const bytes = await me.blob(bot.being, { scope: avatar.scope, prop: avatar.prop, blob: avatar.blob });
  expect(bytes.headers.get("content-type")).toBe("image/png");
  expect(bytes.headers.get("cache-control")).toContain("immutable");
  expect([...new Uint8Array(await bytes.arrayBuffer())]).toEqual([...png]);
});

test("the demo's own devices are the same API to a program as to the page", async () => {
  const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { devices: { device: string; beings: { id: string; name: string }[] }[] };
  const laptop = devices.devices.find((d) => d.beings.length > 0);
  const being = laptop?.beings[0];
  if (laptop === undefined || being === undefined) throw new Error("no demo device holds a being");
  const q = new URLSearchParams({ device: laptop.device, as: being.id, api: String(UI_API.speaks) }).toString();
  const viewed = async () => (await (await fetch(`${base}/api/view?${q}&scope=${encodeURIComponent(being.id)}`)).json()) as { profile: { id: string | null; bio: string } };
  const shown = (await viewed()).profile.id;
  if (shown === null) throw new Error("the demo's being presents no profile");
  const set = (await (await fetch(`${base}/api/act?${q}`, { method: "POST", body: JSON.stringify({ do: "set", scope: shown, prop: "bio", value: "set by a script" }) })).json()) as Body;
  expect(set.ok).toBe(true);
  expect((await viewed()).profile.bio).toBe("set by a script");
});

test("signals and read positions are the same API to a program, with the same credential", async () => {
  // Signups were opened by the first test's admin token.
  const typist = await join({}, "typist");
  const reader = await join({}, "reader");
  const outsider = await join({}, "outsider");
  const q = (as: string, extra: Record<string, string> = {}) => new URLSearchParams({ device: "this node", as, api: String(UI_API.speaks), ...extra }).toString();
  const signal = async (token: string | null, as: string, body: object) => {
    const r = await fetch(`${base}/api/signal?${q(as)}`, { method: "POST", headers: token === null ? {} : { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Body };
  };
  const signals = async (token: string | null, as: string, scopes: string[]) => {
    const r = await fetch(`${base}/api/signals?${q(as, { scopes: scopes.join(",") })}`, { headers: token === null ? {} : { authorization: `Bearer ${token}` } });
    return { status: r.status, body: (await r.json()) as { signals?: Record<string, { by: string; payload: Body }[]> } };
  };

  const chat = await client(typist.token).act(typist.being, { do: "make", kind: "place.chat", props: { name: "" }, readers: [reader.being], writers: [typist.being, reader.being] });
  expect(chat.ok).toBe(true);
  const chatId = String(chat.made);
  expect((await signal(typist.token, typist.being, { scope: chatId, payload: { typing: true } })).body.ok).toBe(true);
  expect((await signals(reader.token, reader.being, [chatId])).body.signals?.[chatId]?.map((s) => [s.by, s.payload])).toEqual([[typist.being, { typing: true }]]);
  expect((await signals(outsider.token, outsider.being, [chatId])).body.signals?.[chatId]).toEqual([]);
  // Nothing without a credential, and nothing as a being the credential doesn't hold.
  expect((await signal(null, typist.being, { scope: chatId, payload: { typing: true } })).status).toBe(403);
  expect((await signals(null, reader.being, [chatId])).status).toBe(403);
  expect((await signals(typist.token, reader.being, [chatId])).status).toBe(403);

  // Read state: what the reader hasn't read, then their position kept by generic actions, read back by the same projection.
  const said = await client(typist.token).act(typist.being, { do: "make", kind: "message", in: chatId, props: { text: "are you there" }, readers: [`read@${chatId}`] });
  expect(said.ok).toBe(true);
  const me = client(reader.token);
  const unread = async () => ((await me.project(reader.being, "unreads", { scopes: JSON.stringify([chatId]) })).unreads as Record<string, { unread: number; newest: { item: string; at: number } | null }>)[chatId];
  expect((await unread())?.unread).toBe(1);
  const prefs = String((await me.act(reader.being, { do: "make", kind: "prefs", props: {} })).made);
  expect((await me.act(reader.being, { do: "set", scope: reader.being, prop: "prefs", value: prefs })).ok).toBe(true);
  const reads = String((await me.act(reader.being, { do: "make", kind: "reads", props: {} })).made);
  expect((await me.act(reader.being, { do: "set", scope: prefs, prop: "settings", value: { reads } })).ok).toBe(true);
  expect((await me.act(reader.being, { do: "set", scope: reads, prop: chatId, value: (await unread())?.newest ?? null })).ok).toBe(true);
  expect((await unread())?.unread).toBe(0);
  // The position is private: another being can't read the thing it's kept in.
  expect((await client(typist.token).view(typist.being, reads)).body.held).toBe(false);
});

test("a space's invites are listed, paused and revoked by its admin's program, as the page does it", async () => {
  const me = client(owner.token);
  const q = (extra: Record<string, string> = {}) => new URLSearchParams({ device: "this node", as: owner.being, api: String(UI_API.speaks), ...extra }).toString();
  const auth = { authorization: `Bearer ${owner.token}` };
  const server = await me.act(owner.being, { do: "make", kind: "place.server", props: { name: "bots welcome" }, readers: [], writers: [] });
  expect(server.ok).toBe(true);
  const scope = String(server.made);
  const invite = (await (await fetch(`${base}/api/invite?${q()}`, { method: "POST", headers: auth, body: JSON.stringify({ scope }) })).json()) as Body;
  expect(invite.ok).toBe(true);
  const list = async (headers: Record<string, string> = auth) => {
    const r = await fetch(`${base}/api/invites?${q({ scope })}`, { headers });
    return { status: r.status, body: (await r.json()) as { invites?: { id: string; by: { id: string } | null; uses: number; maxUses: number; state: string }[]; paused?: number | null } };
  };
  const listed = await list();
  expect(listed.status).toBe(200);
  expect(listed.body.invites?.map((i) => [i.by?.id, i.uses, i.maxUses, i.state])).toEqual([[owner.being, 0, 1, "live"]]);
  expect(listed.body.paused).toBeNull();
  expect((await list({})).status).toBe(403);

  // Paused: the node makes none and takes none until the time the space's prop names.
  expect((await me.act(owner.being, { do: "set", scope, prop: "invitesPaused", value: Date.now() + 3_600_000 })).ok).toBe(true);
  expect(typeof (await list()).body.paused).toBe("number");
  expect(((await (await fetch(`${base}/api/invite?${q()}`, { method: "POST", headers: auth, body: JSON.stringify({ scope }) })).json()) as Body).reason).toContain("paused");
  const token = fragment(String(invite.link), "invite");
  const anon = client();
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const challenge = String((await anon.account("device-key/challenge")).body.challenge);
  const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(signedText(base, challenge)))).toString("base64url");
  const refused = await anon.account("device-key", { publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey), challenge, signature, signup: { name: "too early", invite: token }, bearer: true });
  expect(String(refused.body.reason)).toContain("paused");
  expect((await me.act(owner.being, { do: "set", scope, prop: "invitesPaused", value: null })).ok).toBe(true);
  expect((await list()).body.paused).toBeNull();

  // Revoked by id, only an invite to this space.
  const id = listed.body.invites?.[0]?.id ?? "";
  const revoke = async (body: object) => (await (await fetch(`${base}/api/invites/revoke?${q()}`, { method: "POST", headers: auth, body: JSON.stringify(body) })).json()) as Body;
  expect((await revoke({ scope: owner.being, id })).ok).toBe(false);
  expect((await revoke({ scope, id })).ok).toBe(true);
  expect((await list()).body.invites?.map((i) => i.state)).toEqual(["revoked"]);
});
