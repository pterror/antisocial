/**
 * The node as an OpenID Provider (OIDC Core 1.0, Discovery 1.0) and OAuth 2.1 authorization server,
 * for apps that sign in with the node. Authorization code flow only.
 *
 * - PKCE S256 is required of every client (OAuth 2.1 §4.1.1); `plain` is refused.
 * - Clients are registered with the node; a redirect URI must match one of theirs exactly. A bad
 *   client or redirect URI is never redirected to (OAuth 2.1 §4.1.2.1).
 * - A code lasts `CODE_MS` and is taken once. A second use of one revokes the tokens issued for it
 *   (OAuth 2.1 §4.1.3). Responses carry `iss` (RFC 9207).
 * - Access tokens are opaque, kept as digests, and last `ACCESS_MS`. Each carries the account's
 *   epoch, so signing out everywhere ends them too. Revocation is RFC 7009.
 * - `sub` is pairwise per client (OIDC Core §8.1), so two apps can't tell they have the same person.
 *   No other claims are released: the node keeps no name or email to give.
 * - ID tokens are ES256. Keys are kept in the store and rotated every `LIFETIME.providerSigningKey`:
 *   the key set holds the signing key, the next one, and retired ones until their tokens expire.
 */
import { exportJWK, generateKeyPair, importJWK, SignJWT, calculateJwkThumbprint, type JWK } from "jose";
import { digest, keyed, sameText, secret } from "./tokens.ts";
import { LIFETIME } from "./lifetimes.ts";
import type { AccountStore, SigningKey } from "./store.ts";

export const CODE_MS = LIFETIME.providerCode;
export const ACCESS_MS = LIFETIME.providerAccess;
export const ROTATE_MS = LIFETIME.providerSigningKey;

export interface Client {
  id: string;
  /** Digest of the secret; none for a public client (a browser or native app). */
  secretDigest: string | null;
  redirectUris: string[];
  name: string;
}

export interface ProviderNeeds {
  issuer: string;
  pepper: string;
  /** Read on every request, so a client added or removed takes effect at once. */
  clients: () => Promise<Client[]>;
  now: () => number;
  store: Pick<AccountStore, "putOnce" | "takeOnce" | "put" | "get" | "drop" | "account" | "signingKeys" | "putSigningKeys">;
}

interface Code {
  client: string;
  redirectUri: string;
  challenge: string;
  nonce: string | null;
  scope: string;
  account: string;
  epoch: number;
  authAt: number;
}

interface Access {
  client: string;
  account: string;
  epoch: number;
  scope: string;
  code: string;
}

export type Asked = { ok: true; client: Client; redirectUri: string; state: string | null; nonce: string | null; scope: string; challenge: string } | { ok: false; error: string; redirect: string | null };

export class ProviderError extends Error {
  constructor(
    readonly error: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export class NodeProvider {
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly n: ProviderNeeds) {}

  /**
   * The key set as of now, rotated first if it's due: the oldest key not retired signs, and one newer
   * is always published. Rotations run one at a time.
   */
  private keySet(): Promise<SigningKey[]> {
    const run = this.turn.then(async () => {
      const now = this.n.now();
      const kept = await this.n.store.signingKeys();
      let keys = kept.filter((k) => k.retired === null || k.retired + ACCESS_MS > now);
      const live = () => keys.filter((k) => k.retired === null).sort((a, b) => a.made - b.made);
      const signing = live()[0];
      if (signing !== undefined && live().length > 1 && signing.made + ROTATE_MS <= now) keys = keys.map((k) => (k === signing ? { ...k, retired: now } : k));
      while (live().length < 2) keys.push(await newKey(now + live().length));
      if (keys.length !== kept.length || keys.some((k, i) => k !== kept[i])) await this.n.store.putSigningKeys(keys);
      return keys;
    });
    this.turn = run.catch(() => undefined);
    return run;
  }

  private async signing(): Promise<{ privateKey: CryptoKey | Uint8Array; kid: string }> {
    const key = (await this.keySet()).filter((k) => k.retired === null).sort((a, b) => a.made - b.made)[0];
    if (key === undefined) throw new Error("no signing key");
    return { privateKey: await importJWK(key.privateJwk as JWK, "ES256"), kid: key.kid };
  }

  discovery(): Record<string, unknown> {
    const i = this.n.issuer;
    return {
      issuer: i,
      authorization_endpoint: `${i}/oauth/authorize`,
      token_endpoint: `${i}/oauth/token`,
      userinfo_endpoint: `${i}/oauth/userinfo`,
      jwks_uri: `${i}/oauth/jwks`,
      revocation_endpoint: `${i}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      subject_types_supported: ["pairwise"],
      id_token_signing_alg_values_supported: ["ES256"],
      scopes_supported: ["openid"],
      token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
      claims_supported: ["sub", "iss", "aud", "exp", "iat", "auth_time", "nonce"],
    };
  }

  async jwks(): Promise<{ keys: JWK[] }> {
    return { keys: (await this.keySet()).map((k) => ({ ...(k.publicJwk as JWK), alg: "ES256", use: "sig", kid: k.kid })) };
  }

  /** Checks an authorization request before anyone is asked to consent. */
  async ask(q: URLSearchParams): Promise<Asked> {
    const client = (await this.n.clients()).find((c) => c.id === q.get("client_id"));
    const redirectUri = q.get("redirect_uri");
    if (!client) return { ok: false, error: "unknown client", redirect: null };
    if (redirectUri === null || !client.redirectUris.includes(redirectUri)) return { ok: false, error: "redirect_uri isn't registered for this client", redirect: null };
    const state = q.get("state");
    const back = (error: string) => {
      const u = new URL(redirectUri);
      u.searchParams.set("error", error);
      if (state !== null) u.searchParams.set("state", state);
      u.searchParams.set("iss", this.n.issuer);
      return { ok: false as const, error, redirect: u.href };
    };
    if (q.get("response_type") !== "code") return back("unsupported_response_type");
    const scope = q.get("scope") ?? "";
    if (!scope.split(" ").includes("openid")) return back("invalid_scope");
    const challenge = q.get("code_challenge");
    if (challenge === null || q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return back("invalid_request");
    return { ok: true, client, redirectUri, state, nonce: q.get("nonce"), scope: "openid", challenge };
  }

  /** After the person consents: where to send them, with a code. */
  async approve(a: Extract<Asked, { ok: true }>, account: string, authAt: number): Promise<string> {
    const acc = await this.n.store.account(account);
    if (!acc) throw new ProviderError("access_denied", "no such account");
    const code = secret();
    const record: Code = { client: a.client.id, redirectUri: a.redirectUri, challenge: a.challenge, nonce: a.nonce, scope: a.scope, account, epoch: acc.epoch, authAt };
    await this.n.store.putOnce(`code:${digest(code)}`, record, this.n.now() + CODE_MS);
    const u = new URL(a.redirectUri);
    u.searchParams.set("code", code);
    if (a.state !== null) u.searchParams.set("state", a.state);
    u.searchParams.set("iss", this.n.issuer);
    return u.href;
  }

  private async authenticate(form: URLSearchParams, authorization: string | null): Promise<Client> {
    let id = form.get("client_id");
    let given = form.get("client_secret");
    if (authorization?.startsWith("Basic ") === true) {
      const [user, pass] = Buffer.from(authorization.slice(6), "base64").toString().split(":");
      id = decodeURIComponent(user ?? "");
      given = decodeURIComponent(pass ?? "");
    }
    const client = (await this.n.clients()).find((c) => c.id === id);
    if (!client) throw new ProviderError("invalid_client", "unknown client", 401);
    if (client.secretDigest !== null && (given === null || !sameText(digest(given), client.secretDigest))) throw new ProviderError("invalid_client", "wrong client secret", 401);
    return client;
  }

  async token(form: URLSearchParams, authorization: string | null): Promise<Record<string, unknown>> {
    const client = await this.authenticate(form, authorization);
    if (form.get("grant_type") !== "authorization_code") throw new ProviderError("unsupported_grant_type", "only authorization_code");
    const code = form.get("code") ?? "";
    const codeKey = digest(code);
    const now = this.n.now();
    const c = (await this.n.store.takeOnce(`code:${codeKey}`, now)) as Code | null;
    if (!c) {
      const issued = (await this.n.store.get(`code-used:${codeKey}`, now)) as string | null;
      if (issued !== null) await this.n.store.drop(`access:${issued}`);
      throw new ProviderError("invalid_grant", "code unknown, used or expired");
    }
    if (c.client !== client.id || c.redirectUri !== form.get("redirect_uri")) throw new ProviderError("invalid_grant", "code was issued to another client or redirect");
    const verifier = form.get("code_verifier") ?? "";
    const expected = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !sameText(expected, c.challenge)) throw new ProviderError("invalid_grant", "code_verifier doesn't match");
    const acc = await this.n.store.account(c.account);
    if (acc?.epoch !== c.epoch) throw new ProviderError("invalid_grant", "the sign-in behind this code has ended");
    const access = secret();
    const accessKey = digest(access);
    await this.n.store.put(`access:${accessKey}`, { client: client.id, account: c.account, epoch: c.epoch, scope: c.scope, code: codeKey } satisfies Access, now + ACCESS_MS);
    await this.n.store.put(`code-used:${codeKey}`, accessKey, now + ACCESS_MS);
    const { privateKey, kid } = await this.signing();
    const claims: Record<string, unknown> = { sub: this.subject(client.id, c.account), auth_time: Math.floor(c.authAt / 1000) };
    if (c.nonce !== null) claims.nonce = c.nonce;
    const idToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: "ES256", kid, typ: "JWT" })
      .setIssuer(this.n.issuer)
      .setAudience(client.id)
      .setIssuedAt(Math.floor(now / 1000))
      .setExpirationTime(Math.floor((now + ACCESS_MS) / 1000))
      .sign(privateKey);
    return { access_token: access, token_type: "Bearer", expires_in: ACCESS_MS / 1000, id_token: idToken, scope: c.scope };
  }

  subject(client: string, account: string): string {
    return keyed(this.n.pepper, `sub\n${client}\n${account}`);
  }

  /** The access token's grant, if it's live and its account hasn't signed out everywhere since. */
  async access(bearer: string | null): Promise<Access | null> {
    if (bearer?.startsWith("Bearer ") !== true) return null;
    const key = `access:${digest(bearer.slice(7))}`;
    const a = (await this.n.store.get(key, this.n.now())) as Access | null;
    if (!a) return null;
    const acc = await this.n.store.account(a.account);
    if (acc?.epoch !== a.epoch) {
      await this.n.store.drop(key);
      return null;
    }
    return a;
  }

  async userinfo(bearer: string | null): Promise<{ sub: string } | null> {
    const a = await this.access(bearer);
    return a ? { sub: this.subject(a.client, a.account) } : null;
  }

  /** RFC 7009: the answer is the same whether or not the token existed. */
  async revoke(form: URLSearchParams, authorization: string | null): Promise<void> {
    const client = await this.authenticate(form, authorization);
    const key = `access:${digest(form.get("token") ?? "")}`;
    const a = (await this.n.store.get(key, this.n.now())) as Access | null;
    if (a?.client === client.id) await this.n.store.drop(key);
  }
}

async function newKey(made: number): Promise<SigningKey> {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  const publicJwk = await exportJWK(publicKey);
  return { kid: await calculateJwkThumbprint(publicJwk), privateJwk: await exportJWK(privateKey), publicJwk, made, retired: null };
}
