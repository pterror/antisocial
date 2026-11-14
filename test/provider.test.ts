/**
 * The node as an OpenID Provider. Node B is served over HTTP on a free local port; node A signs in
 * with it through the same OIDC client (oauth4webapi) it uses for any provider. The failure paths
 * talk to B's endpoints directly.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { Server } from "bun";
import { CODE_MS } from "../src/accounts/provider.ts";
import { Browser, deviceKey, ORIGIN, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";

const S256 = async (v: string) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))).toString("base64url");

let b: TestNode;
let a: TestNode;
let server: Server<undefined>;
let issuer = "";

const APP_REDIRECT = "http://app.test/callback";

beforeEach(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  issuer = `http://localhost:${String(port)}`;
  b = await testNode(
    {
      OIDC_CLIENTS: JSON.stringify([
        { id: "node-a", name: "Node A", secret: "a-secret", redirectUris: [`${ORIGIN}/account/oidc/callback/node-b`] },
        { id: "app", name: "Some app", redirectUris: [APP_REDIRECT] },
      ]),
    },
    issuer,
  );
  server = Bun.serve({ port, fetch: async (req, s) => (await b.node.routes.answer(req, s.requestIP(req)?.address ?? "")) ?? new Response("not found", { status: 404 }) });
  a = await testNode({ OIDC_PROVIDERS: JSON.stringify([{ id: "node-b", name: "Node B", issuer, clientId: "node-a", clientSecret: "a-secret", insecure: true }]) });
});

afterEach(async () => {
  await server.stop(true);
  await a.stop();
  await b.stop();
});

async function signedInAtB(): Promise<Browser> {
  const at = new Browser(b.node, "10.2.2.2", issuer);
  expect((await withDeviceKey(at, await deviceKey(), { signup: { name: "wren" } }, issuer)).body.ok).toBe(true);
  return at;
}

/** Consents at B to an authorization URL; answers where B sends the browser. */
async function consent(at: Browser, authorize: string, decision = "allow"): Promise<URL> {
  const u = new URL(authorize);
  const shown = await at.request(u.pathname + u.search);
  expect(shown.status).toBe(200);
  expect(shown.headers.get("x-frame-options")).toBe("DENY");
  const r = await at.request(u.pathname + u.search, { method: "POST", body: new URLSearchParams({ decision }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  return new URL(r.headers.get("location") ?? "");
}

test("another node signs in with this one: discovery, PKCE, ID token, pairwise subject", async () => {
  const atB = await signedInAtB();
  const atA = new Browser(a.node);
  const start = await atA.request("/account/oidc/start/node-b?name=wren");
  const back = await consent(atB, start.headers.get("location") ?? "");
  expect(back.searchParams.get("iss")).toBe(issuer);
  const done = await atA.request(back.pathname + back.search);
  expect(done.headers.get("location")).toBe("/account#signed-in");
  expect((await atA.me()).methods).toEqual([expect.objectContaining({ kind: "oidc", issuer })]);

  const again = new Browser(a.node);
  const s2 = await again.request("/account/oidc/start/node-b");
  const b2 = await consent(atB, s2.headers.get("location") ?? "");
  await again.request(b2.pathname + b2.search);
  expect((await again.me()).beings).toEqual((await atA.me()).beings);
});

async function code(at: Browser, o: { verifier?: string; method?: string; redirect?: string; client?: string } = {}): Promise<URL> {
  const verifier = o.verifier ?? "v".repeat(43);
  const q = new URLSearchParams({ response_type: "code", client_id: o.client ?? "app", redirect_uri: o.redirect ?? APP_REDIRECT, scope: "openid", state: "s1", nonce: "n1", code_challenge: await S256(verifier), code_challenge_method: o.method ?? "S256" });
  return consent(at, `${issuer}/oauth/authorize?${q.toString()}`);
}

const token = (form: Record<string, string>, auth?: string) =>
  fetch(`${issuer}/oauth/token`, { method: "POST", body: new URLSearchParams(form), headers: { "content-type": "application/x-www-form-urlencoded", ...(auth === undefined ? {} : { authorization: auth }) } });

const exchange = (c: string, verifier = "v".repeat(43)) => token({ grant_type: "authorization_code", code: c, redirect_uri: APP_REDIRECT, client_id: "app", code_verifier: verifier });

const userinfo = (access: string) => fetch(`${issuer}/oauth/userinfo`, { headers: { authorization: `Bearer ${access}` } });

test("authorization requests: PKCE S256 required, redirect URIs exact, unknown clients never redirected to", async () => {
  const at = await signedInAtB();
  const ask = (q: Record<string, string>) => at.request(`/oauth/authorize?${new URLSearchParams(q).toString()}`);
  const base = { response_type: "code", client_id: "app", redirect_uri: APP_REDIRECT, scope: "openid", state: "s" };
  const noPkce = await ask(base);
  expect(new URL(noPkce.headers.get("location") ?? "").searchParams.get("error")).toBe("invalid_request");
  const plain = await ask({ ...base, code_challenge: "x".repeat(43), code_challenge_method: "plain" });
  expect(new URL(plain.headers.get("location") ?? "").searchParams.get("error")).toBe("invalid_request");
  const otherRedirect = await ask({ ...base, redirect_uri: "http://evil.test/callback", code_challenge: "x".repeat(43), code_challenge_method: "S256" });
  expect(otherRedirect.status).toBe(400);
  expect(otherRedirect.headers.get("location")).toBeNull();
  const unknown = await ask({ ...base, client_id: "nobody" });
  expect(unknown.status).toBe(400);

  const signedOut = new Browser(b.node, "10.3.3.3", issuer);
  const toSignIn = await signedOut.request(`/oauth/authorize?${new URLSearchParams({ ...base, code_challenge: "x".repeat(43), code_challenge_method: "S256" }).toString()}`);
  expect(toSignIn.headers.get("location")).toStartWith(`${issuer}/account?next=`);

  const u = new URL(`${issuer}/oauth/authorize?${new URLSearchParams({ ...base, code_challenge: await S256("v".repeat(43)), code_challenge_method: "S256" }).toString()}`);
  const crossSite = await at.request(u.pathname + u.search, { method: "POST", body: new URLSearchParams({ decision: "allow" }), headers: { "content-type": "application/x-www-form-urlencoded" }, origin: "http://evil.test" });
  expect(crossSite.status).toBe(403);
  expect(new URL(await consent(at, u.href, "deny")).searchParams.get("error")).toBe("access_denied");
});

test("tokens: wrong verifier, another client, wrong secret, expiry, and a replayed code revoking what it gave", async () => {
  const at = await signedInAtB();
  const c1 = (await code(at)).searchParams.get("code") ?? "";
  expect(((await (await exchange(c1, "w".repeat(43))).json()) as { error: string }).error).toBe("invalid_grant");

  const c2 = (await code(at)).searchParams.get("code") ?? "";
  const good = await exchange(c2);
  expect(good.status).toBe(200);
  const t = (await good.json()) as { access_token: string; id_token: string };
  expect(t.id_token.split(".")).toHaveLength(3);
  expect((await userinfo(t.access_token)).status).toBe(200);
  const replay = await exchange(c2);
  expect(((await replay.json()) as { error: string }).error).toBe("invalid_grant");
  expect((await userinfo(t.access_token)).status).toBe(401);

  const c3 = (await code(at, { client: "node-a", redirect: `${ORIGIN}/account/oidc/callback/node-b` })).searchParams.get("code") ?? "";
  const wrongSecret = await token({ grant_type: "authorization_code", code: c3, redirect_uri: `${ORIGIN}/account/oidc/callback/node-b`, code_verifier: "v".repeat(43) }, `Basic ${btoa("node-a:wrong")}`);
  expect(wrongSecret.status).toBe(401);
  const c4 = (await code(at)).searchParams.get("code") ?? "";
  expect(((await (await token({ grant_type: "authorization_code", code: c4, redirect_uri: APP_REDIRECT, code_verifier: "v".repeat(43) }, `Basic ${btoa("node-a:a-secret")}`)).json()) as { error: string }).error).toBe("invalid_grant");

  const c5 = (await code(at)).searchParams.get("code") ?? "";
  b.clock.pass(CODE_MS);
  expect(((await (await exchange(c5)).json()) as { error: string }).error).toBe("invalid_grant");
});

test("access tokens end when revoked, at their expiry, and when the account signs out everywhere", async () => {
  const at = await signedInAtB();
  const fresh = async () => ((await (await exchange((await code(at)).searchParams.get("code") ?? "")).json()) as { access_token: string }).access_token;

  const t1 = await fresh();
  await fetch(`${issuer}/oauth/revoke`, { method: "POST", body: new URLSearchParams({ token: t1, client_id: "app" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  expect((await userinfo(t1)).status).toBe(401);

  const t2 = await fresh();
  b.clock.pass(10 * 60 * 1000);
  expect((await userinfo(t2)).status).toBe(401);

  const again = new Browser(b.node, "10.2.2.3", issuer);
  const key = await deviceKey();
  await withDeviceKey(again, key, { signup: { name: "x" } }, issuer);
  const t3 = ((await (await exchange((await code(again)).searchParams.get("code") ?? "")).json()) as { access_token: string }).access_token;
  expect((await userinfo(t3)).status).toBe(200);
  await again.post("sign-out-everywhere", {});
  expect((await userinfo(t3)).status).toBe(401);
  expect((await userinfo("made-up")).status).toBe(401);
});

test("two apps get different subjects for the same person", async () => {
  const at = await signedInAtB();
  const sub = (id: string) => JSON.parse(Buffer.from(id.split(".")[1] ?? "", "base64url").toString()) as { sub: string; aud: string; nonce: string };
  const c1 = (await code(at)).searchParams.get("code") ?? "";
  const forApp = sub(((await (await exchange(c1)).json()) as { id_token: string }).id_token);
  expect(forApp.nonce).toBe("n1");
  const c2 = (await code(at, { client: "node-a", redirect: `${ORIGIN}/account/oidc/callback/node-b` })).searchParams.get("code") ?? "";
  const forA = sub(((await (await token({ grant_type: "authorization_code", code: c2, redirect_uri: `${ORIGIN}/account/oidc/callback/node-b`, code_verifier: "v".repeat(43) }, `Basic ${btoa("node-a:a-secret")}`)).json()) as { id_token: string }).id_token);
  expect(forA.aud).toBe("node-a");
  expect(forA.sub).not.toBe(forApp.sub);
});
