/**
 * Signing in with another provider, against Dex (from the flake's dev shell) run on a free local
 * port with a static client and one password user. The browser's part (following redirects, the
 * login form) is done with fetch.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { Browser, ORIGIN, deviceKey, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";

let dex: Subprocess | null = null;
let dir = "";
let issuer = "";

/** Dex's documented example hash of "password". */
const PASSWORD_HASH = "$2a$10$2b2cU8CPhOTaGrs1HRQuAueS7JTT5ZHsHSzYiFPm1leZck7Mc8T4W";

function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port ?? 0;
  void s.stop(true);
  return p;
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "dex-"));
  const port = freePort();
  issuer = `http://127.0.0.1:${String(port)}/dex`;
  const config = `issuer: ${issuer}
storage:
  type: memory
web:
  http: 127.0.0.1:${String(port)}
oauth2:
  skipApprovalScreen: true
enablePasswordDB: true
staticPasswords:
  - email: "wren@example.test"
    hash: "${PASSWORD_HASH}"
    username: "wren"
    userID: "08a8684b-db88-4b73-90a9-3cd1661f5466"
staticClients:
  - id: antisocial
    secret: dex-test-secret
    name: antisocial
    redirectURIs:
      - "${ORIGIN}/account/oidc/callback/dex"
`;
  await Bun.write(join(dir, "config.yaml"), config);
  dex = Bun.spawn(["dex", "serve", join(dir, "config.yaml")], { stdout: "ignore", stderr: "pipe" });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${issuer}/.well-known/openid-configuration`)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(100);
  }
  throw new Error("dex didn't start");
});

afterAll(async () => {
  dex?.kill();
  await dex?.exited;
  await rm(dir, { recursive: true, force: true });
});

async function node(): Promise<TestNode> {
  return testNode({ OIDC_PROVIDERS: JSON.stringify([{ id: "dex", name: "Dex", issuer, clientId: "antisocial", clientSecret: "dex-test-secret", scopes: ["openid", "email"], insecure: true }]) });
}

/** The user agent at Dex: follow its redirects, fill its login form, and answer where it sends us back. */
async function atDex(start: string, password = "password"): Promise<URL> {
  let url = start;
  const jar = new Map<string, string>();
  for (let i = 0; i < 10; i++) {
    const r = await fetch(url, { redirect: "manual", headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
    for (const c of r.headers.getSetCookie()) {
      const [pair = ""] = c.split(";");
      const [k = "", ...v] = pair.split("=");
      jar.set(k, v.join("="));
    }
    const location = r.headers.get("location");
    if (location !== null) {
      const next = new URL(location, url);
      if (next.origin === ORIGIN) return next;
      url = next.href;
      continue;
    }
    const html = await r.text();
    if (!html.includes('name="password"')) throw new Error(`dex showed no login form at ${url}`);
    const posted = await fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ login: "wren@example.test", password }), headers: { "content-type": "application/x-www-form-urlencoded" } });
    const back = posted.headers.get("location");
    if (back === null) throw new Error("dex refused the login");
    url = new URL(back, url).href;
  }
  throw new Error("too many redirects at dex");
}

async function begin(b: Browser, query = ""): Promise<URL> {
  const r = await b.request(`/account/oidc/start/dex${query}`);
  expect(r.status).toBe(302);
  const to = new URL(r.headers.get("location") ?? "");
  expect(to.searchParams.get("code_challenge_method")).toBe("S256");
  expect(to.searchParams.get("state")?.length).toBeGreaterThan(20);
  expect(to.searchParams.get("nonce")?.length).toBeGreaterThan(20);
  return atDex(to.href);
}

const back = (b: Browser, url: URL) => b.request(url.pathname + url.search);

test("sign up and sign in with an OIDC provider, PKCE always on", async () => {
  const n = await node();
  try {
    const b = new Browser(n.node);
    const r = await back(b, await begin(b, "?name=wren"));
    expect(r.headers.get("location")).toBe("/account#signed-in");
    const me = await b.me();
    expect(me.methods).toEqual([expect.objectContaining({ kind: "oidc", issuer })]);
    expect(JSON.stringify(me)).not.toContain("wren@example.test");

    const again = new Browser(n.node);
    await back(again, await begin(again));
    expect(((await again.me()).beings as string[])[0]).toBe((me.beings as string[])[0]);
  } finally {
    await n.stop();
  }
});

test("an unknown provider account with no name to sign up with is refused, and makes no account", async () => {
  const n = await node();
  try {
    const b = new Browser(n.node);
    const r = await back(b, await begin(b));
    expect(r.headers.get("location")).toContain("#error=");
    expect((await b.me()).signedIn).toBe(false);
  } finally {
    await n.stop();
  }
});

test("the callback is refused when replayed, in another browser, with a wrong state, or with a tampered code", async () => {
  const n = await node();
  try {
    const b = new Browser(n.node);
    const callback = await begin(b, "?name=wren");
    const flow = b.cookies.get("as_flow") ?? "";

    const elsewhere = new Browser(n.node);
    expect((await back(elsewhere, callback)).headers.get("location")).toContain("another%20browser");
    // That attempt spent the flow, so the right browser can't finish it either.
    expect((await back(b, callback)).headers.get("location")).toContain("unknown%2C%20used%20or%20expired");

    const b2 = new Browser(n.node);
    const ok = await begin(b2, "?name=wren");
    const wrongState = new URL(ok);
    wrongState.searchParams.set("state", "made-up");
    expect((await back(b2, wrongState)).headers.get("location")).toContain("#error=");
    expect((await b2.me()).signedIn).toBe(false);

    const b3 = new Browser(n.node);
    const good = await begin(b3, "?name=wren");
    const tampered = new URL(good);
    tampered.searchParams.set("code", `${tampered.searchParams.get("code") ?? ""}x`);
    expect((await back(b3, tampered)).headers.get("location")).toContain("#error=");
    expect((await b3.me()).signedIn).toBe(false);

    const b4 = new Browser(n.node);
    const fine = await begin(b4, "?name=wren");
    expect((await back(b4, fine)).headers.get("location")).toBe("/account#signed-in");
    const replayer = new Browser(n.node);
    replayer.cookies.set("as_flow", flow);
    expect((await back(replayer, fine)).headers.get("location")).toContain("#error=");
  } finally {
    await n.stop();
  }
});

test("an expired flow is refused", async () => {
  const n = await node();
  try {
    const b = new Browser(n.node);
    const callback = await begin(b, "?name=wren");
    n.clock.pass(10 * 60 * 1000 + 1);
    expect((await back(b, callback)).headers.get("location")).toContain("#error=");
  } finally {
    await n.stop();
  }
});

test("a provider account links to an existing account, and the same provider account can't be linked to two", async () => {
  const n = await node();
  try {
    const b = new Browser(n.node);
    await withDeviceKey(b, await deviceKey(), { signup: { name: "priya" } });
    expect((await back(b, await begin(b, "?link=1"))).headers.get("location")).toBe("/account#linked");
    expect(((await b.me()).methods as { kind: string }[]).map((m) => m.kind)).toEqual(["device-key", "oidc"]);

    const other = new Browser(n.node);
    await withDeviceKey(other, await deviceKey(), { signup: { name: "other" } });
    expect((await back(other, await begin(other, "?link=1"))).headers.get("location")).toContain("already%20linked");
  } finally {
    await n.stop();
  }
});
