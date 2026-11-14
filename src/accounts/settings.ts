/**
 * The node's settings: who may sign up and invite, the mail server, the providers people sign in
 * with, and the apps that sign in with the node. Each comes from the operator's environment when
 * it's set there, and is then read-only; otherwise from what the node's settings page saved.
 *
 * Every read goes to the store, so a change takes effect on the next request without a restart.
 * Secrets (the SMTP password, providers' client secrets, apps' secrets) never leave in `shown`:
 * only whether one is set. An app's secret is answered once, when the app is added.
 *
 * Environment (*provisional* names; SMTP_TLS, SMTP_USER and SMTP_PASSWORD are new this round):
 *   SIGNUPS, INVITES, SMTP (host:port), SMTP_TLS (none | starttls | tls), SMTP_USER, SMTP_PASSWORD,
 *   MAIL_FROM, OIDC_PROVIDERS, OIDC_CLIENTS (see hosted.ts)
 */
import type { Provider } from "./oidc-client.ts";
import type { Client } from "./provider.ts";
import type { SmtpServer, Tls } from "./smtp.ts";
import { digest, secret } from "./tokens.ts";

export type Signups = "open" | "invite";
/** Who may make invites to the node: any member, the owner and admins, or only the owner. */
export type WhoInvites = "members" | "admins" | "owner";

export interface Smtp extends SmtpServer {
  from: string;
}

interface Saved {
  signups?: Signups;
  invites?: WhoInvites;
  smtp: Partial<Smtp>;
  providers: Provider[];
  clients: Client[];
}

/** What the operator set in the environment, each with the variable it came from. */
export interface Operator {
  signups?: Signups;
  invites?: WhoInvites;
  smtp: { [K in keyof Smtp]?: { value: Smtp[K]; env: string } };
  providers: Provider[];
  clients: Client[];
}

export interface Effective {
  signups: Signups;
  invites: WhoInvites;
  /** Null while no mail server's host is set. */
  smtp: Smtp | null;
  providers: Provider[];
  clients: Client[];
}

/** A setting as the settings page sees it: its value, and the variable that set it if the operator did. */
export interface Field<T> {
  value: T;
  env: string | null;
}

export interface Shown {
  signups: Field<Signups>;
  invites: Field<WhoInvites>;
  smtp: {
    host: Field<string>;
    port: Field<number | null>;
    tls: Field<Tls>;
    user: Field<string>;
    password: Field<boolean>;
    from: Field<string>;
  };
  providers: (Omit<Provider, "clientSecret"> & { secret: boolean; env: string | null })[];
  clients: (Omit<Client, "secretDigest"> & { confidential: boolean; env: string | null })[];
}

export type Change =
  | { set: "signups"; value: Signups }
  | { set: "invites"; value: WhoInvites }
  /** A password left out keeps the one saved; an empty one removes it. */
  | { set: "smtp"; value: Partial<Smtp> }
  /** A client secret left out keeps the one saved. */
  | { set: "provider"; value: Omit<Provider, "clientSecret"> & { clientSecret?: string | null } }
  | { remove: "provider"; id: string }
  | { add: "client"; value: { name: string; redirectUris: string[]; confidential: boolean } }
  | { remove: "client"; id: string };

export type Changed = { ok: true; secret?: string; id?: string } | { ok: false; reason: string };

export interface SettingsNeeds {
  load: () => Promise<unknown>;
  save: (value: unknown) => Promise<void>;
  operator: Operator;
  /** The sender address when none is set: accounts@ the node's host. */
  defaultFrom: string;
}

const TLS: readonly Tls[] = ["none", "starttls", "tls"];
const DEFAULT_PORT: Record<Tls, number> = { none: 25, starttls: 587, tls: 465 };
const ADDRESS = /^[^\s<>@]+@[^\s<>@]+$/;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const empty = (): Saved => ({ smtp: {}, providers: [], clients: [] });

/** Reads the operator's settings from the environment; a value it can't read is an error at start. */
export function operatorSettings(env: Record<string, string | undefined>, parse: { provider: (v: unknown) => Provider; client: (v: unknown) => Client }): Operator {
  const smtp: Operator["smtp"] = {};
  const hostPort = env.SMTP;
  if (hostPort !== undefined && hostPort !== "") {
    const at = hostPort.lastIndexOf(":");
    smtp.host = { value: at < 0 ? hostPort : hostPort.slice(0, at), env: "SMTP" };
    if (at >= 0) smtp.port = { value: Number(hostPort.slice(at + 1)), env: "SMTP" };
  }
  const tls = env.SMTP_TLS;
  if (tls !== undefined && tls !== "") {
    if (!(TLS as readonly string[]).includes(tls)) throw new Error("SMTP_TLS must be none, starttls or tls");
    smtp.tls = { value: tls as Tls, env: "SMTP_TLS" };
  } else if (smtp.host !== undefined) smtp.tls = { value: "none", env: "SMTP" };
  if (env.SMTP_USER !== undefined) smtp.user = { value: env.SMTP_USER, env: "SMTP_USER" };
  if (env.SMTP_PASSWORD !== undefined) smtp.password = { value: env.SMTP_PASSWORD, env: "SMTP_PASSWORD" };
  if (env.MAIL_FROM !== undefined && env.MAIL_FROM !== "") smtp.from = { value: env.MAIL_FROM, env: "MAIL_FROM" };
  const list = (v: string | undefined, what: string): unknown[] => {
    if (v === undefined || v === "") return [];
    const parsed: unknown = JSON.parse(v);
    if (!Array.isArray(parsed)) throw new Error(`${what} must be a JSON list`);
    return parsed;
  };
  return {
    signups: env.SIGNUPS === "open" || env.SIGNUPS === "invite" ? env.SIGNUPS : undefined,
    invites: env.INVITES === "members" || env.INVITES === "admins" || env.INVITES === "owner" ? env.INVITES : undefined,
    smtp,
    providers: list(env.OIDC_PROVIDERS, "OIDC_PROVIDERS").map(parse.provider),
    clients: list(env.OIDC_CLIENTS, "OIDC_CLIENTS").map(parse.client),
  };
}

function savedOf(v: unknown): Saved {
  if (typeof v !== "object" || v === null) return empty();
  return { ...empty(), ...(v as Partial<Saved>) };
}

function checkSmtp(s: Partial<Smtp>): string | null {
  if (s.host !== undefined && (s.host.trim() === "" || /\s/.test(s.host.trim()))) return "The mail server's host can't be empty or have spaces.";
  if (s.port !== undefined && (!Number.isInteger(s.port) || s.port < 1 || s.port > 65535)) return "The port is a whole number from 1 to 65535.";
  if (s.tls !== undefined && !TLS.includes(s.tls)) return "TLS is none, STARTTLS or TLS.";
  if (s.from !== undefined && s.from !== "" && !ADDRESS.test(s.from)) return `"${s.from}" isn't an email address.`;
  return null;
}

function checkProvider(p: Omit<Provider, "clientSecret">): string | null {
  if (!/^[\w-]{1,40}$/.test(p.id)) return "A provider's id is letters, digits, - and _, as it appears in its callback URL.";
  if (p.name.trim() === "") return "Give the provider a name people will recognise.";
  let issuer: URL;
  try {
    issuer = new URL(p.issuer);
  } catch {
    return `"${p.issuer}" isn't a URL.`;
  }
  if (issuer.protocol !== "https:" && !(issuer.protocol === "http:" && LOOPBACK.has(issuer.hostname))) return "The issuer must be an https:// URL (plain http only for a provider on this machine).";
  if (p.clientId.trim() === "") return "The provider gave this node a client id; it goes here.";
  return null;
}

export class NodeSettings {
  constructor(private readonly n: SettingsNeeds) {}

  private async saved(): Promise<Saved> {
    return savedOf(await this.n.load());
  }

  async effective(): Promise<Effective> {
    const s = await this.saved();
    const o = this.n.operator;
    const pick = <K extends keyof Smtp>(k: K): Smtp[K] | undefined => o.smtp[k]?.value ?? s.smtp[k];
    const host = pick("host");
    const tls = pick("tls") ?? "none";
    const smtp: Smtp | null =
      host === undefined || host === ""
        ? null
        : { host, port: pick("port") ?? DEFAULT_PORT[tls], tls, user: pick("user") ?? "", password: pick("password") ?? "", from: pick("from") ?? this.n.defaultFrom };
    const envProviders = new Set(o.providers.map((p) => p.id));
    const envClients = new Set(o.clients.map((c) => c.id));
    return {
      signups: o.signups ?? s.signups ?? "invite",
      invites: o.invites ?? s.invites ?? "members",
      smtp,
      providers: [...o.providers, ...s.providers.filter((p) => !envProviders.has(p.id))],
      clients: [...o.clients, ...s.clients.filter((c) => !envClients.has(c.id))],
    };
  }

  async shown(): Promise<Shown> {
    const s = await this.saved();
    const o = this.n.operator;
    const e = await this.effective();
    const field = <K extends keyof Smtp>(k: K, fallback: Smtp[K]): Field<Smtp[K]> => ({ value: o.smtp[k]?.value ?? s.smtp[k] ?? fallback, env: o.smtp[k]?.env ?? null });
    const envProviders = new Set(o.providers.map((p) => p.id));
    const envClients = new Set(o.clients.map((c) => c.id));
    const port = o.smtp.port?.value ?? s.smtp.port;
    return {
      signups: { value: e.signups, env: o.signups === undefined ? null : "SIGNUPS" },
      invites: { value: e.invites, env: o.invites === undefined ? null : "INVITES" },
      smtp: {
        host: field("host", ""),
        port: { value: port ?? null, env: o.smtp.port?.env ?? null },
        tls: field("tls", "none"),
        user: field("user", ""),
        password: { value: (o.smtp.password?.value ?? s.smtp.password ?? "") !== "", env: o.smtp.password?.env ?? null },
        from: field("from", ""),
      },
      providers: e.providers.map(({ clientSecret, ...p }) => ({ ...p, secret: clientSecret !== null, env: envProviders.has(p.id) ? "OIDC_PROVIDERS" : null })),
      clients: e.clients.map(({ secretDigest, ...c }) => ({ ...c, confidential: secretDigest !== null, env: envClients.has(c.id) ? "OIDC_CLIENTS" : null })),
    };
  }

  async change(c: Change): Promise<Changed> {
    const s = await this.saved();
    const o = this.n.operator;
    const done = async (next: Saved, extra: { secret?: string; id?: string } = {}): Promise<Changed> => {
      await this.n.save(next);
      return { ok: true, ...extra };
    };
    if ("set" in c) {
      switch (c.set) {
        case "signups":
          if (o.signups !== undefined) return { ok: false, reason: "Who may sign up is set by the operator (SIGNUPS)." };
          if (c.value !== "open" && c.value !== "invite") return { ok: false, reason: "Sign-ups are open or by invite." };
          return done({ ...s, signups: c.value });
        case "invites":
          if (o.invites !== undefined) return { ok: false, reason: "Who may invite is set by the operator (INVITES)." };
          if (!["members", "admins", "owner"].includes(c.value)) return { ok: false, reason: "Invites are made by members, admins or the owner." };
          return done({ ...s, invites: c.value });
        case "smtp": {
          const fixed = (Object.keys(c.value) as (keyof Smtp)[]).filter((k) => o.smtp[k] !== undefined);
          if (fixed.length > 0) return { ok: false, reason: `Set by the operator: ${fixed.map((k) => `${k} (${o.smtp[k]?.env ?? ""})`).join(", ")}.` };
          const problem = checkSmtp(c.value);
          if (problem !== null) return { ok: false, reason: problem };
          const next: Partial<Smtp> = { ...s.smtp };
          for (const [k, v] of Object.entries(c.value) as [keyof Smtp, Smtp[keyof Smtp] | undefined][]) {
            if (v === undefined) continue;
            if (typeof v === "string" && v.trim() === "" && k !== "password") delete next[k];
            else Object.assign(next, { [k]: typeof v === "string" && k !== "password" ? v.trim() : v });
          }
          if (next.password === "") delete next.password;
          return done({ ...s, smtp: next });
        }
        case "provider": {
          const p = c.value;
          if (o.providers.some((x) => x.id === p.id)) return { ok: false, reason: `The provider "${p.id}" is set by the operator (OIDC_PROVIDERS).` };
          const problem = checkProvider(p);
          if (problem !== null) return { ok: false, reason: problem };
          const old = s.providers.find((x) => x.id === p.id);
          const clientSecret = p.clientSecret === undefined ? (old?.clientSecret ?? null) : p.clientSecret === "" ? null : p.clientSecret;
          const issuer = new URL(p.issuer);
          const next: Provider = { id: p.id, name: p.name.trim(), issuer: p.issuer, clientId: p.clientId.trim(), clientSecret, scopes: p.scopes.length > 0 ? p.scopes : ["openid"], insecure: issuer.protocol === "http:" && LOOPBACK.has(issuer.hostname) };
          return done({ ...s, providers: [...s.providers.filter((x) => x.id !== p.id), next] });
        }
      }
    }
    if ("remove" in c) {
      if (c.remove === "provider") {
        if (o.providers.some((x) => x.id === c.id)) return { ok: false, reason: `The provider "${c.id}" is set by the operator (OIDC_PROVIDERS).` };
        return done({ ...s, providers: s.providers.filter((x) => x.id !== c.id) });
      }
      if (o.clients.some((x) => x.id === c.id)) return { ok: false, reason: `The app "${c.id}" is set by the operator (OIDC_CLIENTS).` };
      return done({ ...s, clients: s.clients.filter((x) => x.id !== c.id) });
    }
    const v = c.value;
    if (v.name.trim() === "") return { ok: false, reason: "Give the app a name; people see it when they're asked to sign in to it." };
    const uris = v.redirectUris.map((u) => u.trim()).filter((u) => u !== "");
    if (uris.length === 0) return { ok: false, reason: "An app needs at least one redirect URI." };
    for (const u of uris) {
      try {
        new URL(u);
      } catch {
        return { ok: false, reason: `"${u}" isn't a URL.` };
      }
    }
    const id = secret(9);
    const shownSecret = v.confidential ? secret() : undefined;
    const client: Client = { id, name: v.name.trim(), redirectUris: uris, secretDigest: shownSecret === undefined ? null : digest(shownSecret) };
    return done({ ...s, clients: [...s.clients, client] }, { id, ...(shownSecret === undefined ? {} : { secret: shownSecret }) });
  }
}
