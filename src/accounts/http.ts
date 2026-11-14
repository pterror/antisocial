/**
 * Accounts over HTTP: the sign-in page, the account API, the OIDC callback, and the node's own
 * provider endpoints. This is where the method modules are made and handed what they declare.
 *
 * - Cookies: the session is `as_session` (HttpOnly, SameSite=Lax, Path=/, Secure on https). An OIDC
 *   flow's browser binding is `as_flow`, scoped to the callback path, Lax so it survives the
 *   top-level redirect back from the provider.
 * - One credential for browsers and programs alike: a session's token, carried as the `as_session`
 *   cookie or as `Authorization: Bearer <token>`. A sign-in asked with `bearer: true` answers the
 *   token instead of setting the cookie. Tokens a program holds (`tokens/make`) are sessions limited
 *   to some beings and, unless made with them, without the account's rights over the node. With a
 *   bearer token the cookie is ignored.
 * - CSRF (OWASP CSRF Prevention Cheat Sheet): a request authenticated by the cookie, which a browser
 *   attaches by itself, must carry the node's own `Origin`; no request may carry another origin's;
 *   every account POST needs a JSON body; SameSite=Lax is a second layer. A bearer token is never
 *   attached by a browser, so a request carrying one can't be forged cross-site. The provider's token
 *   and revocation endpoints take no session and authenticate the client instead.
 * - Rate limits per client on every account POST, stricter for recovery codes, and per address for
 *   magic links (in `magic.ts`). Over the limit is 429, except for magic links, which answer as usual.
 * - Answers that could say whether an account exists don't: sign-in failures are all "not
 *   recognised", and magic links always "sent if it can be".
 */
import { Accounts, AccountError, LIFETIME, type AccountsNeeds, type Entry } from "./accounts.ts";
import { deviceKeyChallenge, proveDeviceKey, type DeviceKeyNeeds } from "./device-key.ts";
import { memoryLimiter, type Limiter } from "./limit.ts";
import { requestLink, useLink, type LinkPurpose, type MagicNeeds } from "./magic.ts";
import { OidcClient, OidcError } from "./oidc-client.ts";
import { authenticationOptions, finishAuthentication, finishRegistration, registrationOptions, type PasskeyNeeds } from "./passkeys.ts";
import { NodeProvider, ProviderError } from "./provider.ts";
import type { Change, NodeSettings, Smtp } from "./settings.ts";
import { makeCodes, spendCode, type RecoveryNeeds } from "./recovery.ts";
import type { AccountStore, Invite, Method } from "./store.ts";
import { SmtpError, type Mail } from "./smtp.ts";
import { digest } from "./tokens.ts";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { ACCOUNT_PAGE_HEADERS, isAccountPage } from "../../public/real-paths.ts";

export interface AccountsConfig {
  /** The node's origin as browsers see it (`https://node.example`), which is also its issuer. */
  origin: string;
  name: string;
  store: AccountStore;
  pepper: string;
  now: () => number;
  makeBeing: AccountsNeeds["makeBeing"];
  grant: AccountsNeeds["grant"];
  revoke: AccountsNeeds["revoke"];
  paused?: AccountsNeeds["paused"];
  /** Signups, invites, mail, providers and apps, read at each use. */
  settings: NodeSettings;
  /** Sends over the mail server the settings name; rejects with an `SmtpError` in plain words. */
  send: (server: Smtp, mail: Mail) => Promise<void>;
  /** Who's asking, for rate limits: the peer address, or a trusted proxy's word for it. */
  clientOf: (req: Request, peer: string) => string;
  /** The shell, answered for the account pages' own addresses, which open in it as a tab. */
  shell: () => Response;
  /** A being's or a space's name as a device on the node holds it, for the members list and what a removal revoked. */
  nameOf: (scope: string) => string | null;
  version: string;
  limits?: { perClient?: Limiter; recovery?: Limiter; perAddress?: Limiter };
}

/** How a request says who it is: the session cookie a browser attaches, or a bearer token a program sends. */
export interface Credential {
  token: string;
  by: "cookie" | "bearer";
}

export function credentialOf(req: Request): Credential | null {
  const auth = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (auth !== undefined) return { token: auth, by: "bearer" };
  const c = cookie(req, "as_session");
  return c === null || c === "" ? null : { token: c, by: "cookie" };
}

/**
 * Whether a request may change something as whoever its credential names: no other origin's request
 * may, and one the browser authenticated by itself (the cookie) must come from the node's own pages.
 */
export function sameSiteEnough(req: Request, origin: string): boolean {
  const from = req.headers.get("origin");
  if (from !== null && from !== origin) return false;
  return credentialOf(req)?.by !== "cookie" || from === origin;
}

export interface AccountRoutes {
  answer: (req: Request, peer: string) => Promise<Response | null>;
  accounts: Accounts;
  provider: NodeProvider;
  /** The live session a request carries, if any. */
  sessionOf: (req: Request) => Promise<{ account: string } | null>;
  /** Whether the request's credential may act as `being`; a request that changes things must also pass `sameSiteEnough`. */
  mayActAs: (req: Request, being: string) => Promise<boolean>;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response => Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function cookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

type Body = Record<string, unknown>;

function str(b: Body, k: string): string {
  const v = b[k];
  if (typeof v !== "string") throw new Refused(`missing ${k}`);
  return v;
}

function optStr(b: Body, k: string): string | null {
  const v = b[k];
  return typeof v === "string" && v !== "" ? v : null;
}

/** The parts of a method a person sees about their own account; no secrets, no claims. */
function shown(m: Method): Record<string, unknown> {
  switch (m.kind) {
    case "passkey":
      return { id: m.id, kind: m.kind, added: m.added, backedUp: m.backedUp };
    case "device-key":
      return { id: m.id, kind: m.kind, added: m.added };
    case "recovery":
      return { id: m.id, kind: m.kind, added: m.added, left: m.left };
    case "email":
      return { id: m.id, kind: m.kind, added: m.added, address: m.address };
    case "oidc":
      return { id: m.id, kind: m.kind, added: m.added, issuer: m.issuer };
  }
}

export function accountRoutes(c: AccountsConfig): AccountRoutes {
  const secure = c.origin.startsWith("https:");
  const store = c.store;
  const policy = async () => {
    const e = await c.settings.effective();
    return { signups: e.signups, invites: e.invites };
  };
  const accounts = new Accounts({ store, now: c.now, makeBeing: c.makeBeing, grant: c.grant, revoke: c.revoke, policy, ...(c.paused === undefined ? {} : { paused: c.paused }) });
  const mail = async (m: Omit<Mail, "from">): Promise<void> => {
    const smtp = (await c.settings.effective()).smtp;
    if (smtp === null) throw new SmtpError(NO_MAIL);
    await c.send(smtp, { ...m, from: smtp.from });
  };
  const perClient = c.limits?.perClient ?? memoryLimiter({ burst: 30, every: 2000 });
  const recoveryLimit = c.limits?.recovery ?? memoryLimiter({ burst: 5, every: 60_000 });
  const rp = { id: new URL(c.origin).hostname, name: c.name, origin: c.origin };
  const passkeys: PasskeyNeeds = { rp, now: c.now, putOnce: store.putOnce, takeOnce: store.takeOnce, claimed: store.claimed, methods: store.methods, updateMethod: store.updateMethod };
  const deviceKeys: DeviceKeyNeeds = { origin: c.origin, now: c.now, putOnce: store.putOnce, takeOnce: store.takeOnce };
  const recovery: RecoveryNeeds = { pepper: c.pepper, now: c.now, takeClaim: store.takeClaim };
  const magic: MagicNeeds = {
    origin: c.origin,
    now: c.now,
    send: mail,
    putOnce: store.putOnce,
    takeOnce: store.takeOnce,
    perAddress: c.limits?.perAddress ?? memoryLimiter({ burst: 3, every: 5 * 60_000 }),
    perClient,
  };
  const oidc = new OidcClient({ providers: async () => (await c.settings.effective()).providers, callback: `${c.origin}/account/oidc/callback`, now: c.now, putOnce: store.putOnce, takeOnce: store.takeOnce });
  const provider = new NodeProvider({ issuer: c.origin, pepper: c.pepper, clients: async () => (await c.settings.effective()).clients, now: c.now, store });
  const needAdmin = async (req: Request) => {
    const l = await needLive(req);
    if (!(await accounts.isAdmin(l))) throw new Refused("only the node's owner and admins can change its settings", 403);
    return l;
  };
  const describeInvite = (key: string, i: Invite) => {
    const now = c.now();
    const state = i.revoked ? "revoked" : now >= i.expires ? "expired" : i.uses >= i.maxUses ? "used up" : "live";
    return { id: key, to: i.to, by: i.by === null ? null : (c.nameOf(i.by) ?? i.by), made: i.made, expires: i.expires, uses: i.uses, maxUses: i.maxUses, state };
  };

  const sessionCookie = (token: string) => `as_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(LIFETIME.session / 1000)}${secure ? "; Secure" : ""}`;
  const clearSession = `as_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure ? "; Secure" : ""}`;
  const live = (req: Request) => accounts.current(credentialOf(req)?.token ?? null);
  const needLive = async (req: Request) => {
    const l = await live(req);
    if (!l) throw new Refused("not signed in", 401);
    return l;
  };

  /** A new session for the request whose body is `b`: as the cookie, or, to a program that asked with `bearer: true`, as its token in the answer. */
  const signedInFor = (b: Body) => (r: Awaited<ReturnType<Accounts["signUp"]>>, extra: Record<string, unknown> = {}): Response => {
    if (!r.ok) return json({ ok: false, reason: r.reason }, 400);
    const body = { ok: true, being: r.being, owner: r.owner, granted: r.granted, refused: r.refused, ...extra };
    return b.bearer === true ? json({ ...body, token: r.token }) : json(body, 200, { "set-cookie": sessionCookie(r.token) });
  };

  /** Signs in by a claim, or signs up with `method` when the claim is unknown and the person gave a name. */
  const enterWith = (signedIn: ReturnType<typeof signedInFor>) => async (found: { account: string; method: string } | null, method: Method, claims: string[], signup: Body | null) => {
    if (found) return signedIn(await accounts.signIn(found), { existing: true });
    if (signup === null) return json({ ok: false, reason: "not recognised" }, 400);
    return signedIn(await accounts.signUp(method, claims, str(signup, "name").slice(0, 64), entryOf(signup)));
  };

  const signupOf = (b: Body): Body | null => (typeof b.signup === "object" && b.signup !== null ? (b.signup as Body) : null);
  const entryOf = (signup: Body): Entry => ({ invite: optStr(signup, "invite"), setup: optStr(signup, "setup") });

  const post = async (req: Request, path: string, b: Body, client: string): Promise<Response> => {
    const signedIn = signedInFor(b);
    const enter = enterWith(signedIn);
    switch (path) {
      case "device-key/challenge":
        return json({ challenge: await deviceKeyChallenge(deviceKeys) });
      case "device-key": {
        const proven = await proveDeviceKey(deviceKeys, { publicKey: b.publicKey, challenge: str(b, "challenge"), signature: str(b, "signature") });
        if (!proven.ok) return json({ ok: false, reason: "not recognised" }, 400);
        const l = await live(req);
        if (l && b.link === true) return json(await accounts.link(l, proven.method, [proven.claim]));
        return enter(await store.claimed(proven.claim), proven.method, [proven.claim], signupOf(b));
      }
      case "passkey/register-options": {
        const l = await live(req);
        return json(await registrationOptions(passkeys, optStr(b, "name") ?? "account", l ? await store.methods(l.session.account) : []));
      }
      case "passkey/register": {
        const made = await finishRegistration(passkeys, b.response as RegistrationResponseJSON);
        if (!made.ok) return json({ ok: false, reason: made.reason }, 400);
        const l = await live(req);
        if (l && b.link === true) return json(await accounts.link(l, made.method, made.claims));
        const signup = signupOf(b);
        if (signup === null) return json({ ok: false, reason: "sign up needs a name" }, 400);
        return signedIn(await accounts.signUp(made.method, made.claims, str(signup, "name").slice(0, 64), entryOf(signup)));
      }
      case "passkey/options":
        return json(await authenticationOptions(passkeys));
      case "passkey": {
        const r = await finishAuthentication(passkeys, b.response as AuthenticationResponseJSON);
        return r.ok ? signedIn(await accounts.signIn(r)) : json({ ok: false, reason: "not recognised" }, 400);
      }
      case "recovery/codes": {
        const l = await needLive(req);
        const old = (await store.methods(l.session.account)).filter((m) => m.kind === "recovery");
        const made = makeCodes(recovery);
        const linked = await accounts.link(l, made.method, made.claims);
        if (!linked.ok) return json(linked, 400);
        for (const m of old) await accounts.unlink(l, m.id);
        return json({ ok: true, codes: made.codes });
      }
      case "recovery": {
        if (!recoveryLimit.take(client, c.now())) throw new Refused("too many attempts; wait a minute", 429);
        const found = await spendCode(recovery, str(b, "code"));
        if (found) {
          const m = (await store.methods(found.account)).find((x) => x.id === found.method);
          if (m?.kind === "recovery") await store.updateMethod(found.account, { ...m, left: Math.max(0, m.left - 1) });
        }
        return signedIn(await accounts.signIn(found));
      }
      case "magic/request": {
        const l = await live(req);
        const purpose: LinkPurpose = l && b.link === true ? { do: "link", account: l.session.account } : { do: "sign-in" };
        const r = await requestLink(magic, str(b, "address"), client, purpose);
        if (r.ok) return json({ ok: true, said: "If that address can get mail from us, a link is on its way." });
        if (r.bad === "address") return json({ ok: false, reason: "That isn't an email address." }, 400);
        return json({ ok: false, reason: `The link couldn't be sent. ${r.why}`, fix: "email" }, 503);
      }
      case "magic/use": {
        const r = await useLink(magic, str(b, "token"));
        if (!r.ok) return json(r, 400);
        if (r.purpose.do === "link") {
          const l = await needLive(req);
          if (l.session.account !== r.purpose.account) throw new Refused("this link was asked for by another account", 403);
          return json(await accounts.link(l, r.method, [r.claim]));
        }
        return enter(await store.claimed(r.claim), r.method, [r.claim], signupOf(b));
      }
      case "unlink":
        return json(await accounts.unlink(await needLive(req), str(b, "method")));
      case "sign-out": {
        const l = await live(req);
        if (l) await accounts.signOut(l);
        return json({ ok: true }, 200, { "set-cookie": clearSession });
      }
      case "sign-out-everywhere":
        await accounts.signOutEverywhere(await needLive(req));
        return json({ ok: true }, 200, { "set-cookie": clearSession });
      case "invite": {
        const l = await needLive(req);
        const grants = Array.isArray(b.grants) ? (b.grants as Body[]).map((g) => ({ scope: str(g, "scope"), role: str(g, "role"), until: typeof g.until === "number" ? g.until : null })) : [];
        const lasts = typeof b.lasts === "number" ? b.lasts : LIFETIME.invite;
        const maxUses = typeof b.maxUses === "number" ? b.maxUses : 1;
        const token = await accounts.invite(l, str(b, "as"), { lasts, maxUses, grants });
        return json({ ok: true, token, link: `${c.origin}/account#invite=${token}` });
      }
      case "tokens/make": {
        const l = await needLive(req);
        const beings = b.beings === undefined || b.beings === null ? null : Array.isArray(b.beings) && b.beings.every((x): x is string => typeof x === "string") ? b.beings : null;
        if (beings === null && b.beings !== undefined && b.beings !== null) throw new Refused("beings must be a list of ids");
        const r = await accounts.makeToken(l, { label: optStr(b, "label") ?? "a program", beings, lasts: typeof b.lasts === "number" ? b.lasts : LIFETIME.token, admin: b.admin === true });
        return json(r, r.ok ? 200 : 400);
      }
      case "tokens":
        return json({ ok: true, tokens: await accounts.tokens(await needLive(req)) });
      case "tokens/revoke":
        return json((await accounts.revokeToken(await needLive(req), str(b, "id"))) ? { ok: true } : { ok: false, reason: "There's no such token." });
      case "invite/about":
        return json(await accounts.about(str(b, "token")));
      case "invite/accept": {
        const r = await accounts.accept(await needLive(req), str(b, "token"));
        return json(r, r.ok ? 200 : 400);
      }
      case "invite/revoke":
        await accounts.revokeInvite(await needLive(req), str(b, "token"));
        return json({ ok: true });
      case "node/settings":
        await needAdmin(req);
        return json({ ok: true, settings: await c.settings.shown(), origin: c.origin, version: c.version, update: null });
      case "node/change": {
        await needAdmin(req);
        if (typeof b.change !== "object" || b.change === null) throw new Refused("no change given");
        // The change is the browser's JSON: a field of the wrong type is refused, not a server error.
        const r = await c.settings.change(b.change as Change).catch((e: unknown) => {
          if (e instanceof TypeError) return { ok: false as const, reason: "That change isn't well formed." };
          throw e;
        });
        return json(r, r.ok ? 200 : 400);
      }
      case "node/smtp/test": {
        await needAdmin(req);
        const to = str(b, "to").trim();
        try {
          await mail({ to, subject: "A test from this node", text: `This node can send email. It was sent from the node's settings page at ${c.origin}.` });
          return json({ ok: true });
        } catch (e) {
          if (e instanceof SmtpError) return json({ ok: false, reason: e.message }, 502);
          throw e;
        }
      }
      case "node/provider/test": {
        await needAdmin(req);
        const p = (await c.settings.effective()).providers.find((x) => x.id === str(b, "id"));
        if (!p) return json({ ok: false, reason: "There's no such provider; save it first." }, 404);
        const r = await oidc.check(p);
        return json(r, r.ok ? 200 : 502);
      }
      case "node/invites": {
        await needAdmin(req);
        return json({ ok: true, invites: (await store.invites()).map((x) => describeInvite(x.key, x.invite)) });
      }
      case "node/invite/revoke":
        await accounts.revokeById(await needLive(req), str(b, "id"));
        return json({ ok: true });
      case "node/members": {
        const l = await needAdmin(req);
        const owner = await store.owner();
        const admins = new Set(await store.admins());
        const all = await store.accounts();
        return json({
          ok: true,
          members: all
            .sort((x, y) => x.created - y.created)
            .map((a) => ({ id: a.id, joined: a.created, names: a.beings.map((being) => c.nameOf(being) ?? being), role: a.id === owner ? "owner" : admins.has(a.id) ? "admin" : "member", you: a.id === l.session.account })),
        });
      }
      case "node/remove": {
        const r = await accounts.remove(await needLive(req), str(b, "account"));
        if (!r.ok) return json(r, 403);
        const shownGrant = (g: { scope: string; role: string }) => ({ role: g.role, scope: g.scope, name: c.nameOf(g.scope) });
        return json({ ok: true, revoked: r.revoked.map(shownGrant), refused: r.refused.map((g) => ({ ...shownGrant(g), reason: g.reason })) });
      }
      case "node/admin": {
        const l = await needLive(req);
        if (!(await accounts.isOwner(l))) throw new Refused("only the node's owner makes or removes admins", 403);
        const account = str(b, "account");
        if (account === l.session.account) throw new Refused("the owner is always an admin");
        if ((await store.account(account)) === null) throw new Refused("no such member", 404);
        await store.setAdmin(account, b.admin === true);
        return json({ ok: true });
      }
      default:
        return json({ error: "not found" }, 404);
    }
  };

  const me = async (req: Request): Promise<Response> => {
    const l = await live(req);
    const e = await c.settings.effective();
    const providers = e.providers.map((p) => ({ id: p.id, name: p.name }));
    const mailer = e.smtp !== null;
    if (!l) return json({ signedIn: false, providers, signups: e.signups, mail: mailer });
    const a = await store.account(l.session.account);
    return json({
      signedIn: true,
      providers,
      signups: e.signups,
      mail: mailer,
      custody: "node",
      owner: await accounts.isOwner(l),
      admin: await accounts.isAdmin(l),
      mayInvite: await accounts.mayInvite(l),
      names: (a?.beings ?? []).map((being) => c.nameOf(being) ?? being),
      beings: a?.beings ?? [],
      methods: (await store.methods(l.session.account)).map(shown),
      session: { method: l.session.method, expires: l.session.expires, idleUntil: l.session.idleUntil },
    });
  };

  const consent = (asked: Extract<Awaited<ReturnType<NodeProvider["ask"]>>, { ok: true }>, query: string) =>
    new Response(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Sign in to ${escape(asked.client.name)}</title><style>${CONSENT_CSS}</style><main class="account"><h1>Sign in to ${escape(asked.client.name)}?</h1><p>${escape(asked.client.name)} will get an id for you that only it uses. It gets no name and no email.</p><form method="post" action="/oauth/authorize?${escape(query)}"><button name="decision" value="allow">Continue</button> <button name="decision" value="deny">Cancel</button></form></main>`,
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'" } },
    );

  const oauth = async (req: Request, url: URL): Promise<Response | null> => {
    switch (url.pathname) {
      case "/.well-known/openid-configuration":
        return json(provider.discovery());
      case "/oauth/jwks":
        return json(await provider.jwks());
      case "/oauth/authorize": {
        const asked = await provider.ask(url.searchParams);
        if (!asked.ok) return asked.redirect === null ? json({ error: asked.error }, 400) : Response.redirect(asked.redirect, 302);
        const l = await live(req);
        if (!l) return Response.redirect(`${c.origin}/account?next=${encodeURIComponent(url.pathname + url.search)}`, 302);
        if (req.method === "GET") return consent(asked, url.searchParams.toString());
        if (req.method !== "POST" || !sameSiteEnough(req, c.origin)) return json({ error: "cross-site request refused" }, 403);
        const form = new URLSearchParams(await req.text());
        if (form.get("decision") !== "allow") {
          const back = new URL(asked.redirectUri);
          back.searchParams.set("error", "access_denied");
          if (asked.state !== null) back.searchParams.set("state", asked.state);
          back.searchParams.set("iss", c.origin);
          return Response.redirect(back.href, 302);
        }
        return Response.redirect(await provider.approve(asked, l.session.account, l.session.authAt), 302);
      }
      case "/oauth/token": {
        if (req.method !== "POST") return json({ error: "invalid_request" }, 405);
        try {
          return json(await provider.token(new URLSearchParams(await req.text()), req.headers.get("authorization")), 200, { pragma: "no-cache" });
        } catch (e) {
          if (e instanceof ProviderError) return json({ error: e.error, error_description: e.message }, e.status);
          throw e;
        }
      }
      case "/oauth/userinfo": {
        const info = await provider.userinfo(req.headers.get("authorization"));
        return info ? json(info) : json({ error: "invalid_token" }, 401, { "www-authenticate": 'Bearer error="invalid_token"' });
      }
      case "/oauth/revoke": {
        if (req.method !== "POST") return json({ error: "invalid_request" }, 405);
        try {
          await provider.revoke(new URLSearchParams(await req.text()), req.headers.get("authorization"));
          return new Response(null, { status: 200 });
        } catch (e) {
          if (e instanceof ProviderError) return json({ error: e.error }, e.status);
          throw e;
        }
      }
      default:
        return null;
    }
  };

  const oidcRoutes = async (req: Request, url: URL): Promise<Response | null> => {
    const start = /^\/account\/oidc\/start\/([\w-]+)$/.exec(url.pathname);
    if (start?.[1] !== undefined) {
      const l = await live(req);
      const purpose = l && url.searchParams.get("link") === "1" ? { do: "link" as const, account: l.session.account } : { do: "sign-in" as const };
      const name = url.searchParams.get("name");
      let started: Awaited<ReturnType<OidcClient["start"]>>;
      try {
        started = await oidc.start(start[1], purpose);
      } catch (e) {
        if (e instanceof OidcError) return Response.redirect(`${c.origin}/account#error=${encodeURIComponent(`Signing in with that provider can't start: ${e.message}`)}`, 302);
        throw e;
      }
      const { redirect, browser } = started;
      await store.putOnce(`oidc-signup:${digest(browser)}`, { name, invite: url.searchParams.get("invite"), setup: url.searchParams.get("setup") }, c.now() + LIFETIME.oidcFlow);
      return new Response(null, { status: 302, headers: { location: redirect, "set-cookie": `as_flow=${browser}; HttpOnly; SameSite=Lax; Path=/account/oidc/callback; Max-Age=600${secure ? "; Secure" : ""}`, "cache-control": "no-store" } });
    }
    const back = /^\/account\/oidc\/callback\/([\w-]+)$/.exec(url.pathname);
    if (back?.[1] === undefined) return null;
    const browser = cookie(req, "as_flow");
    const done = (to: string, extra: string[] = []) => {
      const h = new Headers({ location: to, "cache-control": "no-store" });
      h.append("set-cookie", `as_flow=; HttpOnly; SameSite=Lax; Path=/account/oidc/callback; Max-Age=0${secure ? "; Secure" : ""}`);
      for (const e of extra) h.append("set-cookie", e);
      return new Response(null, { status: 302, headers: h });
    };
    let who: Awaited<ReturnType<OidcClient["finish"]>>;
    try {
      who = await oidc.finish(back[1], url, browser);
    } catch (e) {
      if (e instanceof OidcError) return done(`/account#error=${encodeURIComponent(e.message)}`);
      throw e;
    }
    const signup = browser === null ? null : ((await store.takeOnce(`oidc-signup:${digest(browser)}`, c.now())) as { name: string | null; invite: string | null; setup: string | null } | null);
    const method: Method = { kind: "oidc", id: crypto.randomUUID(), added: c.now(), issuer: who.issuer, subject: who.subject };
    if (who.purpose.do === "link") {
      const l = await live(req);
      if (l?.session.account !== who.purpose.account) return done("/account#error=signed%20out%20before%20linking");
      const r = await accounts.link(l, method, [who.claim]);
      return done(r.ok ? "/account#linked" : `/account#error=${encodeURIComponent(r.reason)}`);
    }
    const found = await store.claimed(who.claim);
    const r = found ? await accounts.signIn(found) : signup?.name != null ? await accounts.signUp(method, [who.claim], signup.name.slice(0, 64), { invite: signup.invite, setup: signup.setup }) : { ok: false as const, reason: "no account yet: give a name to sign up" };
    return r.ok ? done("/account#signed-in", [sessionCookie(r.token)]) : done(`/account#error=${encodeURIComponent(r.reason)}`);
  };

  const answer = async (req: Request, peer: string): Promise<Response | null> => {
    const url = new URL(req.url);
    const client = c.clientOf(req, peer);
    try {
      const o = await oauth(req, url);
      if (o) return o;
      if (url.pathname.startsWith("/account/oidc/")) return await oidcRoutes(req, url);
      if (req.method === "GET" && isAccountPage(url.pathname)) {
        const page = c.shell();
        const headers = new Headers(page.headers);
        for (const [k, v] of Object.entries(ACCOUNT_PAGE_HEADERS)) headers.set(k, v);
        return new Response(page.body, { status: page.status, headers });
      }
      if (url.pathname === "/account/api/me") return await me(req);
      if (!url.pathname.startsWith("/account/api/")) return null;
      if (req.method !== "POST") return json({ error: "POST only" }, 405);
      if (!sameSiteEnough(req, c.origin) || req.headers.get("content-type")?.startsWith("application/json") !== true) return json({ error: "cross-site request refused" }, 403);
      if (!perClient.take(client, c.now())) return json({ error: "too many requests" }, 429, { "retry-after": "2" });
      const body: unknown = await req.json();
      if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Refused("expected a JSON object");
      return await post(req, url.pathname.slice("/account/api/".length), body as Body, client);
    } catch (e) {
      if (e instanceof Refused) return json({ ok: false, reason: e.message }, e.status);
      if (e instanceof AccountError) return json({ ok: false, reason: e.message }, 403);
      if (e instanceof SyntaxError) return json({ ok: false, reason: "bad JSON" }, 400);
      throw e;
    }
  };

  return {
    answer,
    accounts,
    provider,
    sessionOf: async (req) => {
      const l = await live(req);
      return l ? { account: l.session.account } : null;
    },
    mayActAs: async (req, being) => {
      if (req.method !== "GET" && req.method !== "HEAD" && !sameSiteEnough(req, c.origin)) return false;
      const l = await live(req);
      return l !== null && (await accounts.mayActAs(l, being));
    },
  };
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => `&#${String(ch.charCodeAt(0))};`);
}

const NO_MAIL = "This node has no mail server set up, so it can't send email.";

const CONSENT_CSS =
  "body{margin:0;font-family:system-ui,sans-serif;background:Canvas;color:CanvasText;color-scheme:light dark}.account{max-width:26rem;margin:3rem auto;padding:0 16px;display:grid;gap:1rem}.account h1{margin:0;font-size:1.25rem}.account button{font:inherit;padding:.55rem .9rem;border-radius:999px;border:1px solid GrayText;cursor:pointer}";
