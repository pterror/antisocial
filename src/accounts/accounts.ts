/**
 * Accounts on a node: signing up, signing in by any method an account has, linking and unlinking
 * methods, sessions, and invites. Each method's module proves who someone is and hands back a
 * method and the claims that find it; this module turns that into an account and a session and knows
 * nothing about how any method works.
 *
 * Invariants:
 * - A session token is shown once, to the browser; the store keeps only its digest.
 * - A session is live while it's before its absolute and idle ends and its epoch is the account's.
 *   Signing out everywhere raises the epoch, which ends every session and every token made from one
 *   in one write, however many there are.
 * - An account always has at least one method. Unlinking a method ends the sessions it made.
 * - Linking or unlinking needs a sign-in within `FRESH`, so a stolen old session can't add a way in.
 */
import { digest, secret } from "./tokens.ts";
import type { AccountStore, Claim, Invite, Method, Session } from "./store.ts";

export const DAY = 24 * 60 * 60 * 1000;

/** *Provisional* lifetimes, in ms. */
export const LIFETIME = { session: 30 * DAY, idle: 14 * DAY, fresh: 15 * 60 * 1000 } as const;

export type Grant = (as: string, scope: string, principal: string, role: string, until: number | null) => Promise<{ ok: true } | { ok: false; reason: string }>;

export interface AccountsNeeds {
  store: AccountStore;
  now: () => number;
  /** Makes a being the node holds for a new account, and answers its id. */
  makeBeing: (name: string) => Promise<string>;
  /** Grants a role as a being the node holds. */
  grant: Grant;
  /** *Provisional:* whether anyone may sign up, or only with an invite. */
  signups: "open" | "invite";
}

export type Signed = { ok: true; account: string; token: string; being: string; granted: string[]; refused: string[] } | { ok: false; reason: string };
export interface Live {
  key: string;
  session: Session;
}

export class AccountError extends Error {}

export class Accounts {
  constructor(private readonly n: AccountsNeeds) {}

  get store(): AccountStore {
    return this.n.store;
  }

  /** A new account with its first method and one being, named by the person. */
  async signUp(first: Method, claims: Claim[], name: string, invite: string | null): Promise<Signed> {
    const now = this.n.now();
    if (this.n.signups === "invite" && invite === null) return { ok: false, reason: "this node signs up by invite only" };
    for (const c of claims) if (await this.n.store.claimed(c)) return { ok: false, reason: "that is already linked to an account" };
    const inviteKey = invite === null ? null : `invite:${digest(invite)}`;
    let used: Invite | null = null;
    if (inviteKey !== null) {
      const u = await this.n.store.useInvite(inviteKey, now);
      if (!u.ok) return { ok: false, reason: `invite ${u.reason}` };
      used = u.invite;
    }
    const id = secret(16);
    if (!(await this.n.store.createAccount({ id, created: now, beings: [], epoch: 0 }, first, claims))) {
      if (inviteKey !== null) await this.n.store.unuseInvite(inviteKey);
      return { ok: false, reason: "that is already linked to an account" };
    }
    const being = await this.n.makeBeing(name);
    await this.n.store.addBeing(id, being);
    const granted: string[] = [];
    const refused: string[] = [];
    if (used) {
      for (const g of used.grants) {
        const r = await this.n.grant(used.by, g.scope, being, g.role, g.until);
        (r.ok ? granted : refused).push(`${g.role}@${g.scope}`);
      }
    }
    return { ok: true, account: id, token: await this.startSession(id, first.id, now), being, granted, refused };
  }

  /** A session for whoever a method's module found. */
  async signIn(found: { account: string; method: string } | null): Promise<Signed> {
    if (!found) return { ok: false, reason: "not recognised" };
    const account = await this.n.store.account(found.account);
    if (!account) return { ok: false, reason: "not recognised" };
    const now = this.n.now();
    return { ok: true, account: account.id, token: await this.startSession(account.id, found.method, now), being: account.beings[0] ?? "", granted: [], refused: [] };
  }

  private async startSession(account: string, method: string, now: number): Promise<string> {
    const a = await this.n.store.account(account);
    const token = secret();
    await this.n.store.putSession(`session:${digest(token)}`, { account, method, created: now, authAt: now, expires: now + LIFETIME.session, idleUntil: now + LIFETIME.idle, epoch: a?.epoch ?? 0 });
    return token;
  }

  /** The live session a token names, its idle end moved on; null for anything else. */
  async current(token: string | null): Promise<Live | null> {
    if (token === null || token === "") return null;
    const key = `session:${digest(token)}`;
    const s = await this.n.store.session(key);
    if (!s) return null;
    const now = this.n.now();
    const a = await this.n.store.account(s.account);
    if (!a || now >= s.expires || now >= s.idleUntil || s.epoch !== a.epoch) {
      await this.n.store.dropSession(key);
      return null;
    }
    const moved = { ...s, idleUntil: Math.min(s.expires, now + LIFETIME.idle) };
    await this.n.store.putSession(key, moved);
    return { key, session: moved };
  }

  async signOut(live: Live): Promise<void> {
    await this.n.store.dropSession(live.key);
  }

  async signOutEverywhere(live: Live): Promise<void> {
    await this.n.store.bumpEpoch(live.session.account);
    for (const k of await this.n.store.sessionsOf(live.session.account)) await this.n.store.dropSession(k);
  }

  /** Whether the session's account may act as `being` through the node. */
  async mayActAs(live: Live, being: string): Promise<boolean> {
    return (await this.n.store.account(live.session.account))?.beings.includes(being) === true;
  }

  private fresh(live: Live): void {
    if (this.n.now() - live.session.authAt > LIFETIME.fresh) throw new AccountError("sign in again to change how you sign in");
  }

  async link(live: Live, method: Method, claims: Claim[]): Promise<{ ok: true } | { ok: false; reason: string }> {
    this.fresh(live);
    return (await this.n.store.addMethod(live.session.account, method, claims)) ? { ok: true } : { ok: false, reason: "that is already linked to an account" };
  }

  async unlink(live: Live, method: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    this.fresh(live);
    if (!(await this.n.store.removeMethod(live.session.account, method))) return { ok: false, reason: "an account keeps at least one way to sign in" };
    for (const k of await this.n.store.sessionsOf(live.session.account)) {
      if ((await this.n.store.session(k))?.method === method) await this.n.store.dropSession(k);
    }
    return { ok: true };
  }

  /**
   * An invite from one of the session's beings: single-use when `maxUses` is 1. Its grants are made
   * as that being when someone signs up with it, so they need the being to hold admin then.
   */
  async invite(live: Live, as: string, o: { lasts: number; maxUses: number; grants: Invite["grants"] }): Promise<string> {
    if (!(await this.mayActAs(live, as))) throw new AccountError("you can't invite as that being");
    if (!(o.lasts > 0) || !Number.isInteger(o.maxUses) || o.maxUses < 1) throw new AccountError("an invite needs a positive lifetime and use limit");
    const token = secret();
    await this.n.store.putInvite(`invite:${digest(token)}`, { by: as, expires: this.n.now() + o.lasts, uses: 0, maxUses: o.maxUses, grants: o.grants, revoked: false });
    return token;
  }

  async revokeInvite(live: Live, token: string): Promise<void> {
    const key = `invite:${digest(token)}`;
    const i = await this.n.store.invite(key);
    if (!i || !(await this.mayActAs(live, i.by))) throw new AccountError("not your invite");
    await this.n.store.revokeInvite(key);
  }
}
