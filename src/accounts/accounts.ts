/**
 * Accounts on a node: signing up, signing in by any method an account has, linking and unlinking
 * methods, sessions, invites, and the node's owner. Each method's module proves who someone is and
 * hands back a method and the claims that find it; this module turns that into an account and a
 * session and knows nothing about how any method works.
 *
 * Invariants:
 * - A session token is shown once, to the browser; the store keeps only its digest.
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
import type { AccountStore, Claim, Invite, Method, Session } from "./store.ts";
import type { Signups, WhoInvites } from "./settings.ts";

export { DAY, LIFETIME } from "./lifetimes.ts";

export type Grant = (as: string, scope: string, principal: string, role: string, until: number | null) => Promise<{ ok: true } | { ok: false; reason: string }>;

export interface AccountsNeeds {
  store: AccountStore;
  now: () => number;
  /** Makes a being the node holds for a new account, and answers its id. */
  makeBeing: (name: string) => Promise<string>;
  /** Grants a role as a being, through whichever device on the node holds its key. */
  grant: Grant;
  /** Whether anyone may sign up or only with an invite (or the setup link), and who may make invites to the node; read at each use. */
  policy: () => Promise<{ signups: Signups; invites: WhoInvites }>;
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
    const { granted, refused } = used ? await this.grants(used, being) : { granted: [], refused: [] };
    return { ok: true, account: id, token: await this.startSession(id, first.id, now), being, owner: setup !== null, granted, refused };
  }

  /** Uses an invite for an account that already exists: its grants go to the account's first being. */
  async accept(live: Live, token: string): Promise<{ ok: true; granted: string[]; refused: string[] } | { ok: false; reason: string }> {
    const a = await this.n.store.account(live.session.account);
    const being = a?.beings[0];
    if (being === undefined) return { ok: false, reason: "this account has no being to join as" };
    const u = await this.n.store.useInvite(inviteKey(token), this.n.now());
    if (!u.ok) return { ok: false, reason: `invite ${u.reason}` };
    return { ok: true, ...(await this.grants(u.invite, being)) };
  }

  private async grants(i: Invite, being: string): Promise<{ granted: string[]; refused: string[] }> {
    const granted: string[] = [];
    const refused: string[] = [];
    for (const g of i.grants) {
      const r = i.by === null ? ({ ok: false, reason: "the operator holds no role to grant" } as const) : await this.n.grant(i.by, g.scope, being, g.role, g.until);
      (r.ok ? granted : refused).push(`${g.role}@${g.scope}`);
    }
    return { granted, refused };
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

  async isOwner(live: Live): Promise<boolean> {
    return (await this.n.store.owner()) === live.session.account;
  }

  /** The owner, or an account the owner made an admin: who may change the node's settings. */
  async isAdmin(live: Live): Promise<boolean> {
    return (await this.isOwner(live)) || (await this.n.store.admins()).includes(live.session.account);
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
