/**
 * The node's settings, for its owner and admins, in a tab at `<origin>/account/node/<section>`, laid
 * out as a server's settings are on chat platforms: sections down the side, one shown at a time.
 * A setting the operator set in the environment is shown with the variable that set it, and can't
 * be changed here. Secrets are never shown back: only whether one is set.
 */
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Shown as Settings } from "../../src/accounts/settings.ts";
import { useTitle } from "../title.ts";
import { NODE_SECTIONS, toUrl, type NodeSection } from "../urls.ts";
import { me as askMe, post, type Me } from "./api.ts";
import { Card, MakeInvite, Said, useOutcome } from "./page.tsx";

type Go = (url: string, opts?: { replace?: boolean }) => void;

const LABEL: Record<NodeSection, string> = { general: "Overview", signups: "Sign-ups", members: "Members", invites: "Invites", email: "Email", "sign-in": "Sign-in providers", apps: "Apps" };

interface Loaded {
  settings: Settings;
  origin: string;
  version: string;
  update: string | null;
}

export function NodeSettingsPage(props: { section: NodeSection; go: Go }) {
  const { go } = props;
  useTitle(`${LABEL[props.section]} · Node settings`);
  const [me, setMe] = useState<Me | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = async () => {
    const m = await askMe();
    if (!m.ok) {
      setProblem(m.reason);
      return;
    }
    setMe(m.me);
    if (!m.me.signedIn || !m.me.admin) return;
    const r = await post("node/settings");
    if (!r.ok) {
      setProblem(r.reason);
      return;
    }
    setProblem(null);
    setLoaded({ settings: r.settings as Settings, origin: String(r.origin), version: String(r.version), update: typeof r.update === "string" ? r.update : null });
  };
  useEffect(() => {
    void load();
  }, []);
  const account = toUrl({ app: "account", page: "account" });
  if (problem !== null)
    return (
      <main class="node-settings">
        <p class="account-said" role="alert" data-state="bad">{problem}</p>
        <button type="button" onClick={() => void load()}>Try again</button>
      </main>
    );
  if (me === null) return <main class="node-settings"><p class="loading">Loading…</p></main>;
  if (!me.signedIn || !me.admin)
    return (
      <main class="node-settings">
        <Card title="Node settings">
          <p>{me.signedIn ? "Only this node's owner and admins can change its settings." : "Sign in as this node's owner or an admin to change its settings."}</p>
          <a href={account} onClick={(e) => { e.preventDefault(); go(account); }}>
            {me.signedIn ? "Your account" : "Sign in"}
          </a>
        </Card>
      </main>
    );
  if (loaded === null) return <main class="node-settings"><p class="loading">Loading…</p></main>;
  const s = loaded.settings;
  const change = (c: object) => post("node/change", { change: c });
  return (
    <main class="node-settings" data-section={props.section}>
      <nav class="node-nav" aria-label="Node settings">
        <h1>Node settings</h1>
        <ul>
          {NODE_SECTIONS.map((x) => {
            const to = toUrl({ app: "node", section: x });
            return (
              <li key={x}>
                <a href={to} aria-current={x === props.section ? "page" : undefined} data-node-section={x} onClick={(e) => { e.preventDefault(); go(to); }}>
                  {LABEL[x]}
                </a>
              </li>
            );
          })}
        </ul>
        <a class="node-nav-back" href={account} onClick={(e) => { e.preventDefault(); go(account); }}>
          ← Your account
        </a>
      </nav>
      <div class="node-body">
        {props.section === "general" && <Overview l={loaded} />}
        {props.section === "signups" && <Signups s={s} change={change} reload={load} owner={me.owner} />}
        {props.section === "members" && <Members owner={me.owner} />}
        {props.section === "invites" && <Invites as={me.beings[0] ?? ""} go={go} />}
        {props.section === "email" && <Email s={s} change={change} reload={load} />}
        {props.section === "sign-in" && <Providers s={s} change={change} reload={load} origin={loaded.origin} />}
        {props.section === "apps" && <Apps s={s} change={change} reload={load} origin={loaded.origin} />}
      </div>
    </main>
  );
}

function Operator(props: { env: string | null }) {
  return props.env === null ? null : <span class="node-operator" data-operator={props.env}>Set by the operator ({props.env})</span>;
}

function Overview(props: { l: Loaded }) {
  const { l } = props;
  return (
    <Card title="Overview" data="general">
      <dl class="node-facts">
        <dt>Address</dt>
        <dd>{l.origin}</dd>
        <dt>Version</dt>
        <dd data-fact="version">{l.version}</dd>
        <dt>Updates</dt>
        <dd>{l.update ?? "Not reported. The launcher doesn't tell the node about updates yet; check it where it runs."}</dd>
        <dt>As a sign-in provider</dt>
        <dd>{`${l.origin}/.well-known/openid-configuration`}</dd>
      </dl>
    </Card>
  );
}

function Choice<T extends string>(props: { name: string; value: T; options: readonly (readonly [T, string])[]; disabled: boolean; set: (v: T) => void }) {
  return (
    <fieldset class="node-choice" disabled={props.disabled}>
      {props.options.map(([v, label]) => (
        <label key={v}>
          <input type="radio" name={props.name} value={v} checked={props.value === v} onChange={() => { props.set(v); }} /> {label}
        </label>
      ))}
    </fieldset>
  );
}

type Change = (c: object) => ReturnType<typeof post>;

function Signups(props: { s: Settings; change: Change; reload: () => Promise<void>; owner: boolean }) {
  const { s } = props;
  const [out, run] = useOutcome();
  return (
    <Card title="Sign-ups" data="signups">
      <h2>Who may join</h2>
      <Operator env={s.signups.env} />
      <Choice name="signups" value={s.signups.value} disabled={s.signups.env !== null} options={[["invite", "Invite only: people join with an invite link"], ["open", "Open: anyone who finds this node can make an account"]]} set={(v) => { run(() => props.change({ set: "signups", value: v }), "Saved.", props.reload); }} />
      <h2>Who may invite people to the node</h2>
      <Operator env={s.invites.env} />
      <Choice name="invites" value={s.invites.value} disabled={s.invites.env !== null} options={[["members", "Any member"], ["admins", "The owner and admins"], ["owner", "Only the owner"]]} set={(v) => { run(() => props.change({ set: "invites", value: v }), "Saved.", props.reload); }} />
      <Said o={out} admin go={() => undefined} />
    </Card>
  );
}

interface Member {
  id: string;
  joined: number;
  names: string[];
  role: "owner" | "admin" | "member";
  you: boolean;
}

interface Revoked {
  role: string;
  scope: string;
  name: string | null;
}

/** What a removal says: done, and each role it couldn't take back with the core's reason. */
function removed(a: Record<string, unknown>): string {
  const refused = Array.isArray(a.refused) ? (a.refused as (Revoked & { reason: string })[]) : [];
  const done = "Removed. They're signed out everywhere and can't sign in to that account again.";
  if (refused.length === 0) return done;
  return `${done} These roles they were invited to couldn't be taken back: ${refused.map((g) => `${g.role} on ${g.name ?? g.scope} (${g.reason})`).join("; ")}.`;
}

function Members(props: { owner: boolean }) {
  const [list, setList] = useState<Member[] | string | null>(null);
  const [out, run] = useOutcome();
  const load = async () => {
    const r = await post("node/members");
    setList(r.ok ? (r.members as Member[]) : r.reason);
  };
  useEffect(() => {
    void load();
  }, []);
  return (
    <Card title="Members" data="members">
      {list === null && <p class="loading">Loading…</p>}
      {typeof list === "string" && <p class="account-said" role="alert" data-state="bad">{list}</p>}
      {Array.isArray(list) && (
        <table class="node-table">
          <thead>
            <tr>
              <th scope="col">Member</th>
              <th scope="col">Joined</th>
              <th scope="col">Role</th>
              {props.owner && <th scope="col"><span class="hint">Admin</span></th>}
              <th scope="col"><span class="hint">Remove</span></th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.id} data-member={m.names[0] ?? m.id}>
                <td>{m.names.join(", ") || "—"}</td>
                <td><time dateTime={new Date(m.joined).toISOString()}>{new Date(m.joined).toLocaleDateString()}</time></td>
                <td>{m.role === "owner" ? "Owner" : m.role === "admin" ? "Admin" : "Member"}</td>
                {props.owner && (
                  <td>
                    {m.role !== "owner" && (
                      <button type="button" onClick={() => { run(() => post("node/admin", { account: m.id, admin: m.role !== "admin" }), m.role === "admin" ? "No longer an admin." : "Now an admin.", load); }}>
                        {m.role === "admin" ? "Remove admin" : "Make admin"}
                      </button>
                    )}
                  </td>
                )}
                <td>
                  {m.role !== "owner" && !m.you && (props.owner || m.role === "member") && (
                    <button type="button" data-remove-member onClick={() => { run(() => post("node/remove", { account: m.id }), removed, load); }}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!props.owner && <p class="hint">Only the owner makes or removes admins, and removes an admin from the node.</p>}
      <Said o={out} admin go={() => undefined} />
    </Card>
  );
}

interface InviteRow {
  id: string;
  to: string | null;
  by: string | null;
  made: number;
  expires: number;
  uses: number;
  maxUses: number;
  state: "live" | "expired" | "used up" | "revoked";
}

function Invites(props: { as: string; go: Go }) {
  const [list, setList] = useState<InviteRow[] | string | null>(null);
  const [out, run] = useOutcome();
  const load = async () => {
    const r = await post("node/invites");
    setList(r.ok ? (r.invites as InviteRow[]) : r.reason);
  };
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      <Card title="Invites" data="invites">
        {list === null && <p class="loading">Loading…</p>}
        {typeof list === "string" && <p class="account-said" role="alert" data-state="bad">{list}</p>}
        {Array.isArray(list) && list.length === 0 && <p class="empty">No invites yet.</p>}
        {Array.isArray(list) && list.length > 0 && (
          <table class="node-table">
            <thead>
              <tr>
                <th scope="col">To</th>
                <th scope="col">Made by</th>
                <th scope="col">Uses</th>
                <th scope="col">Expires</th>
                <th scope="col">State</th>
                <th scope="col"><span class="hint">Revoke</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id} data-invite-state={i.state}>
                  <td>{i.to ?? "this node"}</td>
                  <td>{i.by ?? "the operator"}</td>
                  <td>{i.uses} of {i.maxUses}</td>
                  <td><time dateTime={new Date(i.expires).toISOString()}>{new Date(i.expires).toLocaleString()}</time></td>
                  <td>{i.state}</td>
                  <td>
                    {i.state === "live" && (
                      <button type="button" data-revoke onClick={() => { run(() => post("node/invite/revoke", { id: i.id }), "Revoked. The link no longer works.", load); }}>
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Said o={out} admin go={props.go} />
      </Card>
      <MakeInvite as={props.as} admin go={props.go} made={() => void load()} />
    </>
  );
}

function Field(props: { label: string; env: string | null; children: ComponentChildren }) {
  return (
    <label class="node-field">
      <span>{props.label}</span>
      {props.children}
      <Operator env={props.env} />
    </label>
  );
}

function Email(props: { s: Settings; change: Change; reload: () => Promise<void> }) {
  const m = props.s.smtp;
  const [host, setHost] = useState(m.host.value);
  const [port, setPort] = useState(m.port.value === null ? "" : String(m.port.value));
  const [tls, setTls] = useState(m.tls.value);
  const [user, setUser] = useState(m.user.value);
  const [password, setPassword] = useState("");
  const [from, setFrom] = useState(m.from.value);
  const [to, setTo] = useState("");
  const [saved, runSave] = useOutcome();
  const [tested, runTest] = useOutcome();
  const save = () => {
    const value: Record<string, unknown> = {};
    if (m.host.env === null) value.host = host;
    if (m.port.env === null && port.trim() !== "") value.port = Number(port);
    if (m.tls.env === null) value.tls = tls;
    if (m.user.env === null) value.user = user;
    if (m.password.env === null && password !== "") value.password = password;
    if (m.from.env === null) value.from = from;
    runSave(() => props.change({ set: "smtp", value }), "Saved. Sign-in links go through this server from now on.", async () => {
      setPassword("");
      await props.reload();
    });
  };
  return (
    <Card title="Email" data="email">
      <p class="hint">The mail server this node sends sign-in links through. Without one, people can't sign in by email.</p>
      <form class="account-form node-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Host" env={m.host.env}>
          <input name="host" value={host} disabled={m.host.env !== null} placeholder="smtp.example.org" onInput={(e) => { setHost(e.currentTarget.value); }} />
        </Field>
        <Field label="Port" env={m.port.env}>
          <input name="port" inputMode="numeric" value={port} disabled={m.port.env !== null} placeholder={tls === "tls" ? "465" : tls === "starttls" ? "587" : "25"} onInput={(e) => { setPort(e.currentTarget.value); }} />
        </Field>
        <Field label="Security" env={m.tls.env}>
          <Choice name="tls" value={tls} disabled={m.tls.env !== null} options={[["starttls", "STARTTLS (usually port 587)"], ["tls", "TLS (usually port 465)"], ["none", "None (only for a server on this machine)"]]} set={setTls} />
        </Field>
        <Field label="Username" env={m.user.env}>
          <input name="user" value={user} disabled={m.user.env !== null} autocomplete="off" placeholder="leave empty if the server needs no sign-in" onInput={(e) => { setUser(e.currentTarget.value); }} />
        </Field>
        <Field label="Password" env={m.password.env}>
          <input name="password" type="password" value={password} disabled={m.password.env !== null} autocomplete="new-password" placeholder={m.password.value ? "set; type a new one to replace it" : "not set"} onInput={(e) => { setPassword(e.currentTarget.value); }} />
        </Field>
        <Field label="Send from" env={m.from.env}>
          <input name="from" type="email" value={from} disabled={m.from.env !== null} placeholder="accounts@ this node's domain" onInput={(e) => { setFrom(e.currentTarget.value); }} />
        </Field>
        <button class="primary" data-do="save-smtp">Save</button>
        <Said o={saved} admin go={() => undefined} />
      </form>
      <form class="account-form node-form" data-do="test-email" onSubmit={(e) => { e.preventDefault(); runTest(() => post("node/smtp/test", { to }), `Sent. Check ${to} for "A test from this node".`); }}>
        <h2>Send a test email</h2>
        <label>
          To <input name="to" type="email" required value={to} onInput={(e) => { setTo(e.currentTarget.value); }} />
        </label>
        <button>Send test email</button>
        <Said o={tested} admin go={() => undefined} />
      </form>
    </Card>
  );
}

type ProviderRow = Settings["providers"][number];

function Providers(props: { s: Settings; change: Change; reload: () => Promise<void>; origin: string }) {
  const [editing, setEditing] = useState<ProviderRow | "new" | null>(null);
  const [out, run] = useOutcome();
  return (
    <Card title="Sign-in providers" data="sign-in">
      <p class="hint">Other services people can sign in with (OpenID Connect). Register this node with the provider using the callback shown for each.</p>
      <ul class="node-list">
        {props.s.providers.map((p) => (
          <li key={p.id} data-provider={p.id}>
            <b>{p.name}</b> <span class="hint">{p.issuer}</span> <Operator env={p.env} />
            <span class="hint">Callback: {`${props.origin}/account/oidc/callback/${p.id}`}</span>
            <span class="account-row">
              <button type="button" data-do="test-provider" onClick={() => { run(() => post("node/provider/test", { id: p.id }), `${p.name} answered; its sign-in page and tokens are where it says.`); }}>
                Test
              </button>
              {p.env === null && (
                <>
                  <button type="button" onClick={() => { setEditing(p); }}>Edit</button>
                  <button type="button" onClick={() => { run(() => props.change({ remove: "provider", id: p.id }), `${p.name} removed.`, props.reload); }}>Remove</button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <Said o={out} admin go={() => undefined} />
      {editing === null ? (
        <button type="button" data-do="add-provider" onClick={() => { setEditing("new"); }}>
          Add a provider
        </button>
      ) : (
        <ProviderForm key={editing === "new" ? "new" : editing.id} p={editing === "new" ? null : editing} change={props.change} done={async () => { setEditing(null); await props.reload(); }} cancel={() => { setEditing(null); }} />
      )}
    </Card>
  );
}

function ProviderForm(props: { p: ProviderRow | null; change: Change; done: () => Promise<void>; cancel: () => void }) {
  const p = props.p;
  const [id, setId] = useState(p?.id ?? "");
  const [name, setName] = useState(p?.name ?? "");
  const [issuer, setIssuer] = useState(p?.issuer ?? "");
  const [clientId, setClientId] = useState(p?.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [scopes, setScopes] = useState((p?.scopes ?? ["openid"]).join(" "));
  const [out, run] = useOutcome();
  return (
    <form
      class="account-form node-form"
      data-form="provider"
      onSubmit={(e) => {
        e.preventDefault();
        const value = { id: id.trim(), name, issuer: issuer.trim(), clientId, scopes: scopes.split(/\s+/).filter((x) => x !== ""), ...(secret === "" ? {} : { clientSecret: secret }) };
        run(() => props.change({ set: "provider", value }), "Saved.", props.done);
      }}
    >
      <h2>{p === null ? "Add a provider" : `Edit ${p.name}`}</h2>
      <label>
        Id, as in its callback URL <input name="id" value={id} disabled={p !== null} onInput={(e) => { setId(e.currentTarget.value); }} />
      </label>
      <label>
        Name people see <input name="name" value={name} onInput={(e) => { setName(e.currentTarget.value); }} />
      </label>
      <label>
        Issuer URL <input name="issuer" value={issuer} placeholder="https://accounts.example.com" onInput={(e) => { setIssuer(e.currentTarget.value); }} />
      </label>
      <label>
        Client id <input name="clientId" value={clientId} onInput={(e) => { setClientId(e.currentTarget.value); }} />
      </label>
      <label>
        Client secret <input name="clientSecret" type="password" value={secret} autocomplete="new-password" placeholder={p?.secret === true ? "set; type a new one to replace it" : "none (a public client)"} onInput={(e) => { setSecret(e.currentTarget.value); }} />
      </label>
      <label>
        Scopes <input name="scopes" value={scopes} onInput={(e) => { setScopes(e.currentTarget.value); }} />
      </label>
      <span class="account-row">
        <button class="primary">Save</button>
        <button type="button" onClick={props.cancel}>Cancel</button>
      </span>
      <Said o={out} admin go={() => undefined} />
    </form>
  );
}

function Apps(props: { s: Settings; change: Change; reload: () => Promise<void>; origin: string }) {
  const [name, setName] = useState("");
  const [uris, setUris] = useState("");
  const [confidential, setConfidential] = useState(true);
  const [made, setMade] = useState<{ id: string; secret: string | null } | null>(null);
  const [out, run] = useOutcome();
  return (
    <Card title="Apps" data="apps">
      <p class="hint">Apps that sign people in with this node, which acts as their OpenID provider at {`${props.origin}/.well-known/openid-configuration`}. Each app gets an id for a person that only it sees, and nothing else.</p>
      <ul class="node-list">
        {props.s.clients.map((c) => (
          <li key={c.id} data-client={c.id}>
            <b>{c.name}</b> <span class="hint">client id {c.id}{c.confidential ? ", with a secret" : ", public"}</span> <Operator env={c.env} />
            <span class="hint">{c.redirectUris.join(" ")}</span>
            {c.env === null && (
              <button type="button" onClick={() => { run(() => props.change({ remove: "client", id: c.id }), `${c.name} removed; it can't sign anyone in now.`, props.reload); }}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      <form
        class="account-form node-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => props.change({ add: "client", value: { name, redirectUris: uris.split(/\s+/), confidential } }), "App added.", async (a) => {
            setMade({ id: String(a.id), secret: typeof a.secret === "string" ? a.secret : null });
            setName("");
            setUris("");
            await props.reload();
          });
        }}
      >
        <h2>Add an app</h2>
        <label>
          Name <input name="name" value={name} onInput={(e) => { setName(e.currentTarget.value); }} />
        </label>
        <label>
          Redirect URIs, one per line or space <textarea name="redirectUris" value={uris} onInput={(e) => { setUris(e.currentTarget.value); }} />
        </label>
        <label>
          <input type="checkbox" checked={confidential} onChange={(e) => { setConfidential(e.currentTarget.checked); }} /> It runs on a server and can keep a secret
        </label>
        <button>Add app</button>
        <Said o={out} admin go={() => undefined} />
        {made !== null && (
          <p class="node-secret" role="status">
            Client id <code>{made.id}</code>
            {made.secret !== null && (
              <>
                , secret <code>{made.secret}</code>. Copy the secret now: it isn't shown again.
              </>
            )}
          </p>
        )}
      </form>
    </Card>
  );
}
