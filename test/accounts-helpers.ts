import { hosted, type Hosted } from "../src/accounts/hosted.ts";
import { startRelay, type Relay } from "../src/relay.ts";
import { signedText } from "../src/accounts/device-key.ts";

export const ORIGIN = "http://node.test";

export interface Clock {
  now: () => number;
  pass: (ms: number) => void;
}

export function clock(start = Date.now()): Clock {
  let t = start;
  return {
    now: () => t,
    pass: (ms) => {
      t += ms;
    },
  };
}

export interface TestNode {
  relay: Relay;
  node: Hosted;
  clock: Clock;
  stop: () => Promise<void>;
}

export async function testNode(env: Record<string, string | undefined> = {}, origin = ORIGIN, shell: () => Response = () => new Response("<p>the shell</p>", { headers: { "content-type": "text/html" } })): Promise<TestNode> {
  const relay = startRelay();
  const c = clock();
  // Signups are open unless a test says otherwise, so each method can be tested on its own; the
  // node's default (invite only) is tested by passing SIGNUPS: undefined.
  const node = await hosted({ relay: relay.url, origin, shell, version: "test", env: { ACCOUNTS_PEPPER: "test pepper", SIGNUPS: "open", ...env }, now: c.now });
  return {
    relay,
    node,
    clock: c,
    stop: async () => {
      node.device.close();
      await relay.stop();
    },
  };
}

/** A browser: its own cookies, its own address, requests from the node's origin unless told otherwise. */
export class Browser {
  readonly cookies = new Map<string, string>();

  constructor(
    private readonly node: Hosted,
    readonly peer = `10.0.0.${String(Math.floor(Math.random() * 250))}`,
    private readonly origin = ORIGIN,
  ) {}

  async request(path: string, init: RequestInit & { origin?: string | null } = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    const origin = init.origin === undefined ? this.origin : init.origin;
    if (origin !== null) headers.set("origin", origin);
    if (this.cookies.size > 0) headers.set("cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    const r = (await this.node.routes.answer(new Request(`${this.origin}${path}`, { ...init, headers }), this.peer)) ?? new Response("not here", { status: 404 });
    for (const set of r.headers.getSetCookie()) {
      const [pair = ""] = set.split(";");
      const [k = "", ...v] = pair.split("=");
      const value = v.join("=");
      if (set.includes("Max-Age=0") || value === "") this.cookies.delete(k);
      else this.cookies.set(k, value);
    }
    return r;
  }

  async post(path: string, body: object, o: { origin?: string | null; type?: string } = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    const r = await this.request(`/account/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": o.type ?? "application/json" }, origin: o.origin });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  }

  async me(): Promise<Record<string, unknown>> {
    return (await (await this.request("/account/api/me")).json()) as Record<string, unknown>;
  }
}

/** A device key as the page makes one, with WebCrypto. */
export async function deviceKey(): Promise<{ pair: CryptoKeyPair; publicKey: JsonWebKey; sign: (challenge: string, origin?: string) => Promise<string> }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  return {
    pair,
    publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey),
    sign: async (challenge, origin = ORIGIN) => Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(signedText(origin, challenge)))).toString("base64url"),
  };
}

/** Signs up (or in) with a device key; answers what the node said. */
export async function withDeviceKey(b: Browser, key: Awaited<ReturnType<typeof deviceKey>>, extra: object = {}, origin = ORIGIN): Promise<{ status: number; body: Record<string, unknown> }> {
  const { body } = await b.post("device-key/challenge", {});
  const challenge = String(body.challenge);
  return b.post("device-key", { publicKey: key.publicKey, challenge, signature: await key.sign(challenge, origin), ...extra });
}
