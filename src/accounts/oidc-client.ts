/**
 * Signing in with another provider: OAuth 2.1 (draft-ietf-oauth-v2-1) authorization code flow with
 * PKCE S256 always, and OpenID Connect Core 1.0 ID tokens, through oauth4webapi.
 *
 * - `state` is random per flow and the flow is kept server-side, taken once within `FLOW_MS`, and
 *   bound to the browser that started it by a cookie whose digest the flow holds, so a callback
 *   carried into another browser (login CSRF) is refused.
 * - `nonce` is checked in the ID token; issuer, audience, expiry and signature are checked by
 *   oauth4webapi against the provider's discovered JWKS. RFC 9207's `iss` in the response is
 *   checked where the provider says it sends one.
 * - The account is found by issuer and subject only (OIDC Core §5.7: the only stable identifier).
 *   An email a provider reports is never used to find or link an account.
 */
import * as oauth from "oauth4webapi";
import { digest, sameText, secret } from "./tokens.ts";
import { LIFETIME } from "./lifetimes.ts";
import type { AccountStore, Claim } from "./store.ts";

export const FLOW_MS = LIFETIME.oidcFlow;

export interface Provider {
  /** The node's own name for the provider, in URLs. */
  id: string;
  /** What people see. */
  name: string;
  issuer: string;
  clientId: string;
  /** None for a public client. */
  clientSecret: string | null;
  scopes: string[];
  /** Only for a provider on this machine over plain HTTP (a test provider). */
  insecure?: boolean;
}

export interface OidcClientNeeds {
  /** Read on every flow, so a provider added, changed or removed takes effect at once. */
  providers: () => Promise<Provider[]>;
  /** Where the provider sends people back: `${callback}/${provider.id}`. */
  callback: string;
  now: () => number;
  putOnce: AccountStore["putOnce"];
  takeOnce: AccountStore["takeOnce"];
}

export type Purpose = { do: "sign-in" } | { do: "link"; account: string };

interface Flow {
  provider: string;
  verifier: string;
  nonce: string;
  browser: string;
  purpose: Purpose;
}

export const oidcClaim = (issuer: string, subject: string): Claim => `oidc:${JSON.stringify([issuer, subject])}`;

export class OidcClient {
  private readonly discovered = new Map<string, Promise<oauth.AuthorizationServer>>();

  constructor(private readonly n: OidcClientNeeds) {}

  private async provider(id: string): Promise<Provider> {
    const p = (await this.n.providers()).find((x) => x.id === id);
    if (!p) throw new OidcError("no such provider");
    return p;
  }

  // eslint-disable-next-line @typescript-eslint/no-deprecated -- plain HTTP only for a loopback provider (hosted.ts), which tests run
  private options(p: Provider): { [oauth.allowInsecureRequests]?: boolean } {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- as above
    return p.insecure === true ? { [oauth.allowInsecureRequests]: true } : {};
  }

  /** Cached by id and issuer, so a provider whose issuer is changed is discovered again. */
  private server(p: Provider): Promise<oauth.AuthorizationServer> {
    const key = `${p.id}\n${p.issuer}`;
    let found = this.discovered.get(key);
    if (!found) {
      const issuer = new URL(p.issuer);
      found = oauth.discoveryRequest(issuer, { algorithm: "oidc", ...this.options(p) }).then((r) => oauth.processDiscoveryResponse(issuer, r));
      found.catch(() => this.discovered.delete(key));
      this.discovered.set(key, found);
    }
    return found;
  }

  /** Whether the provider's discovery document can be fetched and has what a sign-in needs; why not, in plain words. */
  async check(p: Provider): Promise<{ ok: true } | { ok: false; reason: string }> {
    try {
      const as = await this.server(p);
      if (as.authorization_endpoint === undefined || as.token_endpoint === undefined) return { ok: false, reason: `${p.issuer} doesn't say where to sign in or where to get tokens.` };
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: `Couldn't read ${p.issuer}/.well-known/openid-configuration: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /** Where to send the browser, and the cookie value that binds the flow to it. */
  async start(providerId: string, purpose: Purpose): Promise<{ redirect: string; browser: string }> {
    const p = await this.provider(providerId);
    const as = await this.server(p);
    if (as.authorization_endpoint === undefined) throw new OidcError("provider has no authorization endpoint");
    const verifier = oauth.generateRandomCodeVerifier();
    const state = oauth.generateRandomState();
    const nonce = oauth.generateRandomNonce();
    const browser = secret();
    const flow: Flow = { provider: p.id, verifier, nonce, browser: digest(browser), purpose };
    await this.n.putOnce(`oidc:${state}`, flow, this.n.now() + FLOW_MS);
    const url = new URL(as.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: p.clientId,
      redirect_uri: `${this.n.callback}/${p.id}`,
      response_type: "code",
      scope: p.scopes.join(" "),
      state,
      nonce,
      code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
      code_challenge_method: "S256",
    }).toString();
    return { redirect: url.href, browser };
  }

  /** Who the provider says signed in, after every check; the flow is spent whatever the outcome. */
  async finish(providerId: string, current: URL, browser: string | null): Promise<{ claim: Claim; purpose: Purpose; issuer: string; subject: string }> {
    const state = current.searchParams.get("state");
    if (state === null) throw new OidcError("no state");
    const flow = (await this.n.takeOnce(`oidc:${state}`, this.n.now())) as Flow | null;
    if (flow?.provider !== providerId) throw new OidcError("sign-in flow unknown, used or expired");
    if (browser === null || !sameText(digest(browser), flow.browser)) throw new OidcError("this sign-in was started in another browser");
    const p = await this.provider(providerId);
    const as = await this.server(p);
    const client: oauth.Client = { client_id: p.clientId };
    const auth = p.clientSecret === null ? oauth.None() : oauth.ClientSecretBasic(p.clientSecret);
    let params: URLSearchParams;
    try {
      params = oauth.validateAuthResponse(as, client, current, state);
    } catch (e) {
      throw new OidcError(e instanceof Error ? e.message : "bad authorization response");
    }
    try {
      const response = await oauth.authorizationCodeGrantRequest(as, client, auth, params, `${this.n.callback}/${p.id}`, flow.verifier, this.options(p));
      const result = await oauth.processAuthorizationCodeResponse(as, client, response, { expectedNonce: flow.nonce, requireIdToken: true });
      const claims = oauth.getValidatedIdTokenClaims(result);
      if (!claims) throw new OidcError("no ID token");
      return { claim: oidcClaim(claims.iss, claims.sub), purpose: flow.purpose, issuer: claims.iss, subject: claims.sub };
    } catch (e) {
      if (e instanceof OidcError) throw e;
      throw new OidcError(e instanceof Error ? e.message : "token exchange failed");
    }
  }
}

export class OidcError extends Error {}
