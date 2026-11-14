/**
 * The node's account API, as the account pages use it. Every request is a JSON POST to
 * `/account/api/*` from this origin, which the node requires of a request its session cookie
 * authenticates (CSRF); a program sends the same requests with a bearer token. Every failure comes back as an
 * answer with a reason in plain words, a node that isn't answering included, so the page can say
 * it where the person acted.
 */

export interface Shown {
  id: string;
  kind: string;
  added: number;
  address?: string;
  issuer?: string;
  left?: number;
  backedUp?: boolean;
}

export interface ProviderName {
  id: string;
  name: string;
}

export type Me =
  | { signedIn: false; providers: ProviderName[]; signups: "open" | "invite"; mail: boolean }
  | { signedIn: true; beings: string[]; names: string[]; methods: Shown[]; providers: ProviderName[]; signups: "open" | "invite"; mail: boolean; owner: boolean; admin: boolean; mayInvite: boolean; session: { method: string } };

/** What a failure says, and, when an admin can fix it in the node's settings, which section. */
export interface Problem {
  reason: string;
  fix?: "email";
}

export type Answer = ({ ok: true } & Record<string, unknown>) | ({ ok: false } & Problem);

const NOT_ANSWERING = "This node isn't answering. Check your connection, then try again.";

async function answerOf(r: Response): Promise<Answer> {
  let body: unknown;
  try {
    body = await r.json();
  } catch {
    return { ok: false, reason: `The node answered ${String(r.status)} ${r.statusText} instead of what was asked.` };
  }
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (b.ok === true) return b as Answer;
  if (r.status === 429) return { ok: false, reason: "Too many tries just now. Wait a moment, then try again." };
  const reason = typeof b.reason === "string" ? b.reason : typeof b.error === "string" ? b.error : `That didn't work (${String(r.status)}).`;
  return b.fix === "email" ? { ok: false, reason, fix: "email" } : { ok: false, reason };
}

export async function post(path: string, body: object = {}): Promise<Answer> {
  let r: Response;
  try {
    r = await fetch(`/account/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  } catch {
    return { ok: false, reason: NOT_ANSWERING };
  }
  return answerOf(r);
}

/** For the answers that are a value rather than an outcome: a challenge, a passkey ceremony's options. */
export async function value(path: string, body: object = {}): Promise<{ ok: true; value: Record<string, unknown> } | ({ ok: false } & Problem)> {
  let r: Response;
  try {
    r = await fetch(`/account/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  } catch {
    return { ok: false, reason: NOT_ANSWERING };
  }
  if (!r.ok) {
    const a = await answerOf(r);
    return a.ok ? { ok: false, reason: "That didn't work." } : a;
  }
  return { ok: true, value: (await r.json()) as Record<string, unknown> };
}

export async function me():Promise<{ ok: true; me: Me } | { ok: false; reason: string }> {
  try {
    const r = await fetch("/account/api/me", { credentials: "same-origin" });
    if (!r.ok) return { ok: false, reason: `The node answered ${String(r.status)} when asked who you are.` };
    return { ok: true, me: (await r.json()) as Me };
  } catch {
    return { ok: false, reason: NOT_ANSWERING };
  }
}

/** Runs an action whose failure may be thrown (a browser API refusing) rather than answered. */
export async function attempt(run: () => Promise<Answer>): Promise<Answer> {
  try {
    return await run();
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "NotAllowedError" || name === "AbortError") return { ok: false, reason: "The passkey prompt was closed or timed out, so nothing changed." };
    if (name === "InvalidStateError") return { ok: false, reason: "This passkey is already registered here." };
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
