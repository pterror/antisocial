/**
 * Secrets handed to people (session cookies, magic links, invite links, codes) and what the node
 * keeps of them. The node stores only a digest, so a leaked store can't be replayed as tokens.
 *
 * `digest` is a plain SHA-256: right for tokens of 256 random bits, where guessing is hopeless and
 * the digest is only a lookup key. `keyed` is HMAC-SHA-256 under the node's pepper, for shorter
 * secrets (recovery codes, 80 bits) where a stolen store alone mustn't allow an offline search.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function secret(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function digest(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

export function keyed(pepper: string, value: string): string {
  return createHmac("sha256", pepper).update(value).digest("base64url");
}

export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** A code people can copy by hand: Crockford base32, 16 characters (80 bits), in groups of four. */
export function humanCode(): string {
  const bytes = randomBytes(10);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31] ?? "";
      bits -= 5;
    }
  }
  return out.replace(/(.{4})(?=.)/g, "$1-");
}

/** What a person typed, as the code it means: case, dashes and spaces ignored, and the letters Crockford reads as digits. */
export function normalCode(typed: string): string {
  return typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
}
