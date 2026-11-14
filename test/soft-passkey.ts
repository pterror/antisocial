/**
 * A software passkey for tests that don't drive a browser: a P-256 key made by WebCrypto, answering
 * the node's ceremonies as a platform authenticator would (WebAuthn Level 3 §6.1 authenticator data,
 * "none" attestation, user present and verified). The passkey test drives real Chromium instead.
 */
import { isoCBOR } from "@simplewebauthn/server/helpers";
import type { AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON } from "@simplewebauthn/server";

const b64 = (b: Uint8Array): string => Buffer.from(b).toString("base64url");
const sha256 = async (b: Uint8Array): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(b)));
const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const u32 = (n: number): Uint8Array => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** An ECDSA signature as WebCrypto gives it (r ‖ s) in the DER form WebAuthn's ES256 uses. */
function der(raw: Uint8Array): Uint8Array {
  const int = (x: Uint8Array): Uint8Array => {
    let i = 0;
    while (i < x.length - 1 && x[i] === 0) i++;
    const v = x.slice(i);
    return (v[0] ?? 0) & 0x80 ? concat(new Uint8Array([0x02, v.length + 1, 0]), v) : concat(new Uint8Array([0x02, v.length]), v);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(new Uint8Array([0x30, body.length]), body);
}

const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

export class SoftPasskey {
  private constructor(
    private readonly pair: CryptoKeyPair,
    readonly id: Uint8Array,
    private readonly origin: string,
    private counter = 0,
    private user = new Uint8Array(),
  ) {}

  static async make(origin: string): Promise<SoftPasskey> {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    return new SoftPasskey(pair, crypto.getRandomValues(new Uint8Array(16)), origin);
  }

  private clientData(type: "webauthn.create" | "webauthn.get", challenge: string): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }));
  }

  async register(o: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON> {
    this.user = new Uint8Array(Buffer.from(o.user.id, "base64url"));
    const jwk = await crypto.subtle.exportKey("jwk", this.pair.publicKey);
    const cose = isoCBOR.encode(
      new Map<number, number | Uint8Array>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, new Uint8Array(Buffer.from(jwk.x ?? "", "base64url"))],
        [-3, new Uint8Array(Buffer.from(jwk.y ?? "", "base64url"))],
      ]),
    );
    const rpIdHash = await sha256(new TextEncoder().encode(o.rp.id ?? new URL(this.origin).hostname));
    const authData = concat(rpIdHash, new Uint8Array([UP | UV | AT]), u32(this.counter), new Uint8Array(16), new Uint8Array([this.id.length >> 8, this.id.length & 255]), this.id, cose);
    const attestationObject = isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]) as never);
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: "public-key",
      response: { clientDataJSON: b64(this.clientData("webauthn.create", o.challenge)), attestationObject: b64(attestationObject), transports: ["internal"] },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }

  async authenticate(o: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON> {
    this.counter += 1;
    const authData = concat(await sha256(new TextEncoder().encode(o.rpId ?? new URL(this.origin).hostname)), new Uint8Array([UP | UV]), u32(this.counter));
    const clientData = this.clientData("webauthn.get", o.challenge);
    const signed = concat(authData, await sha256(clientData));
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.pair.privateKey, new Uint8Array(signed)));
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: "public-key",
      response: { clientDataJSON: b64(clientData), authenticatorData: b64(authData), signature: b64(der(raw)), userHandle: b64(this.user) },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }
}
