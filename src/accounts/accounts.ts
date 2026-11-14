/**
 * Accounts on a node: signing up, signing in by any method an account has, linking and unlinking
 * methods, sessions, invites, and the node's owner. Each method's module proves who someone is and
 * hands back a method and the claims that find it; this module turns that into an account and a
 * session and knows nothing about how any method works.
 *
 * Invariants:
 * - A session token is shown once, to whoever signed in (as a cookie, or in the answer to a program
 *   that asked for it); the store keeps only its digest.
 * - A token a program holds is a session too, limited to some of the account's beings and, unless it
 *   says otherwise, without the account's rights over the node; one made from another is never wider
 *   or longer-lived than it. It has no idle end.
 * - A session is live while it's before its absolute and idle ends and its epoch is the account's.
 *   Signing out everywhere raises the epoch, which ends every session and every token made from one
 *   in one write, however many there are.
 * - An account always has at least one method. Unlinking a method ends the sessions it made.
 * - Linking or unlinking needs a sign-in within `LIFETIME.fresh`, so a stolen old session can't add a way in.
 * - A method is found only by its own claims. Nothing a provider reports about a person (an email
 *   address, verified or not) finds or links an account.
 * - A setup link exists only while the node has no owner. There's one at a time: making one cancels
 *   the one before. Opening it makes its account the owner and spends it.
 */
import { LIFETIME } from "./lifetimes.ts";
import { digest, secret } from "./tokens.ts";
import type { AccountStore, Claim, Invite, Method, Received, Removal, Session, TokenLimits } from "./store.ts";
import type { Signups, WhoInvites } from "./settings.ts";

export { DAY, LIFETIME } from "./lifetimes.ts";

export type Grant = (as: string, scope: string, principal: string, role: string, until: number | null) => Promise<{ ok: true } | { ok: false; reason: string }>;
export type Revoke = (as: string, scope: string, principal: string, role: string) => Promise<{ ok: true } | { ok: false; reason: string }>;

export interface AccountsNeeds {
  store: AccountStore;
  now: () => number;
  /** Makes a being the node holds for a new account, and answers its id. */
  makeBeing: (name: string) => Promise<string>;
  /** Grants a role as a being, through whichever device on the node holds its key. */
  grant: Grant;
  /** Revokes a role as a being, through whichever device on the node holds its key; never a ban. */
  revoke: Revoke;
  /** Whether anyone may sign up or only with an invite (or the setup link), and who may make invites to the node; read at each use. */
  policy: () => Promise<{ signups: Signups; invites: WhoInvites }>;
  /** Whether invites to a space are paused now; an invite granting roles on a paused space can't be used. None is, where absent. */
  paused?: (scope: string) => boolean;
}

/** What a signup comes in by, besides its method: nothing, an invite, or the setup link. */
export interface Entry {
  invite: string | null;
  setup: string | null;
}

export type Signed = { ok: true; account: string; token: string; being: string; owner: boolean; granted: string[]; refused: string[] } | { ok: false; reason: string };
export interface Live {
  key: string;
  session: Session;
}

export interface InviteOptions {
  lasts: number;
  maxUses: number;
  grants: Invite["grants"];
  to: string | null;
}

export class AccountError extends Error {}

const REMOVAL_REFUSED: Record<Extract<Removal, { removed: false }>["reason"], string> = {
  unknown: "There's no such member.",
  owner: "Nobody can remove the node's owner.",
  admin: "Only the node's owner can remove an admin.",
};

const setupKey = (token: string) => `setup:${digest(token)}`;
const inviteKey = (token: string) => `invite:${digest(token)}`;

export class Accounts {
  constructor(private readonly n: AccountsNeeds) {}

  get store(): AccountStore {
    return this.n.store;
  }

  async signups(): Promise<Signups> {
    return (await this.n.policy()).signups;
  }

  /** A new setup link's token, cancelling any before it; null once the node has an owner. */
  async setupLink(): Promise<string | null> {
    const token = secret();
    return (await this.n.store.putSetup(setupKey(token))) ? token : null;
  }

  /** A new account with its first method and one being, named by the person. */
  async signUp(first: Method, claims: Claim[], name: string, entry: Entry): Promise<Signed> {
    const now = this.n.now();
    if ((await this.n.policy()).signups === "invite" && entry.invite === null && entry.setup === null) return { ok: false, reason: "this node signs up by invite only" };
    for (const c of claims) if (await this.n.store.claimed(c)) return { ok: false, reason: "that is already linked to an account" };
    const id = secret(16);
    const setup = entry.setup === null ? null : setupKey(entry.setup);
    if (setup !== null && !(await this.n.store.claimSetup(setup, id))) return { ok: false, reason: "this setup link is no longer good" };
    const invite = setup === null && entry.invite !== null ? inviteKey(entry.invite) : null;
    let used: Invite | null = null;
    if (invite !== null) {
      const paused = await this.pausedFor(invite);
      if (paused !== null) return { ok: false, reason: paused };
      const u = await this.n.store.useInvite(invite, now);
      if (!u.ok) return { ok: false, reason: `invite ${u.reason}` };
      used = u.invite;
    }
    if (!(await this.n.store.createAccount({ id, created: now, beings: [], epoch: 0 }, first, claims))) {
      if (invite !== null) await this.n.store.unuseInvite(invite);
      if (setup !== null) await this.n.store.releaseSetup(setup, id);
      return { ok: false, reason: "that is already linked to an account" };
    }
    const being = await this.n.makeBeing(name);
    await this.n.store.addBeing(id, being);
    const { granted, refused } = used ? await this.grants(used, id, being) : { granted: [], refused: [] };
    return { ok: true, account: id, token: await this.startSession(id, first.id, now), being, owner: setup !== null, granted, refused };
  }

  /** Uses an invite for an account that already exists: its grants go to the account's first being. */
  async accept(live: Live, token: string): Promise<{ ok: true; granted: string[]; refused: string[] } | { ok: false; reason: string }> {
    const a = await this.n.store.account(live.session.account);
    const being = a?.beings[0];
    if (being === undefined) return { ok: false, reason: "this account has no being to join as" };
    if (!(await this.mayActAs(live, being))) return { ok: false, reason: "this token can't act as the being an invite joins with" };
    const paused = await this.pausedFor(inviteKey(token));
    if (paused !== null) return { ok: false, reason: paused };
    const u = await this.n.store.useInvite(inviteKey(token), this.n.now());
    if (!u.ok) return { ok: false, reason: `invite ${u.reason}` };
    return { ok: true, ...(await this.grants(u.invite, live.session.account, being)) };
  }

  /** Why the invite under `key` can't be used now, if a space it grants roles on has its invites paused; null when it can. */
  private async pausedFor(key: string): Promise<string | null> {
    const i = await this.n.store.invite(key);
    const paused = this.n.paused;
    if (i === null || paused === undefined || !i.grants.some((g) => paused(g.scope))) return null;
    return `invites to ${i.to ?? "that space"} are paused for now`;
  }

  private async grants(i: Invite, account: string, being: string): Promise<{ granted: string[]; refused: string[] }> {
    const granted: string[] = [];
    const refused: string[] = [];
    for (const g of i.grants) {
      const by = i.by;
      const r = by === null ? ({ ok: false, reason: "the operator holds no role to grant" } as const) : await this.n.grant(by, g.scope, being, g.role, g.until);
      if (r.ok && by !== null && !(await this.n.store.addReceived(account, { being, by, scope: g.scope, role: g.role }))) {
        // Removed while this was being granted: the removal never saw it, so it's taken back here.
        await this.n.revoke(by, g.scope, being, g.role);
        refused.push(`${g.role}@${g.scope}`);
        continue;
      }
      (r.ok ? granted : refused).push(`${g.role}@${g.scope}`);
    }
    return { granted, refused };
  }

  /**
   * Removes a member's account from the node: who may is the node's owner and admins; nobody removes
   * the owner or themselves, and only the owner removes an admin. Every session and provider token
   * of the account ends with it, and its methods' claims are freed, so none of them signs in to it
   * again. Then each role its beings received through invites is revoked as the being that granted
   * it, judged by the core; a revoke it refuses is answered with why.
   */
  async remove(live: Live, account: string): Promise<{ ok: true; revoked: Received[]; refused: (Received & { reason: string })[] } | { ok: false; reason: string }> {
    if (!(await this.isAdmin(live))) throw new AccountError("only the node's owner and admins remove members");
    if (account === live.session.account) return { ok: false, reason: "You can't remove your own account here." };
    const r = await this.n.store.removeAccount(account, await this.isOwner(live));
    if (!r.removed) return { ok: false, reason: REMOVAL_REFUSED[r.reason] };
    for (const k of await this.n.store.sessionsOf(account)) await this.n.store.dropSession(k);
    const revoked: Received[] = [];
    const refused: (Received & { reason: string })[] = [];
    for (const g of r.received) {
      const done = await this.n.revoke(g.by, g.scope, g.being, g.role);
      if (done.ok) revoked.push(g);
      else refused.push({ ...g, reason: done.reason });
    }
    return { ok: true, revoked, refused };
  }

  /** What an invite is to, for the page that opens it, without using it. */
  async about(token: string): Promise<{ live: boolean; to: string | null }> {
    const i = await this.n.store.invite(inviteKey(token));
    return { live: i !== null && !i.revoked && this.n.now() < i.expires && i.uses < i.maxUses, to: i?.to ?? null };
  }

  /** A session for whoever a method's module found. */
  async signIn(found: { account: string; method: string } | null): Promise<Signed> {
    if (!found) return { ok: false, reason: "not recognised" };
    const account = await this.n.store.account(found.account);
    if (!account) return { ok: false, reason: "not recognised" };
    const now = this.n.now();
    return { ok: true, account: account.id, token: await this.startSession(account.id, found.method, now), being: account.beings[0] ?? "", owner: (await this.n.store.owner()) === account.id, granted: [], refused: [] };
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
    if (s.token !== undefined) return { key, session: s };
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
    const limit = live.session.token?.beings ?? null;
    if (limit !== null && !limit.includes(being)) return false;
    return (await this.n.store.account(live.session.account))?.beings.includes(being) === true;
  }

  /** Whether the session may use its account's rights over the node: any sign-in may, a token only if made with them. */
  private nodeRights(live: Live): boolean {
    return live.session.token?.admin ?? true;
  }

  async isOwner(live: Live): Promise<boolean> {
    return this.nodeRights(live) && (await this.n.store.owner()) === live.session.account;
  }

  /** The owner, or an account the owner made an admin: who may change the node's settings. */
  async isAdmin(live: Live): Promise<boolean> {
    return (await this.isOwner(live)) || (this.nodeRights(live) && (await this.n.store.admins()).includes(live.session.account));
  }

  /**
   * A token for a program to act with, as the account or some of its beings, until `lasts` from
   * now. It's never wider than the session making it: its beings are among the session's, it has
   * the node rights only if the session does, and it ends no later than a token making it.
   */
  async makeToken(live: Live, o: { label: string; beings: string[] | null; lasts: number; admin: boolean }): Promise<{ ok: true; token: string; id: string; expires: number } | { ok: false; reason: string }> {
    const a = await this.n.store.account(live.session.account);
    if (!a) return { ok: false, reason: "not recognised" };
    if (!(o.lasts > 0) || o.lasts > LIFETIME.tokenMost) return { ok: false, reason: "A token lasts more than no time and at most a year." };
    const mine = live.session.token?.beings ?? null;
    if (o.beings?.some((b) => !a.beings.includes(b) || (mine !== null && !mine.includes(b)))) return { ok: false, reason: "A token can act only as beings you can act as here." };
    if (o.admin && !this.nodeRights(live)) return { ok: false, reason: "This token can't make one with rights over the node." };
    const now = this.n.now();
    const expires = Math.min(now + o.lasts, live.session.token === undefined ? Infinity : live.session.expires);
    const limits: TokenLimits = { id: secret(12), label: o.label.slice(0, 64), beings: o.beings ?? mine, admin: o.admin };
    const token = secret();
    await this.n.store.putSession(`session:${digest(token)}`, { account: a.id, method: `token:${limits.id}`, created: now, authAt: live.session.authAt, expires, idleUntil: expires, epoch: a.epoch, token: limits });
    return { ok: true, token, id: limits.id, expires };
  }

  /** The account's live tokens, without their secrets. */
  async tokens(live: Live): Promise<(TokenLimits & { created: number; expires: number })[]> {
    this.wholeAccount(live);
    const out: (TokenLimits & { created: number; expires: number })[] = [];
    for (const k of await this.n.store.sessionsOf(live.session.account)) {
      const s = await this.n.store.session(k);
      if (s?.token !== undefined && s.expires > this.n.now()) out.push({ ...s.token, created: s.created, expires: s.expires });
    }
    return out.sort((x, y) => x.created - y.created);
  }

  async revokeToken(live: Live, id: string): Promise<boolean> {
    this.wholeAccount(live);
    for (const k of await this.n.store.sessionsOf(live.session.account)) {
      if ((await this.n.store.session(k))?.token?.id === id) {
        await this.n.store.dropSession(k);
        return true;
      }
    }
    return false;
  }

  /** Managing the account's tokens takes a session that may act as the whole account, not a token limited to some of its beings. */
  private wholeAccount(live: Live): void {
    if ((live.session.token?.beings ?? null) !== null) throw new AccountError("a token limited to some beings can't manage the account's tokens");
  }

  async mayInvite(live: Live): Promise<boolean> {
    const { invites } = await this.n.policy();
    return invites === "members" || (invites === "admins" ? await this.isAdmin(live) : await this.isOwner(live));
  }

  /** Revokes any invite to the node, whoever made it; for the node's admins. */
  async revokeById(live: Live, key: string): Promise<void> {
    if (!(await this.isAdmin(live))) throw new AccountError("only the node's owner and admins manage its invites");
    if (!key.startsWith("invite:") || (await this.n.store.invite(key)) === null) throw new AccountError("no such invite");
    await this.n.store.revokeInvite(key);
  }

  private fresh(live: Live): void {
    this.wholeAccount(live);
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

  /** An invite to the node from one of the session's beings, if the node lets this account make one. */
  async invite(live: Live, as: string, o: Omit<InviteOptions, "to">): Promise<string> {
    if (!(await this.mayActAs(live, as))) throw new AccountError("you can't invite as that being");
    if (!(await this.mayInvite(live))) throw new AccountError((await this.n.policy()).invites === "owner" ? "only the node's owner makes invites here" : "only the node's owner and admins make invites here");
    return this.mint(as, { ...o, to: null });
  }

  /**
   * An invite with no check of who's making it, for a caller that has already decided `by` may: the
   * operator (`by` null), or a space's admin. Grants are made as `by` when the invite is used, so
   * they need `by` to hold the roles to grant them then. Single-use when `maxUses` is 1.
   */
  async mint(by: string | null, o: InviteOptions): Promise<string> {
    if (!(o.lasts > 0) || !Number.isInteger(o.maxUses) || o.maxUses < 1) throw new AccountError("an invite needs a positive lifetime and use limit");
    const token = secret();
    await this.n.store.putInvite(inviteKey(token), { by, to: o.to, expires: this.n.now() + o.lasts, uses: 0, maxUses: o.maxUses, grants: o.grants, revoked: false, made: this.n.now() });
    return token;
  }

  async revokeInvite(live: Live, token: string): Promise<void> {
    const key = inviteKey(token);
    const i = await this.n.store.invite(key);
    if (i?.by == null || !(await this.mayActAs(live, i.by))) throw new AccountError("not your invite");
    await this.n.store.revokeInvite(key);
  }
}
