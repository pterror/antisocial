/**
 * Linking by hand, for every pair of methods: signed in by one, the person proves another, and that
 * other alone then signs in to the same account. And an email a provider reports never links or
 * finds an account by itself. Against Dex (several password users, each reporting a verified
 * email) and mailpit, both from the dev shell, and a software passkey.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { Browser, ORIGIN, deviceKey, testNode, withDeviceKey, type TestNode } from "./accounts-helpers.ts";
import { SoftPasskey } from "./soft-passkey.ts";

const USERS = 14;
/** Dex's documented example hash of "password". */
const PASSWORD_HASH = "$2a$10$2b2cU8CPhOTaGrs1HRQuAueS7JTT5ZHsHSzYiFPm1leZck7Mc8T4W";

let dex: Subprocess | null = null;
let mailpit: Subprocess | null = null;
let dir = "";
let issuer = "";
let mailWeb = "";
let n: TestNode;

function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port ?? 0;
  void s.stop(true);
  return p;
}

async function up(url: string, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(100);
  }
  throw new Error(`${what} didn't start`);
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "dex-"));
  const port = freePort();
  issuer = `http://127.0.0.1:${String(port)}/dex`;
  const users = Array.from({ length: USERS }, (_, i) => `  - email: "u${String(i)}@example.test"\n    hash: "${PASSWORD_HASH}"\n    username: "u${String(i)}"\n    userID: "00000000-0000-4000-8000-${String(i).padStart(12, "0")}"`).join("\n");
  await Bun.write(
    join(dir, "config.yaml"),
    `issuer: ${issuer}\nstorage:\n  type: memory\nweb:\n  http: 127.0.0.1:${String(port)}\noauth2:\n  skipApprovalScreen: true\nenablePasswordDB: true\nstaticPasswords:\n${users}\nstaticClients:\n  - id: antisocial\n    secret: dex-test-secret\n    name: antisocial\n    redirectURIs:\n      - "${ORIGIN}/account/oidc/callback/dex"\n`,
  );
  dex = Bun.spawn(["dex", "serve", join(dir, "config.yaml")], { stdout: "ignore", stderr: "ignore" });
  const sp = freePort();
  const wp = freePort();
  mailWeb = `http://127.0.0.1:${String(wp)}`;
  mailpit = Bun.spawn(["mailpit", "--smtp", `127.0.0.1:${String(sp)}`, "--listen", `127.0.0.1:${String(wp)}`, "--database", ""], { stdout: "ignore", stderr: "ignore" });
  await up(`${issuer}/.well-known/openid-configuration`, "dex");
  await up(`${mailWeb}/api/v1/messages`, "mailpit");
  n = await testNode({
    SMTP: `127.0.0.1:${String(sp)}`,
    OIDC_PROVIDERS: JSON.stringify([{ id: "dex", name: "Dex", issuer, clientId: "antisocial", clientSecret: "dex-test-secret", scopes: ["openid", "email"], insecure: true }]),
  });
});

afterAll(async () => {
  await n.stop();
  dex?.kill();
  mailpit?.kill();
  await Promise.all([dex?.exited, mailpit?.exited]);
  await rm(dir, { recursive: true, force: true });
});

// --- Each method, as a browser does it --------------------------------------------------------

async function atDex(start: string, user: number): Promise<URL> {
  let url = start;
  for (let i = 0; i < 10; i++) {
    const r = await fetch(url, { redirect: "manual" });
    const location = r.headers.get("location");
    if (location !== null) {
      const next = new URL(location, url);
      if (next.origin === ORIGIN) return next;
      url = next.href;
      continue;
    }
    const posted = await fetch(url, { method: "POST", redirect: "manual", body: new URLSearchParams({ login: `u${String(user)}@example.test`, password: "password" }), headers: { "content-type": "application/x-www-form-urlencoded" } });
    const back = posted.headers.get("location");
    if (back === null) throw new Error("dex refused the login");
    url = new URL(back, url).href;
  }
  throw new Error("too many redirects at dex");
}

async function viaDex(b: Browser, user: number, query = ""): Promise<string> {
  const start = await b.request(`/account/oidc/start/dex${query}`);
  const back = await atDex(start.headers.get("location") ?? "", user);
  return (await b.request(back.pathname + back.search)).headers.get("location") ?? "";
}

async function mailedToken(address: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const list = (await (await fetch(`${mailWeb}/api/v1/messages`)).json()) as { messages: { ID: string; To: { Address: string }[] }[] };
    const m = list.messages.find((x) => x.To.some((t) => t.Address === address));
    if (m) {
      const text = ((await (await fetch(`${mailWeb}/api/v1/message/${m.ID}`)).json()) as { Text: string }).Text;
      await fetch(`${mailWeb}/api/v1/messages`, { method: "DELETE", body: JSON.stringify({ IDs: [m.ID] }), headers: { "content-type": "application/json" } });
      const token = /\/account\/magic#([\w-]+)/.exec(text)?.[1];
      if (token !== undefined) return token;
    }
    await Bun.sleep(50);
  }
  throw new Error(`no mail for ${address}`);
}

type Way = "passkey" | "device-key" | "email" | "oidc" | "recovery";
const WAYS: Way[] = ["passkey", "device-key", "email", "oidc", "recovery"];

/** One person's proof of one method: made fresh for each, so no two accounts share it. */
interface Proof {
  way: Way;
  passkey: SoftPasskey;
  key: Awaited<ReturnType<typeof deviceKey>>;
  address: string;
  user: number;
  codes: string[];
}

let nextUser = 0;
let nextAddress = 0;
async function proof(way: Way): Promise<Proof> {
  return { way, passkey: await SoftPasskey.make(ORIGIN), key: await deviceKey(), address: `p${String(nextAddress++)}@example.test`, user: way === "oidc" ? nextUser++ : -1, codes: [] };
}

/** Signs up by `p`, or links it when `link`; answers whether the node said yes. */
async function enrol(b: Browser, p: Proof, link: boolean): Promise<boolean> {
  const signup = link ? {} : { signup: { name: `by ${p.way}` } };
  const linking = link ? { link: true } : {};
  switch (p.way) {
    case "passkey": {
      const options = (await b.post("passkey/register-options", {})).body as unknown as PublicKeyCredentialCreationOptionsJSON;
      return (await b.post("passkey/register", { response: await p.passkey.register(options), ...linking, ...signup })).body.ok === true;
    }
    case "device-key":
      return (await withDeviceKey(b, p.key, { ...linking, ...signup })).body.ok === true;
    case "email": {
      await b.post("magic/request", { address: p.address, ...linking });
      return (await b.post("magic/use", { token: await mailedToken(p.address), ...signup })).body.ok === true;
    }
    case "oidc":
      return (await viaDex(b, p.user, link ? "?link=1" : `?name=${encodeURIComponent(`by ${p.way}`)}`)) === (link ? "/account#linked" : "/account#signed-in");
    case "recovery": {
      if (!link) throw new Error("recovery codes are made for an account, not signed up with");
      const r = await b.post("recovery/codes", {});
      p.codes = r.body.codes as string[];
      return r.body.ok === true;
    }
  }
}

async function signIn(b: Browser, p: Proof): Promise<boolean> {
  switch (p.way) {
    case "passkey": {
      const options = (await b.post("passkey/options", {})).body as unknown as PublicKeyCredentialRequestOptionsJSON;
      return (await b.post("passkey", { response: await p.passkey.authenticate(options) })).body.ok === true;
    }
    case "device-key":
      return (await withDeviceKey(b, p.key)).body.ok === true;
    case "email": {
      await b.post("magic/request", { address: p.address });
      return (await b.post("magic/use", { token: await mailedToken(p.address) })).body.ok === true;
    }
    case "oidc":
      return (await viaDex(b, p.user)) === "/account#signed-in";
    case "recovery":
      return (await b.post("recovery", { code: p.codes.shift() ?? "" })).body.ok === true;
  }
}

const being = async (b: Browser): Promise<string> => ((await b.me()).beings as string[] | undefined)?.[0] ?? "";

for (const first of WAYS) {
  for (const then of WAYS) {
    test(`signed in by ${first}, link ${then}; ${then} alone then signs in to the same account`, async () => {
      const a = new Browser(n.node);
      if (first === "recovery") {
        // Recovery codes come after an account exists: make one, then come back in by a code alone.
        const made = new Browser(n.node);
        expect(await enrol(made, await proof("device-key"), false)).toBe(true);
        const codes = await proof("recovery");
        expect(await enrol(made, codes, true)).toBe(true);
        expect(await signIn(a, codes)).toBe(true);
      } else {
        expect(await enrol(a, await proof(first), false)).toBe(true);
      }
      const mine = await being(a);
      const linked = await proof(then);
      expect(await enrol(a, linked, true)).toBe(true);
      const elsewhere = new Browser(n.node);
      expect(await signIn(elsewhere, linked)).toBe(true);
      expect(await being(elsewhere)).toBe(mine);
    });
  }
}

test("an email a provider reports, verified, never finds or links an account; linking it by hand does", async () => {
  const user = nextUser++;
  const address = `u${String(user)}@example.test`;
  const a = new Browser(n.node);
  await a.post("magic/request", { address });
  expect((await a.post("magic/use", { token: await mailedToken(address), signup: { name: "by email" } })).body.ok).toBe(true);
  const mine = await being(a);

  // Dex reports the same address with email_verified true; the provider account is still unknown here.
  const stranger = new Browser(n.node);
  expect(await viaDex(stranger, user)).toContain("#error=");
  expect((await stranger.me()).signedIn).toBe(false);
  expect(((await a.me()).methods as unknown[]).length).toBe(1);

  // By hand, signed in to the email account, the person links that same provider account.
  expect(await viaDex(a, user, "?link=1")).toBe("/account#linked");
  const back = new Browser(n.node);
  expect(await viaDex(back, user)).toBe("/account#signed-in");
  expect(await being(back)).toBe(mine);
});
