/**
 * Accounts on a node that holds its people's keys (custody; DECISIONS-PROVISIONAL Round 11): a
 * device of the node's own, connected to the relay like any other, makes each new account's being
 * and acts as it, and the account routes say who may use which being.
 *
 * Configured from the environment (*provisional* names):
 *   ORIGIN            the node's origin as browsers see it; default http://localhost:PORT
 *   ACCOUNTS_PEPPER   keys recovery codes and pairwise subjects; if unset, one made once and kept with the accounts (or per start, in memory)
 *   SIGNUPS           invite | open (default invite: a friend group's world is joined by invitation)
 *   INVITES           members | admins | owner: who may make invites to the node (default members)
 *   OIDC_PROVIDERS    JSON list of providers to sign in with (oidc-client.ts `Provider`)
 *   OIDC_CLIENTS      JSON list of apps that sign in with this node: {id, name, secret?, redirectUris}
 *   SMTP              host:port of the mail server; SMTP_TLS, SMTP_USER, SMTP_PASSWORD as settings.ts says
 *   MAIL_FROM         sender address; default accounts@ the origin's host
 *   TRUST_PROXY       "1" to take the client address from X-Forwarded-For's last hop
 *
 * Every setting but ORIGIN, ACCOUNTS_PEPPER and TRUST_PROXY can instead be set in the node's settings
 * page; one set here is read-only there.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { perform, type Action } from "../actions.ts";
import { writeAtomic } from "../durable.ts";
import { beingOf, Device } from "../device.ts";
import type { InviteOptions } from "./accounts.ts";
import { accountRoutes, type AccountRoutes } from "./http.ts";
import { memoryStore, openStore, type AccountStore } from "./store.ts";
import { NodeSettings, operatorSettings } from "./settings.ts";
import { sendSmtp } from "./smtp.ts";
import { digest, secret } from "./tokens.ts";
import type { Client } from "./provider.ts";
import type { Provider } from "./oidc-client.ts";

export interface Hosted {
  device: Device;
  routes: AccountRoutes;
  /** A new setup link, cancelling the one before; null once the node has an owner. */
  setupLink: () => Promise<string | null>;
  /** An invite link made as `by` (null: the operator), with no check of who may: the caller's. */
  inviteLink: (by: string | null, o: InviteOptions) => Promise<string>;
  /** The node's invites granting roles on `scope`, newest first, with no check of who's asking: the caller's. */
  invitesTo: (scope: string) => Promise<SpaceInvite[]>;
  /** Revokes the invite `id` if it grants roles on `scope`; false when it doesn't. No check of who's asking: the caller's. */
  revokeInviteTo: (scope: string, id: string) => Promise<boolean>;
  /** Whether invites to `scope` are paused now: its `invitesPaused` prop, as a device of the node holds it, is a time still to come. */
  paused: (scope: string) => boolean;
  close: () => void;
}

/** One of the node's invites, as a space's admins see it. Its link isn't kept (only a digest of it), so it can't be shown again. */
export interface SpaceInvite {
  id: string;
  /** The being it was made as; null when the operator made it. */
  by: string | null;
  made: number;
  expires: number;
  uses: number;
  maxUses: number;
  state: "live" | "expired" | "used up" | "revoked";
}

/** A secret made once and kept in `path`. */
function keptSecret(path: string): string {
  if (existsSync(path)) return readFileSync(path, "utf8").trim();
  const made = secret();
  writeAtomic(path, made);
  return made;
}

function provider(v: unknown): Provider {
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || typeof o.issuer !== "string" || typeof o.clientId !== "string") throw new Error("a provider needs id, issuer and clientId");
  return {
    id: o.id,
    name: typeof o.name === "string" ? o.name : o.id,
    issuer: o.issuer,
    clientId: o.clientId,
    clientSecret: typeof o.clientSecret === "string" ? o.clientSecret : null,
    scopes: Array.isArray(o.scopes) ? o.scopes.filter((s): s is string => typeof s === "string") : ["openid"],
    insecure: o.insecure === true && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(o.issuer).hostname),
  };
}

function client(v: unknown): Client {
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || !Array.isArray(o.redirectUris)) throw new Error("a client needs id and redirectUris");
  return { id: o.id, name: typeof o.name === "string" ? o.name : o.id, secretDigest: typeof o.secret === "string" ? digest(o.secret) : null, redirectUris: o.redirectUris.filter((u): u is string => typeof u === "string") };
}

/**
 * `others`: the node's other devices, whose beings may make invites whose grants are made through them.
 * `shell`: the UI's page, which the account pages' addresses answer with.
 */
export async function hosted(o: { relay: string; /** Where accounts are kept; in memory only when absent. */ data?: string; origin: string; shell: () => Response; version: string; env: Record<string, string | undefined>; now?: () => number; others?: Device[] }): Promise<Hosted> {
  const device = new Device("this node");
  await device.connect(o.relay);
  const env = o.env;
  const kept = o.data === undefined ? null : await openStore(o.data);
  const store: AccountStore = kept ?? memoryStore();
  const pepper = env.ACCOUNTS_PEPPER ?? (o.data === undefined ? secret() : keptSecret(join(o.data, "pepper")));
  const settings = new NodeSettings({ load: store.settings, save: store.putSettings, operator: operatorSettings(env, { provider, client }), defaultFrom: `accounts@${new URL(o.origin).hostname}` });
  /** Acts as `as` on a scope through whichever of the node's devices holds its key, after fetching the scope there. */
  const asHolder = async (as: string, unheld: string, action: Extract<Action, { scope: string }>): Promise<{ ok: true } | { ok: false; reason: string }> => {
    const holder = [device, ...(o.others ?? [])].find((d) => d.beings.has(as));
    if (holder === undefined) return { ok: false, reason: unheld };
    const fetched = await perform(holder, as, { do: "fetch", scope: action.scope });
    if (!fetched.ok) return fetched;
    const r = await perform(holder, as, action);
    await holder.settle();
    return r.ok ? { ok: true } : r;
  };
  const now = o.now ?? Date.now;
  const paused = (scope: string) =>
    [device, ...(o.others ?? [])].some((d) => {
      const until = d.world.state(scope)?.props.invitesPaused;
      return typeof until === "number" && until > now();
    });
  const routes = accountRoutes({
    origin: o.origin,
    name: "antisocial",
    store,
    pepper,
    now,
    settings,
    makeBeing: async (name) => {
      const being = beingOf(device.makeBeing(name));
      await device.settle();
      return being;
    },
    grant: (as, scope, principal, role, until) => asHolder(as, "the node doesn't hold the inviter's key", { do: "grant", scope, principal, role, until }),
    revoke: (as, scope, principal, role) => asHolder(as, "the node doesn't hold the key of whoever granted it", { do: "revoke", scope, principal, role, deny: false }),
    paused,
    send: sendSmtp,
    nameOf: (scope) => {
      for (const d of [device, ...(o.others ?? [])]) {
        const name = d.world.state(scope)?.props.name;
        if (typeof name === "string") return name;
      }
      return null;
    },
    version: o.version,
    clientOf: (req, peer) => {
      if (env.TRUST_PROXY === "1") {
        const hops = (req.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter((h) => h !== "");
        const last = hops.at(-1);
        if (last !== undefined) return last;
      }
      return peer;
    },
    shell: o.shell,
  });
  return {
    device,
    routes,
    close: () => kept?.close(),
    setupLink: async () => {
      const token = await routes.accounts.setupLink();
      return token === null ? null : `${o.origin}/account#setup=${token}`;
    },
    inviteLink: async (by, opts) => `${o.origin}/account#invite=${await routes.accounts.mint(by, opts)}`,
    invitesTo: async (scope) =>
      (await store.invites())
        .filter((x) => x.invite.grants.some((g) => g.scope === scope))
        .map(({ key, invite: i }) => ({ id: key, by: i.by, made: i.made, expires: i.expires, uses: i.uses, maxUses: i.maxUses, state: i.revoked ? "revoked" : now() >= i.expires ? "expired" : i.uses >= i.maxUses ? "used up" : "live" })),
    revokeInviteTo: async (scope, id) => {
      const i = await store.invite(id);
      if (i?.grants.some((g) => g.scope === scope) !== true) return false;
      await store.revokeInvite(id);
      return true;
    },
    paused,
  };
}
