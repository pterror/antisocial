/**
 * What a node keeps about accounts, as the operations the account modules need. Every operation is a
 * lookup by key or a write to one record and its indexes, never a scan, so it maps onto a sharded
 * key-value store; each operation that must be atomic (taking a one-time record, using an invite,
 * claiming an index) is one operation here, for a store to do as one conditional write.
 *
 * Times are milliseconds since the epoch, from the caller's clock.
 *
 * `memoryStore` keeps it in memory; `openStore` keeps it on disk as well.
 */
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DurableError, Journal, writeAtomic } from "../durable.ts";

/** A way into an account. Ids are opaque. */
export type Method =
  | { kind: "passkey"; id: string; added: number; credential: string; publicKey: string; counter: number; transports: string[]; backedUp: boolean }
  | { kind: "device-key"; id: string; added: number; publicKey: JsonWebKey }
  | { kind: "recovery"; id: string; added: number; left: number }
  | { kind: "email"; id: string; added: number; address: string }
  | { kind: "oidc"; id: string; added: number; issuer: string; subject: string };

export interface Account {
  id: string;
  created: number;
  /** Beings this account may act as, held by the node (custody). */
  beings: string[];
  /** Raised by "sign out everywhere"; a session or token made under an older epoch is dead. */
  epoch: number;
}

export interface Session {
  account: string;
  /** The method that made it; unlinking that method ends it. */
  method: string;
  created: number;
  /** When the person last proved a method, for actions that need a recent sign-in. */
  authAt: number;
  expires: number;
  idleUntil: number;
  epoch: number;
  /** Present on a token a program holds: its own name for it, and what it's limited to. Absent on a session from signing in. */
  token?: TokenLimits;
}

/**
 * What a token may do of what its account may. `beings`: the beings it may act as (null: all the
 * account's, now and later). `admin`: whether it may use the account's rights over the node.
 */
export interface TokenLimits {
  id: string;
  label: string;
  beings: string[] | null;
  admin: boolean;
}

export interface Invite {
  /** The being it's made as, whose grants these are; null when the operator made it. */
  by: string | null;
  /** What it's an invite to, as the person opening it is told (a space's name); null for the node. */
  to: string | null;
  expires: number;
  uses: number;
  maxUses: number;
  grants: { scope: string; role: string; until: number | null }[];
  revoked: boolean;
  made: number;
}

export type InviteUse = { ok: true; invite: Invite } | { ok: false; reason: "unknown" | "expired" | "used up" | "revoked" };

/** A role an account's being was granted through an invite, as the being that granted it. */
export interface Received {
  being: string;
  by: string;
  scope: string;
  role: string;
}

export type Removal = { removed: true; received: Received[] } | { removed: false; reason: "unknown" | "owner" | "admin" };

/** Where a method is found from what a person presents (a credential id, an issuer and subject). A method claims its keys or is refused. */
export type Claim = string;

export interface AccountStore {
  createAccount: (account: Account, first: Method, claims: Claim[]) => Promise<boolean>;
  account: (id: string) => Promise<Account | null>;
  methods: (account: string) => Promise<Method[]>;
  claimed: (claim: Claim) => Promise<{ account: string; method: string } | null>;
  addMethod: (account: string, method: Method, claims: Claim[]) => Promise<boolean>;
  /** Replaces a method's record, keeping its claims. */
  updateMethod: (account: string, method: Method) => Promise<void>;
  /** Removes the method and every claim pointing at it, unless it's the account's last. */
  removeMethod: (account: string, method: string) => Promise<boolean>;
  /** Removes one claim (a used recovery code) and answers whose it was, in one step; the method stays. */
  takeClaim: (claim: Claim) => Promise<{ account: string; method: string } | null>;
  addBeing: (account: string, being: string) => Promise<void>;
  bumpEpoch: (account: string) => Promise<void>;
  /** Records a grant made through an invite to one of the account's beings; false if there's no such account (it was removed meanwhile). */
  addReceived: (account: string, grant: Received) => Promise<boolean>;
  /**
   * In one step: deletes the account, its methods and every claim pointing at them, its admin mark
   * and its received grants, which it answers. Refuses the owner, and an admin unless `admins`.
   * Its sessions' records stay until dropped; they're dead once their account is gone.
   */
  removeAccount: (account: string, admins: boolean) => Promise<Removal>;

  putSession: (key: string, session: Session) => Promise<void>;
  session: (key: string) => Promise<Session | null>;
  dropSession: (key: string) => Promise<void>;
  /** Every session key of an account; what "sign out everywhere" reaches. */
  sessionsOf: (account: string) => Promise<string[]>;

  /** A record that can be taken once (a challenge, a sign-in flow, a magic link). */
  putOnce: (key: string, value: unknown, expires: number) => Promise<void>;
  /** The record, removed in the same step; null if never put, already taken, or expired. */
  takeOnce: (key: string, now: number) => Promise<unknown>;

  /** A record read many times until it expires or is dropped (an access token). */
  put: (key: string, value: unknown, expires: number) => Promise<void>;
  get: (key: string, now: number) => Promise<unknown>;
  drop: (key: string) => Promise<void>;

  putInvite: (key: string, invite: Invite) => Promise<void>;
  invite: (key: string) => Promise<Invite | null>;
  /** Counts one use if the invite is live; the check and the count are one step. */
  useInvite: (key: string, now: number) => Promise<InviteUse>;
  /** Gives back a use counted for a signup that then failed. */
  unuseInvite: (key: string) => Promise<void>;
  revokeInvite: (key: string) => Promise<void>;

  /** The account that owns the node, once someone has opened a setup link. */
  owner: () => Promise<string | null>;
  /** Makes `key` the one live setup link, cancelling any before it; false once the node has an owner. */
  putSetup: (key: string) => Promise<boolean>;
  /** In one step: if `key` is the live setup link and there's no owner, `account` becomes the owner and the link is spent. */
  claimSetup: (key: string, account: string) => Promise<boolean>;
  /** Undoes a claim whose signup then failed: no owner again, and `key` live again unless another link replaced it. */
  releaseSetup: (key: string, account: string) => Promise<void>;

  /**
   * Listings for the node's settings page. These are scans of every account or invite, unlike
   * everything above; a sharded store would keep them as index ranges.
   */
  accounts: () => Promise<Account[]>;
  /** Every invite with its key, newest first. */
  invites: () => Promise<{ key: string; invite: Invite }[]>;

  /** Accounts the owner made admins of the node; the owner isn't listed. */
  admins: () => Promise<string[]>;
  setAdmin: (account: string, admin: boolean) => Promise<void>;

  /** The node's settings as changed in its settings page; null until the first change. */
  settings: () => Promise<unknown>;
  putSettings: (value: unknown) => Promise<void>;

  /** The provider's signing keys, as it last put them. */
  signingKeys: () => Promise<SigningKey[]>;
  putSigningKeys: (keys: SigningKey[]) => Promise<void>;
}

/** A key the node signs ID tokens with as a provider. */
export interface SigningKey {
  kid: string;
  privateJwk: JsonWebKey;
  publicJwk: JsonWebKey;
  /** When it was made; it is published from then. The oldest key not retired is the one that signs. */
  made: number;
  /** When it stopped signing; published until every token it signed has expired. */
  retired: number | null;
}

export function memoryStore(): AccountStore {
  return memoryState().store;
}

/** Everything a memory store holds, as JSON. */
export interface Snapshot {
  accounts: Account[];
  methods: [string, Method[]][];
  claims: [Claim, { account: string; method: string }][];
  sessions: [string, Session][];
  once: [string, { value: unknown; expires: number }][];
  invites: [string, Invite][];
  records: [string, { value: unknown; expires: number }][];
  owner: string | null;
  setup: string | null;
  admins: string[];
  settings: unknown;
  signingKeys: SigningKey[];
  received: [string, Received[]][];
}

function memoryState(): { store: AccountStore; dump: (now: number) => Snapshot; load: (s: Snapshot) => void } {
  const accounts = new Map<string, Account>();
  const methods = new Map<string, Map<string, Method>>();
  const claims = new Map<Claim, { account: string; method: string }>();
  const claimsOf = new Map<string, Set<Claim>>();
  const sessions = new Map<string, Session>();
  const sessionsByAccount = new Map<string, Set<string>>();
  const once = new Map<string, { value: unknown; expires: number }>();
  const invites = new Map<string, Invite>();
  const records = new Map<string, { value: unknown; expires: number }>();
  let owner: string | null = null;
  let setup: string | null = null;
  const admins = new Set<string>();
  const received = new Map<string, Received[]>();
  let settings: unknown = null;
  let signingKeys: SigningKey[] = [];

  const claim = (account: string, method: string, keys: Claim[]): boolean => {
    if (keys.some((k) => claims.has(k))) return false;
    const mine = claimsOf.get(method) ?? new Set();
    for (const k of keys) {
      claims.set(k, { account, method });
      mine.add(k);
    }
    claimsOf.set(method, mine);
    return true;
  };

  const store: AccountStore = {
    createAccount(account, first, keys) {
      if (accounts.has(account.id) || !claim(account.id, first.id, keys)) return Promise.resolve(false);
      accounts.set(account.id, { ...account, beings: [...account.beings] });
      methods.set(account.id, new Map([[first.id, first]]));
      return Promise.resolve(true);
    },
    account(id) {
      const a = accounts.get(id);
      return Promise.resolve(a ? { ...a, beings: [...a.beings] } : null);
    },
    methods(account) {
      return Promise.resolve([...(methods.get(account)?.values() ?? [])]);
    },
    claimed(k) {
      return Promise.resolve(claims.get(k) ?? null);
    },
    addMethod(account, method, keys) {
      const mine = methods.get(account);
      if (!mine || !claim(account, method.id, keys)) return Promise.resolve(false);
      mine.set(method.id, method);
      return Promise.resolve(true);
    },
    updateMethod(account, method) {
      const mine = methods.get(account);
      if (mine?.has(method.id) === true) mine.set(method.id, method);
      return Promise.resolve();
    },
    removeMethod(account, method) {
      const mine = methods.get(account);
      if (!mine?.has(method) || mine.size <= 1) return Promise.resolve(false);
      mine.delete(method);
      for (const k of claimsOf.get(method) ?? []) claims.delete(k);
      claimsOf.delete(method);
      return Promise.resolve(true);
    },
    takeClaim(k) {
      const owner = claims.get(k);
      claims.delete(k);
      if (owner) claimsOf.get(owner.method)?.delete(k);
      return Promise.resolve(owner ?? null);
    },
    addBeing(account, being) {
      accounts.get(account)?.beings.push(being);
      return Promise.resolve();
    },
    bumpEpoch(account) {
      const a = accounts.get(account);
      if (a) a.epoch += 1;
      return Promise.resolve();
    },
    addReceived(account, grant) {
      if (!accounts.has(account)) return Promise.resolve(false);
      received.set(account, [...(received.get(account) ?? []), { ...grant }]);
      return Promise.resolve(true);
    },
    removeAccount(account, mayAdmins) {
      if (!accounts.has(account)) return Promise.resolve({ removed: false, reason: "unknown" });
      if (owner === account) return Promise.resolve({ removed: false, reason: "owner" });
      if (!mayAdmins && admins.has(account)) return Promise.resolve({ removed: false, reason: "admin" });
      for (const m of methods.get(account)?.keys() ?? []) {
        for (const k of claimsOf.get(m) ?? []) claims.delete(k);
        claimsOf.delete(m);
      }
      methods.delete(account);
      accounts.delete(account);
      admins.delete(account);
      const got = received.get(account) ?? [];
      received.delete(account);
      return Promise.resolve({ removed: true, received: got });
    },

    putSession(key, session) {
      sessions.set(key, session);
      const mine = sessionsByAccount.get(session.account) ?? new Set();
      mine.add(key);
      sessionsByAccount.set(session.account, mine);
      return Promise.resolve();
    },
    session(key) {
      return Promise.resolve(sessions.get(key) ?? null);
    },
    dropSession(key) {
      const s = sessions.get(key);
      sessions.delete(key);
      if (s) sessionsByAccount.get(s.account)?.delete(key);
      return Promise.resolve();
    },
    sessionsOf(account) {
      return Promise.resolve([...(sessionsByAccount.get(account) ?? [])]);
    },

    putOnce(key, value, expires) {
      once.set(key, { value, expires });
      return Promise.resolve();
    },
    takeOnce(key, now) {
      const r = once.get(key);
      once.delete(key);
      return Promise.resolve(r && r.expires > now ? r.value : null);
    },

    put(key, value, expires) {
      records.set(key, { value, expires });
      return Promise.resolve();
    },
    get(key, now) {
      const r = records.get(key);
      if (r && r.expires <= now) records.delete(key);
      return Promise.resolve(r && r.expires > now ? r.value : null);
    },
    drop(key) {
      records.delete(key);
      return Promise.resolve();
    },

    putInvite(key, invite) {
      invites.set(key, { ...invite, grants: [...invite.grants] });
      return Promise.resolve();
    },
    invite(key) {
      const i = invites.get(key);
      return Promise.resolve(i ? { ...i } : null);
    },
    useInvite(key, now) {
      const i = invites.get(key);
      if (!i) return Promise.resolve({ ok: false, reason: "unknown" });
      if (i.revoked) return Promise.resolve({ ok: false, reason: "revoked" });
      if (now >= i.expires) return Promise.resolve({ ok: false, reason: "expired" });
      if (i.uses >= i.maxUses) return Promise.resolve({ ok: false, reason: "used up" });
      i.uses += 1;
      return Promise.resolve({ ok: true, invite: { ...i } });
    },
    unuseInvite(key) {
      const i = invites.get(key);
      if (i && i.uses > 0) i.uses -= 1;
      return Promise.resolve();
    },
    revokeInvite(key) {
      const i = invites.get(key);
      if (i) i.revoked = true;
      return Promise.resolve();
    },

    owner() {
      return Promise.resolve(owner);
    },
    putSetup(key) {
      if (owner !== null) return Promise.resolve(false);
      setup = key;
      return Promise.resolve(true);
    },
    claimSetup(key, account) {
      if (owner !== null || setup !== key) return Promise.resolve(false);
      owner = account;
      setup = null;
      return Promise.resolve(true);
    },
    releaseSetup(key, account) {
      if (owner === account) {
        owner = null;
        setup ??= key;
      }
      return Promise.resolve();
    },

    accounts() {
      return Promise.resolve([...accounts.values()].map((a) => ({ ...a, beings: [...a.beings] })));
    },
    invites() {
      return Promise.resolve([...invites.entries()].map(([key, i]) => ({ key, invite: { ...i, grants: [...i.grants] } })).sort((a, b) => b.invite.made - a.invite.made));
    },
    admins() {
      return Promise.resolve([...admins]);
    },
    setAdmin(account, admin) {
      if (admin) admins.add(account);
      else admins.delete(account);
      return Promise.resolve();
    },
    settings() {
      return Promise.resolve(settings === null ? null : structuredClone(settings));
    },
    putSettings(value) {
      settings = structuredClone(value);
      return Promise.resolve();
    },
    signingKeys() {
      return Promise.resolve(structuredClone(signingKeys));
    },
    putSigningKeys(keys) {
      signingKeys = structuredClone(keys);
      return Promise.resolve();
    },
  };

  const dump = (now: number): Snapshot => ({
    accounts: [...accounts.values()],
    methods: [...methods].map(([a, m]) => [a, [...m.values()]]),
    claims: [...claims],
    sessions: [...sessions].filter(([, s]) => s.expires > now),
    once: [...once].filter(([, r]) => r.expires > now),
    invites: [...invites],
    records: [...records].filter(([, r]) => r.expires > now),
    owner,
    setup,
    admins: [...admins],
    settings,
    signingKeys,
    received: [...received],
  });
  const load = (s: Snapshot): void => {
    for (const a of s.accounts) accounts.set(a.id, a);
    for (const [a, ms] of s.methods) methods.set(a, new Map(ms.map((m) => [m.id, m])));
    for (const [k, c] of s.claims) {
      claims.set(k, c);
      claimsOf.set(c.method, (claimsOf.get(c.method) ?? new Set()).add(k));
    }
    for (const [k, session] of s.sessions) {
      sessions.set(k, session);
      sessionsByAccount.set(session.account, (sessionsByAccount.get(session.account) ?? new Set()).add(k));
    }
    for (const [k, r] of s.once) once.set(k, r);
    for (const [k, i] of s.invites) invites.set(k, i);
    for (const [k, r] of s.records) records.set(k, r);
    owner = s.owner;
    setup = s.setup;
    for (const a of s.admins) admins.add(a);
    settings = s.settings;
    signingKeys = s.signingKeys;
    for (const [a, r] of s.received) received.set(a, r);
  };
  return { store, dump, load };
}

/** Which operations change what's kept; each is journaled, the rest only read. */
const CHANGES: Record<keyof AccountStore, boolean> = {
  createAccount: true,
  account: false,
  methods: false,
  claimed: false,
  addMethod: true,
  updateMethod: true,
  removeMethod: true,
  takeClaim: true,
  addBeing: true,
  bumpEpoch: true,
  putSession: true,
  session: false,
  dropSession: true,
  sessionsOf: false,
  putOnce: true,
  takeOnce: true,
  put: true,
  get: false,
  drop: true,
  putInvite: true,
  invite: false,
  useInvite: true,
  unuseInvite: true,
  revokeInvite: true,
  owner: false,
  putSetup: true,
  claimSetup: true,
  releaseSetup: true,
  accounts: false,
  invites: false,
  admins: false,
  setAdmin: true,
  settings: false,
  putSettings: true,
  signingKeys: false,
  putSigningKeys: true,
  addReceived: true,
  removeAccount: true,
};

type Operation = (...args: unknown[]) => Promise<unknown>;

/**
 * A store kept in `dir`: a snapshot (`snapshot.json`, replaced whole) and a journal of the changing
 * operations since it (`journal.<generation>`), replayed through a memory store on open. An
 * operation's promise resolves only after its journal record is on disk, and operations run one at
 * a time in the order called, so nothing is answered from a change that isn't durable yet. Opening
 * folds the journal into a new snapshot. After a failed write the store refuses everything until it's
 * opened again, since memory may then hold a change the disk doesn't.
 *
 * Every value put must survive a JSON round trip.
 */
export async function openStore(dir: string, now: () => number = Date.now): Promise<AccountStore & { close: () => void }> {
  const state = memoryState();
  const snapshotPath = join(dir, "snapshot.json");
  let generation = 0;
  if (existsSync(snapshotPath)) {
    const kept = JSON.parse(readFileSync(snapshotPath, "utf8")) as { generation: number; state: Snapshot };
    state.load(kept.state);
    generation = kept.generation;
  }
  const mem = state.store as unknown as Record<string, Operation>;
  const opened = Journal.open(join(dir, `journal.${String(generation)}`));
  for (const r of opened.records) {
    const { op, args } = JSON.parse(new TextDecoder().decode(r)) as { op: string; args: unknown[] };
    const replay = mem[op];
    if (replay === undefined) throw new DurableError(`${opened.journal.path} has an operation this version doesn't know: ${op}`);
    await replay(...args);
  }
  let journal = opened.journal;
  if (opened.records.length > 0) {
    writeAtomic(snapshotPath, JSON.stringify({ generation: generation + 1, state: state.dump(now()) }));
    journal.close();
    generation += 1;
    journal = Journal.open(join(dir, `journal.${String(generation)}`)).journal;
  }
  for (const name of readdirSync(dir)) if (name.startsWith("journal.") && name !== `journal.${String(generation)}`) rmSync(join(dir, name));

  let failed: string | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const wrapped: Record<string, Operation> = {};
  for (const [name, changes] of Object.entries(CHANGES)) {
    const op = mem[name];
    if (op === undefined) throw new DurableError(`no operation ${name}`);
    wrapped[name] = (...args) => {
      const run = queue.then(async () => {
        if (failed !== null) throw new DurableError(`the account store stopped after a failed write: ${failed}`);
        const result = await op(...args);
        if (changes) {
          try {
            journal.append(new TextEncoder().encode(JSON.stringify({ op: name, args })));
          } catch (e) {
            failed = e instanceof Error ? e.message : String(e);
            throw e;
          }
        }
        return result;
      });
      queue = run.catch(() => undefined);
      return run;
    };
  }
  return Object.assign(wrapped as unknown as AccountStore, {
    close: () => {
      journal.close();
    },
  });
}
