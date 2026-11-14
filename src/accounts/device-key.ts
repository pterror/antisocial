/**
 * A key held only on the device: the browser makes an ECDSA P-256 key pair whose private half can't
 * be exported (WebCrypto, `extractable: false`, kept in IndexedDB), and proves it holds it by signing
 * a challenge the node issued. The node keeps the public key; the claim that finds it is its RFC 7638
 * thumbprint. Clearing the site's data loses the key for good.
 *
 * What's signed names the node's origin and the challenge, so a signature made for another node or
 * an earlier challenge is refused; a challenge is taken once, and only within `CHALLENGE_MS`.
 */
import { calculateJwkThumbprint } from "jose";
import { secret } from "./tokens.ts";
import { LIFETIME } from "./lifetimes.ts";
import type { AccountStore, Claim, Method } from "./store.ts";

export const CHALLENGE_MS = LIFETIME.challenge;

export interface DeviceKeyNeeds {
  origin: string;
  now: () => number;
  putOnce: AccountStore["putOnce"];
  takeOnce: AccountStore["takeOnce"];
}

export function signedText(origin: string, challenge: string): string {
  return `antisocial device key v1\n${origin}\n${challenge}`;
}

export async function deviceKeyChallenge(n: DeviceKeyNeeds): Promise<string> {
  const challenge = secret();
  await n.putOnce(`device-key:${challenge}`, true, n.now() + CHALLENGE_MS);
  return challenge;
}

export type Proven = { ok: true; claim: Claim; method: Method } | { ok: false; reason: string };

function publicP256(v: unknown): JsonWebKey | null {
  if (typeof v !== "object" || v === null) return null;
  const k = v as Record<string, unknown>;
  if (k.kty !== "EC" || k.crv !== "P-256" || typeof k.x !== "string" || typeof k.y !== "string" || "d" in k) return null;
  return { kty: "EC", crv: "P-256", x: k.x, y: k.y };
}

export async function deviceKeyClaim(publicKey: JsonWebKey): Promise<Claim> {
  return `device-key:${await calculateJwkThumbprint({ kty: "EC", crv: "P-256", x: publicKey.x ?? "", y: publicKey.y ?? "" })}`;
}

/** Checks a signature over a challenge by the given public key (raw r‖s, as WebCrypto makes it). */
export async function proveDeviceKey(n: DeviceKeyNeeds, given: { publicKey: unknown; challenge: string; signature: string }): Promise<Proven> {
  const jwk = publicP256(given.publicKey);
  if (!jwk) return { ok: false, reason: "not a P-256 public key" };
  if ((await n.takeOnce(`device-key:${given.challenge}`, n.now())) !== true) return { ok: false, reason: "challenge unknown, used or expired" };
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  } catch {
    return { ok: false, reason: "not a P-256 public key" };
  }
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(given.signature, "base64url"), new TextEncoder().encode(signedText(n.origin, given.challenge)));
  if (!ok) return { ok: false, reason: "signature doesn't verify" };
  return { ok: true, claim: await deviceKeyClaim(jwk), method: { kind: "device-key", id: secret(12), added: n.now(), publicKey: jwk } };
}
