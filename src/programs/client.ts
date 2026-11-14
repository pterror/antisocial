/**
 * What a program needs to be a being on a node, as any outside program would: joining by an invite
 * with a key of its own for signing in, keeping only a token limited to its being, acting and reading
 * over the public HTTP API, and running passes over what it reads whenever the node says something
 * changed.
 */
import { signedText } from "../accounts/device-key.ts";
import type { Action, Outcome } from "../actions.ts";
import { UI_API } from "../ui-api.ts";
import type { Projection, Thing } from "../views.ts";

export class ProgramError extends Error {}

type Body = Record<string, unknown>;

export interface Joined {
  being: string;
  /** What the invite granted, as `role@scope`. */
  granted: string[];
  api: Api;
}

export interface Api {
  get: <T>(path: string, extra: Record<string, string>) => Promise<T>;
  view: (scope: string, depth: number) => Promise<Thing>;
  items: (scope: string, depth: number) => Promise<Thing[]>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  /** A blob's bytes as this being may read them, through the same endpoint the page reads them by; null when it may not. */
  blob: (scope: string, prop: string) => Promise<Blob | null>;
  /** Attaches bytes as a blob prop of `scope`. */
  attach: (scope: string, prop: string, bytes: Blob) => Promise<Outcome>;
  /** Acts, or throws with the core's reason. */
  must: (action: Action) => Promise<string | undefined>;
  /** The node's stream of changes, read until `signal` aborts; `heard` is told of each. */
  listen: (heard: () => void, signal: AbortSignal) => Promise<void>;
}

/**
 * Signs up on the node at `base` with the invite, named `name`, or what the invite is to where that's
 * null, and keeps only a token limited to the new being: the session the signup started could do everything
 * the account can.
 */
export async function joinByInvite(o: { base: string; origin?: string; invite: string; name: string | null; device?: string; label: string }): Promise<Joined> {
  const account = async (path: string, body: object, token: string | null = null): Promise<Body> => {
    const r = await fetch(`${o.base}/account/api/${path}`, { method: "POST", headers: { "content-type": "application/json", ...(token === null ? {} : { authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) });
    return (await r.json()) as Body;
  };
  const inviteToken = new URL(o.invite).hash.slice("#invite=".length);
  const about = await account("invite/about", { token: inviteToken });
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const challenge = String((await account("device-key/challenge", {})).challenge);
  const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(signedText(o.origin ?? o.base, challenge)))).toString("base64url");
  const joined = await account("device-key", { publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey), challenge, signature, signup: { name: o.name ?? (typeof about.to === "string" ? about.to : o.label), invite: inviteToken }, bearer: true });
  if (joined.ok !== true || typeof joined.token !== "string" || typeof joined.being !== "string") throw new ProgramError(`couldn't join: ${String(joined.reason)}`);
  const being = joined.being;
  const granted = Array.isArray(joined.granted) ? joined.granted.filter((g): g is string => typeof g === "string") : [];
  const limited = await account("tokens/make", { label: o.label, beings: [being] }, joined.token);
  if (limited.ok !== true || typeof limited.token !== "string") throw new ProgramError(`couldn't make a token: ${String(limited.reason)}`);
  await account("sign-out", {}, joined.token);
  return { being, granted, api: apiFor(o.base, o.device ?? "this node", being, limited.token) };
}

function apiFor(base: string, device: string, being: string, token: string): Api {
  const headers = { authorization: `Bearer ${token}` };
  const query = (extra: Record<string, string>) => new URLSearchParams({ device, as: being, api: String(UI_API.speaks), ...extra }).toString();
  const get = async <T>(path: string, extra: Record<string, string>): Promise<T> => {
    const r = await fetch(`${base}/api/${path}?${query(extra)}`, { headers });
    if (!r.ok) throw new ProgramError(`${path} answered ${String(r.status)}`);
    return (await r.json()) as T;
  };
  const act = async (action: Action): Promise<Outcome> => (await (await fetch(`${base}/api/act?${query({})}`, { method: "POST", headers, body: JSON.stringify(action) })).json()) as Outcome;
  return {
    get,
    view: (scope, depth) => get<Thing>("view", { scope, depth: String(depth) }),
    items: async (scope, depth) => (await get<Projection>("project", { fn: "items", scope, depth: String(depth) })).things,
    things: (ids, depth) => get<Thing[]>("things", { ids: ids.join(","), depth: String(depth) }),
    act,
    blob: async (scope, prop) => {
      const r = await fetch(`${base}/api/blob?${query({ scope, prop })}`, { headers });
      return r.ok ? await r.blob() : null;
    },
    attach: async (scope, prop, bytes) => {
      const r = await fetch(`${base}/api/attach?${query({ scope, prop, type: bytes.type === "" ? "application/octet-stream" : bytes.type })}`, { method: "POST", headers, body: bytes });
      return (await r.json()) as Outcome;
    },
    must: async (action) => {
      const out = await act(action);
      if (!out.ok) throw new ProgramError(`${action.do} refused: ${out.reason}`);
      return out.made;
    },
    listen: async (heard, signal) => {
      const r = await fetch(`${base}/api/events?${query({})}`, { headers, signal });
      const body = r.body;
      if (!r.ok || body === null) throw new ProgramError(`events answered ${String(r.status)}`);
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        if (new TextDecoder().decode(value).includes("data:")) heard();
      }
    },
  };
}

export interface Passes {
  /** Asks for a pass: now, or one more after the one running. */
  ask: () => void;
  /** Resolves once no pass is running or asked for. */
  idle: () => Promise<void>;
  stop: () => void;
}

/** Runs `pass` now and after every change the node tells of, one at a time; changes heard during one ask for one more after it. A pass that throws is told to `failed`. */
export function runPasses(api: Api, pass: () => Promise<void>, failed: (reason: string) => void): Passes {
  let running: Promise<void> | null = null;
  const asked = { again: false };
  const wanted = () => asked.again;
  const ask = (): void => {
    if (running !== null) {
      asked.again = true;
      return;
    }
    running = (async () => {
      do {
        asked.again = false;
        try {
          await pass();
        } catch (e) {
          failed(e instanceof Error ? e.message : String(e));
        }
      } while (wanted());
      running = null;
    })();
  };
  const stopping = new AbortController();
  void api.listen(ask, stopping.signal).catch((e: unknown) => {
    if (!stopping.signal.aborted) failed(e instanceof Error ? e.message : String(e));
  });
  ask();
  return {
    ask,
    idle: async () => {
      while (running !== null) await running;
    },
    stop: () => {
      stopping.abort();
    },
  };
}
