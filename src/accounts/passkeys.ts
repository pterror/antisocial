/**
 * Passkeys (WebAuthn Level 3, https://www.w3.org/TR/webauthn-3/), through @simplewebauthn/server.
 *
 * - Discoverable credentials and user verification are required, so a passkey alone signs in, with
 *   no username to type and so nothing to enumerate.
 * - No attestation is asked for, and the AAGUID isn't kept: the node doesn't learn the
 *   authenticator's make.
 * - Each ceremony's challenge is the node's, taken once within `CEREMONY_MS` (replay). Origin and
 *   RP ID are checked against the node's (phishing). A signature counter that doesn't move on from
 *   the stored one, when either is non-zero, is refused as a possible clone (§6.1.1).
 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { secret } from "./tokens.ts";
import { LIFETIME } from "./lifetimes.ts";
import type { AccountStore, Claim, Method } from "./store.ts";

export const CEREMONY_MS = LIFETIME.challenge;

export interface PasskeyNeeds {
  rp: { id: string; name: string; origin: string };
  now: () => number;
  putOnce: AccountStore["putOnce"];
  takeOnce: AccountStore["takeOnce"];
  claimed: AccountStore["claimed"];
  methods: AccountStore["methods"];
  updateMethod: AccountStore["updateMethod"];
}

export const passkeyClaim = (credential: string): Claim => `passkey:${credential}`;

type Passkey = Extract<Method, { kind: "passkey" }>;

/** What the browser needs to make a passkey. `name` is only what the authenticator shows. */
export async function registrationOptions(n: PasskeyNeeds, name: string, existing: Method[]): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const options = await generateRegistrationOptions({
    rpName: n.rp.name,
    rpID: n.rp.id,
    userName: name,
    userID: crypto.getRandomValues(new Uint8Array(32)),
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: existing.filter((m): m is Passkey => m.kind === "passkey").map((m) => ({ id: m.credential, transports: m.transports as AuthenticatorTransportFuture[] })),
  });
  await n.putOnce(`webauthn:${options.challenge}`, "register", n.now() + CEREMONY_MS);
  return options;
}

function challengeOf(clientDataJSON: string): string | null {
  try {
    const c: unknown = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString());
    return typeof c === "object" && c !== null && "challenge" in c && typeof c.challenge === "string" ? c.challenge : null;
  } catch {
    return null;
  }
}

export type Made = { ok: true; method: Method; claims: Claim[] } | { ok: false; reason: string };

export async function finishRegistration(n: PasskeyNeeds, response: RegistrationResponseJSON): Promise<Made> {
  const challenge = challengeOf(response.response.clientDataJSON);
  if (challenge === null || (await n.takeOnce(`webauthn:${challenge}`, n.now())) !== "register") return { ok: false, reason: "ceremony unknown, used or expired" };
  try {
    const v = await verifyRegistrationResponse({ response, expectedChallenge: challenge, expectedOrigin: n.rp.origin, expectedRPID: n.rp.id, requireUserVerification: true });
    if (!v.verified) return { ok: false, reason: "passkey not verified" };
    const { credential, credentialBackedUp } = v.registrationInfo;
    return {
      ok: true,
      method: { kind: "passkey", id: secret(12), added: n.now(), credential: credential.id, publicKey: Buffer.from(credential.publicKey).toString("base64url"), counter: credential.counter, transports: credential.transports ?? [], backedUp: credentialBackedUp },
      claims: [passkeyClaim(credential.id)],
    };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "passkey not verified" };
  }
}

export async function authenticationOptions(n: PasskeyNeeds): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const options = await generateAuthenticationOptions({ rpID: n.rp.id, userVerification: "required", allowCredentials: [] });
  await n.putOnce(`webauthn:${options.challenge}`, "authenticate", n.now() + CEREMONY_MS);
  return options;
}

export async function finishAuthentication(n: PasskeyNeeds, response: AuthenticationResponseJSON): Promise<{ ok: true; account: string; method: string } | { ok: false; reason: string }> {
  const challenge = challengeOf(response.response.clientDataJSON);
  if (challenge === null || (await n.takeOnce(`webauthn:${challenge}`, n.now())) !== "authenticate") return { ok: false, reason: "ceremony unknown, used or expired" };
  const found = await n.claimed(passkeyClaim(response.id));
  if (!found) return { ok: false, reason: "not recognised" };
  const stored = (await n.methods(found.account)).find((m): m is Passkey => m.id === found.method && m.kind === "passkey");
  if (!stored) return { ok: false, reason: "not recognised" };
  try {
    const v = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: n.rp.origin,
      expectedRPID: n.rp.id,
      requireUserVerification: true,
      credential: { id: stored.credential, publicKey: new Uint8Array(Buffer.from(stored.publicKey, "base64url")), counter: stored.counter, transports: stored.transports as AuthenticatorTransportFuture[] },
    });
    if (!v.verified) return { ok: false, reason: "passkey not verified" };
    await n.updateMethod(found.account, { ...stored, counter: v.authenticationInfo.newCounter, backedUp: v.authenticationInfo.credentialBackedUp });
    return { ok: true, ...found };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "passkey not verified" };
  }
}
