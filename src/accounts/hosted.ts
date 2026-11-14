/**
 * Accounts on a node that holds its people's keys (custody; DECISIONS-PROVISIONAL Round 11): a
 * device of the node's own, connected to the relay like any other, makes each new account's being
 * and acts as it, and the account routes say who may use which being.
 *
 * Configured from the environment (*provisional* names):
 *   ORIGIN            the node's origin as browsers see it; default http://localhost:PORT
 *   ACCOUNTS_PEPPER   keys recovery codes and pairwise subjects; random per start if unset
 *   SIGNUPS           invite | open (default invite: a friend group's world is joined by invitation)
 *   INVITES           members | owner: who may make invites to the node (default members)
 *   OIDC_PROVIDERS    JSON list of providers to sign in with (oidc-client.ts `Provider`)
 *   OIDC_CLIENTS      JSON list of apps that sign in with this node: {id, name, secret?, redirectUris}
 *   SMTP              host:port of a mail server taking unauthenticated mail (a local sink)
 *   MAIL_FROM         sender address; default accounts@ the origin's host
 *   TRUST_PROXY       "1" to take the client address from X-Forwarded-For's last hop
 */
import { perform } from "../actions.ts";
import { beingOf, Device } from "../device.ts";
import type { InviteOptions } from "./accounts.ts";
import { accountRoutes, type AccountRoutes } from "./http.ts";
import { memoryStore } from "./store.ts";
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
}

function list(v: string | undefined, what: string): unknown[] {
  if (v === undefined || v === "") return [];
  const parsed: unknown = JSON.parse(v);
  if (!Array.isArray(parsed)) throw new Error(`${what} must be a JSON list`);
  return parsed;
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

/** `others`: the node's other devices, whose beings may make invites whose grants are made through them. */
export async function hosted(o: { relay: string; origin: string; page: { html: string; js: string; css: string }; env: Record<string, string | undefined>; now?: () => number; others?: Device[] }): Promise<Hosted> {
  const device = new Device("this node");
  await device.connect(o.relay);
  const env = o.env;
  const smtp = env.SMTP;
  const [host, port] = (smtp ?? "").split(":");
  const pepper = env.ACCOUNTS_PEPPER ?? secret();
  const routes = accountRoutes({
    origin: o.origin,
    name: "antisocial",
    store: memoryStore(),
    pepper,
    now: o.now ?? Date.now,
    signups: env.SIGNUPS === "open" ? "open" : "invite",
    invites: env.INVITES === "owner" ? "owner" : "members",
    makeBeing: async (name) => {
      const being = beingOf(device.makeBeing(name));
      await device.settle();
      return being;
    },
    grant: async (as, scope, principal, role, until) => {
      const holder = [device, ...(o.others ?? [])].find((d) => d.beings.has(as));
      if (holder === undefined) return { ok: false, reason: "the node doesn't hold the inviter's key" };
      const fetched = await perform(holder, as, { do: "fetch", scope });
      if (!fetched.ok) return fetched;
      const r = await perform(holder, as, { do: "grant", scope, principal, role, until });
      await holder.settle();
      return r.ok ? { ok: true } : r;
    },
    providers: list(env.OIDC_PROVIDERS, "OIDC_PROVIDERS").map(provider),
    clients: list(env.OIDC_CLIENTS, "OIDC_CLIENTS").map(client),
    send: (mail) => (smtp === undefined ? Promise.reject(new Error("no SMTP configured")) : sendSmtp({ host: host ?? "localhost", port: Number(port) }, mail)),
    from: env.MAIL_FROM ?? `accounts@${new URL(o.origin).hostname}`,
    clientOf: (req, peer) => {
      if (env.TRUST_PROXY === "1") {
        const hops = (req.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter((h) => h !== "");
        const last = hops.at(-1);
        if (last !== undefined) return last;
      }
      return peer;
    },
    page: o.page,
  });
  return {
    device,
    routes,
    setupLink: async () => {
      const token = await routes.accounts.setupLink();
      return token === null ? null : `${o.origin}/account#setup=${token}`;
    },
    inviteLink: async (by, opts) => `${o.origin}/account#invite=${await routes.accounts.mint(by, opts)}`,
  };
}
