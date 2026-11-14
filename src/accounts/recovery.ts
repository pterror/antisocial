/**
 * Recovery codes: ten codes of 80 bits, each good once. They're shown once; the node keeps only
 * each code keyed under its pepper, as a claim, so a code finds its account without a username and
 * a used code finds nothing.
 */
import { humanCode, keyed, normalCode, secret } from "./tokens.ts";
import type { AccountStore, Claim, Method } from "./store.ts";

export interface RecoveryNeeds {
  pepper: string;
  now: () => number;
  takeClaim: AccountStore["takeClaim"];
}

export const CODES = 10;

export function recoveryClaim(pepper: string, typed: string): Claim {
  return `recovery:${keyed(pepper, normalCode(typed))}`;
}

export function makeCodes(n: RecoveryNeeds): { codes: string[]; method: Method; claims: Claim[] } {
  const codes = Array.from({ length: CODES }, humanCode);
  return { codes, method: { kind: "recovery", id: secret(12), added: n.now(), left: CODES }, claims: codes.map((c) => recoveryClaim(n.pepper, c)) };
}

/** Whose code it was, and the code gone, in one step; null for a code that's unknown or spent. */
export function spendCode(n: RecoveryNeeds, typed: string): Promise<{ account: string; method: string } | null> {
  return n.takeClaim(recoveryClaim(n.pepper, typed));
}
