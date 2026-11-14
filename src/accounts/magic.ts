/**
 * Magic links: a link sent to an address that signs its holder in, or signs them up, or links the
 * address to the account that asked.
 *
 * - The token is 256 random bits; the node keeps its digest, taken once within `LINK_MS`.
 * - Opening the link only shows a page with a button; the token is spent by that page's POST, so a
 *   mail scanner fetching the link doesn't use it up.
 * - Asking for a link answers the same whether or not the address has an account: a link is sent to
 *   every well-formed address, so neither the answer nor its timing says which. A send that fails is
 *   answered with why, which is about the node's mail server, not the address. Requests are limited
 *   per address and per client; one over the limit is answered as sent and sends nothing.
 * - The account is found by the address as typed, trimmed and lower-cased. Nothing else is normalised
 *   (no dots or `+tags` removed), since what's equivalent is the mail provider's rule.
 */
import { digest, secret } from "./tokens.ts";
import { LIFETIME } from "./lifetimes.ts";
import type { AccountStore, Claim, Method } from "./store.ts";
import type { Limiter } from "./limit.ts";
import type { Mail } from "./smtp.ts";

export const LINK_MS = LIFETIME.magicLink;

export interface MagicNeeds {
  origin: string;
  now: () => number;
  /** Rejects with plain words for the person who asked when the mail can't be sent. */
  send: (mail: Omit<Mail, "from">) => Promise<void>;
  putOnce: AccountStore["putOnce"];
  takeOnce: AccountStore["takeOnce"];
  perAddress: Limiter;
  perClient: Limiter;
}

export type LinkPurpose = { do: "sign-in" } | { do: "link"; account: string };

interface Pending {
  address: string;
  purpose: LinkPurpose;
}

const ADDRESS = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;

export function normalAddress(typed: string): string | null {
  const a = typed.trim().toLowerCase();
  return ADDRESS.test(a) && a.length <= 254 ? a : null;
}

export const emailClaim = (address: string): Claim => `email:${address}`;

/** Resolves the same way for every well-formed address, except when the node can't send mail at all. */
export async function requestLink(n: MagicNeeds, typed: string, client: string, purpose: LinkPurpose): Promise<{ ok: true } | { ok: false; bad: "address" } | { ok: false; bad: "mail"; why: string }> {
  const address = normalAddress(typed);
  if (address === null) return { ok: false, bad: "address" };
  const now = n.now();
  if (!n.perClient.take(client, now) || !n.perAddress.take(address, now)) return { ok: true };
  const token = secret();
  await n.putOnce(`magic:${digest(token)}`, { address, purpose } satisfies Pending, now + LINK_MS);
  const link = `${n.origin}/account/magic#${token}`;
  const what = purpose.do === "link" ? "add this address to your account" : "sign in";
  try {
    await n.send({ to: address, subject: "Your sign-in link", text: `Open this link to ${what}. It works once, for ${String(LINK_MS / 60_000)} minutes.\n\n${link}\n\nIf you didn't ask for it, ignore this message.` });
  } catch (e) {
    return { ok: false, bad: "mail", why: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true };
}

export async function useLink(n: MagicNeeds, token: string): Promise<{ ok: true; claim: Claim; method: Method; purpose: LinkPurpose } | { ok: false; reason: string }> {
  const pending = (await n.takeOnce(`magic:${digest(token)}`, n.now())) as Pending | null;
  if (!pending) return { ok: false, reason: "this link was used, has expired, or never existed" };
  return { ok: true, claim: emailClaim(pending.address), method: { kind: "email", id: secret(12), added: n.now(), address: pending.address }, purpose: pending.purpose };
}
