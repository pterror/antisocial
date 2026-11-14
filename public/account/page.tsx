/**
 * The node's account page, drawn in a tab at the node's own address (`<origin>/account`), as real
 * platforms keep account settings inside the app: sign in by any method, make an account, join by
 * an invite or the setup link, use a sign-in link, and, signed in, manage the ways in, invites and
 * sessions. Every outcome is said beside the control that caused it.
 *
 * Invite, setup and sign-in-link tokens, and what an OIDC return says, arrive in the address's
 * fragment, which browsers don't send to servers. Once one is used, the tab's address is replaced
 * with the page's own, so the token leaves the history.
 */
import { createSignal, For, Match, onMount, Show, Switch, type Accessor, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { useTitle } from "../title.ts";
import { toUrl } from "../urls.ts";
import { attempt, me as askMe, post, value, type Answer, type Me, type Problem, type Shown } from "./api.ts";
import { withDeviceKey } from "./device-key.ts";
import { makePasskey, signInWithPasskey } from "./passkey.ts";
import { decodeExportData, ExportPanel } from "../space/modules/export-data.tsx";
import { httpExportApi } from "../../src/export.ts";

type Go = (url: string, opts?: { replace?: boolean }) => void;

/** What the page was opened with, from its address. */
interface Opened {
  entry: { invite: string } | { setup: string } | null;
  magic: string | null;
  said: string | null;
  error: string | null;
  next: string | null;
}

function opened(address: string, magicPage: boolean): Opened {
  const u = new URL(address);
  const hash = u.hash.slice(1);
  const f = new URLSearchParams(hash);
  const setup = f.get("setup");
  const invite = f.get("invite");
  return {
    entry: setup !== null ? { setup } : invite !== null ? { invite } : null,
    magic: magicPage && hash !== "" ? hash : null,
    said: hash === "signed-in" ? "Signed in." : hash === "linked" ? "That provider was added to your account." : null,
    error: f.get("error"),
    next: u.searchParams.get("next"),
  };
}

/** A notice carried past the address being replaced, which draws the page again. */
let carried: { text: string; bad: boolean } | null = null;

type Outcome = { state: "busy" } | { state: "done"; text: string } | ({ state: "failed" } & Problem) | null;

type Run = (run: () => Promise<Answer>, done: string | ((a: Answer & { ok: true }) => string), then?: (a: Answer & { ok: true }) => void | Promise<void>) => void;

/** An action's outcome, shown where it was taken. */
function useOutcome(): [Accessor<Outcome>, Run] {
  const [o, setO] = createSignal<Outcome>(null);
  const run: Run = (go, done, then) => {
    setO({ state: "busy" });
    void attempt(go).then(async (a) => {
      if (!a.ok) {
        setO(a.fix === undefined ? { state: "failed", reason: a.reason } : { state: "failed", reason: a.reason, fix: a.fix });
        return;
      }
      setO({ state: "done", text: typeof done === "string" ? done : done(a) });
      await then?.(a);
    });
  };
  return [o, run];
}

function Said(props: { o: Outcome; admin: boolean; go: Go }) {
  const email = toUrl({ app: "node", section: "email" });
  return (
    <Switch>
      <Match when={props.o?.state === "busy"}>
        <p class="account-said" data-state="busy">Working…</p>
      </Match>
      <Match when={props.o?.state === "done" ? props.o : null}>
        {(o) => <p class="account-said" role="status">{o().text}</p>}
      </Match>
      <Match when={props.o?.state === "failed" ? props.o : null}>
        {(o) => (
          <p class="account-said" role="alert" data-state="bad">
            {o().reason}
            <Show when={o().fix === "email"}>
              {" "}
              {props.admin ? "You can set up email in " : "Whoever runs this node can set up email in "}
              <a href={email} onClick={(e) => { e.preventDefault(); props.go(email); }}>
                Node settings → Email
              </a>
              .
            </Show>
          </p>
        )}
      </Match>
    </Switch>
  );
}

function describe(m: Shown): string {
  switch (m.kind) {
    case "passkey":
      return m.backedUp === true ? "Passkey (synced)" : "Passkey (this device only)";
    case "device-key":
      return "This browser's key, or another device's";
    case "recovery":
      return `Recovery codes (${String(m.left ?? 0)} left)`;
    case "email":
      return `Email ${m.address ?? ""}`;
    case "oidc":
      return `Signed in with ${m.issuer ?? ""}`;
    default:
      return m.kind;
  }
}

function Card(props: { title: string; children: JSX.Element; data?: string; level?: 1 | 2 }) {
  return (
    <section class="account-card" data-section={props.data}>
      <Dynamic component={props.level === 2 ? "h2" : "h1"}>{props.title}</Dynamic>
      {props.children}
    </section>
  );
}

export function AccountPage(props: { address: string; magic: boolean; go: Go }) {
  const { go } = props;
  const o = opened(props.address, props.magic);
  const [me, setMe] = createSignal<Me | null>(null);
  const [unreachable, setUnreachable] = createSignal<string | null>(null);
  const c = carried;
  carried = null;
  const [notice, setNotice] = createSignal(c ?? (o.error !== null ? { text: o.error, bad: true } : o.said !== null ? { text: o.said, bad: false } : null));
  const signedIn = () => me()?.signedIn === true;
  useTitle(() => (signedIn() ? "Your account" : o.entry !== null ? "Join" : "Sign in"));

  const load = async () => {
    const r = await askMe();
    if (r.ok) {
      setMe(r.me);
      setUnreachable(null);
    } else setUnreachable(r.reason);
  };
  onMount(() => {
    void load();
    // A fragment that was only a message is taken out of the address at once.
    if (o.entry === null && o.magic === null && (o.said !== null || o.error !== null)) go(clean(props.address), { replace: true });
  });

  /** The page's own address, its token used: the notice is said again once the page is drawn afresh. */
  const finish = (text: string, bad = false) => {
    carried = { text, bad };
    go(clean(props.address), { replace: true });
  };
  /** After signing in, out or up, the page draws another state: what happened is said at its top. */
  const changed = async (text: string) => {
    setNotice({ text, bad: false });
    if (o.next?.startsWith("/oauth/") === true) {
      location.assign(o.next);
      return;
    }
    await load();
  };

  const admin = () => {
    const m = me();
    return m !== null && m.signedIn && m.admin;
  };
  const state = () => {
    const m = me();
    if (m === null) return null;
    return o.magic !== null ? "link" : o.entry !== null && !m.signedIn ? "join" : o.entry !== null && "invite" in o.entry ? "accept" : m.signedIn ? "in" : "out";
  };
  const signedOut = () => {
    const m = me();
    return m !== null && !m.signedIn ? m : null;
  };
  const signedInMe = () => {
    const m = me();
    return m?.signedIn === true ? m : null;
  };
  return (
    <Switch>
      <Match when={unreachable()}>
        {(reason) => (
          <main class="account">
            <Card title="Your account">
              <p class="account-said" role="alert" data-state="bad">{reason()}</p>
              <button type="button" onClick={() => void load()}>Try again</button>
            </Card>
          </main>
        )}
      </Match>
      <Match when={me() === null}>
        <main class="account"><p class="loading">Loading…</p></main>
      </Match>
      <Match when={true}>
        <main class="account" data-state={state() ?? undefined}>
          <Show when={notice()}>
            {(n) => (
              <p class="account-notice" role={n().bad ? "alert" : "status"} data-state={n().bad ? "bad" : undefined}>
                {n().text}
              </p>
            )}
          </Show>
          <Switch>
            <Match when={state() === "link" ? o.magic : null}>{(token) => <UseLink token={token()} admin={admin()} go={go} done={finish} after={changed} />}</Match>
            <Match when={state() === "join" ? o.entry : null}>{(entry) => <Join entry={entry()} admin={admin()} go={go} done={finish} />}</Match>
            <Match when={state() === "accept" && o.entry !== null && "invite" in o.entry ? o.entry.invite : null}>{(token) => <Accept token={token()} admin={admin()} go={go} done={finish} />}</Match>
            <Match when={state() === "out" ? signedOut() : null}>{(m) => <SignedOut me={m()} go={go} after={changed} />}</Match>
            <Match when={state() === "in" ? signedInMe() : null}>{(m) => <SignedIn me={m()} go={go} reload={load} after={changed} />}</Match>
          </Switch>
        </main>
      </Match>
    </Switch>
  );
}

function clean(address: string): string {
  const u = new URL(address);
  return `${u.origin}${u.pathname === "/account/magic" ? "/account" : u.pathname}${u.search}`;
}

function UseLink(props: { token: string; admin: boolean; go: Go; done: (text: string, bad?: boolean) => void; after: (text: string) => Promise<void> }) {
  const [out, run] = useOutcome();
  const [name, setName] = createSignal("");
  return (
    <Card title="Continue?" data="magic">
      <p>This link signs you in once.</p>
      <form
        class="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name().trim();
          run(
            () => post("magic/use", n === "" ? { token: props.token } : { token: props.token, signup: { name: n, invite: null } }),
            "Signed in.",
            async () => {
              props.done("Signed in.");
              await props.after("Signed in.");
            },
          );
        }}
      >
        <label>
          Your name, if you're new here <input name="name" maxLength={64} value={name()} onInput={(e) => { setName(e.currentTarget.value); }} />
        </label>
        <button class="primary">Continue</button>
        <Said o={out()} admin={props.admin} go={props.go} />
      </form>
    </Card>
  );
}

function Join(props: { entry: { invite: string } | { setup: string }; admin: boolean; go: Go; done: (text: string, bad?: boolean) => void }) {
  const [about, setAbout] = createSignal<{ live: boolean; to: string | null } | { reason: string } | null>(null);
  const [name, setName] = createSignal("");
  const [out, run] = useOutcome();
  onMount(() => {
    const entry = props.entry;
    if ("setup" in entry) return;
    void value("invite/about", { token: entry.invite }).then((a) => {
      setAbout(a.ok ? { live: a.value.live === true, to: typeof a.value.to === "string" ? a.value.to : null } : { reason: a.reason });
    });
  });
  const setup = () => "setup" in props.entry;
  const live = () => {
    const a = about();
    return setup() || (a !== null && "live" in a && a.live);
  };
  const title = () => {
    const a = about();
    return setup() ? "Set up this node" : a === null ? "You've been invited" : "reason" in a ? "This invite couldn't be checked" : !a.live ? "This invite has expired or been used up" : a.to !== null ? `You've been invited to ${a.to}` : "You've been invited";
  };
  const problem = () => {
    const a = about();
    return a !== null && "reason" in a ? a.reason : null;
  };
  return (
    <Card title={title()} data="join">
      <Show when={problem()}>{(reason) => <p class="account-said" role="alert" data-state="bad">{reason()}</p>}</Show>
      <form
        class="account-form join-form"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name().trim();
          if (n === "") return;
          const entry = props.entry;
          run(
            () => withDeviceKey(true, { signup: { name: n, ...entry } }),
            (a) => (a.owner === true ? "This node is yours." : "Welcome."),
            async (a) => {
              if (a.existing === true && "invite" in entry) {
                const accepted = await post("invite/accept", { token: entry.invite });
                props.done(accepted.ok ? "You were already signed up here, so the invite went to that account." : accepted.reason, !accepted.ok);
                return;
              }
              props.done(withRefused(a.owner === true ? "This node is yours. Add a passkey or an email so you can sign in from other devices too." : "Welcome. Add a passkey or an email so you can sign in from other devices too.", a));
            },
          );
        }}
      >
        <label>
          What should people call you? <input name="name" maxLength={64} autocomplete="nickname" required value={name()} onInput={(e) => { setName(e.currentTarget.value); }} />
        </label>
        <button class="primary" disabled={!live()}>
          {setup() ? "Create your account" : "Join"}
        </button>
        <Said o={out()} admin={props.admin} go={props.go} />
      </form>
      <p class="hint">This node will hold your key for you, so whoever runs it can act as you and read what's sealed to you. You can add a passkey, an email or another sign-in afterwards.</p>
    </Card>
  );
}

function Accept(props: { token: string; admin: boolean; go: Go; done: (text: string, bad?: boolean) => void }) {
  const [out, run] = useOutcome();
  return (
    <Card title="You've been invited" data="accept">
      <button type="button" class="primary" onClick={() => { run(() => post("invite/accept", { token: props.token }), "You're in.", (a) => { props.done(withRefused("You're in.", a)); }); }}>
        Accept invite
      </button>
      <Said o={out()} admin={props.admin} go={props.go} />
    </Card>
  );
}

function SignedOut(props: { me: Me & { signedIn: false }; go: Go; after: (text: string) => Promise<void> }) {
  const go = props.go;
  const [passkey, runPasskey] = useOutcome();
  const [email, runEmail] = useOutcome();
  const [other, runOther] = useOutcome();
  const [signup, runSignup] = useOutcome();
  const [address, setAddress] = createSignal("");
  const [code, setCode] = createSignal("");
  const [name, setName] = createSignal("");
  const [invite, setInvite] = createSignal("");
  const signupOf = () => (name().trim() === "" ? null : { name: name().trim(), invite: invite().trim() === "" ? null : invite().trim() });
  const open = () => props.me.signups === "open";
  const nameFirst = () => {
    runSignup(() => Promise.resolve({ ok: false, reason: "Give a name first." }), "");
  };
  return (
    <>
      <Card title="Sign in" data="sign-in">
        <button type="button" class="primary" data-do="passkey" onClick={() => { runPasskey(signInWithPasskey, "Signed in.", () => props.after("Signed in.")); }}>
          Sign in with a passkey
        </button>
        <Said o={passkey()} admin={false} go={go} />
        <Show when={props.me.providers.length > 0}>
          <ul class="account-providers">
            <For each={props.me.providers}>
              {(p) => (
                <li>
                  <a class="provider" href={`/account/oidc/start/${encodeURIComponent(p.id)}`}>
                    Sign in with {p.name}
                  </a>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <form
          class="account-form"
          data-do="magic"
          onSubmit={(e) => {
            e.preventDefault();
            runEmail(() => post("magic/request", { address: address() }), (a) => String(a.said));
          }}
        >
          <label>
            Email <input type="email" name="address" autocomplete="email" required value={address()} onInput={(e) => { setAddress(e.currentTarget.value); }} />
          </label>
          <button>Email me a link</button>
          <Said o={email()} admin={false} go={go} />
        </form>
        <details>
          <summary>Other ways</summary>
          <button type="button" data-do="device-key" onClick={() => { runOther(() => withDeviceKey(false, {}), "Signed in.", () => props.after("Signed in.")); }}>
            Use this browser's key
          </button>
          <form
            class="account-form"
            data-do="recovery"
            onSubmit={(e) => {
              e.preventDefault();
              runOther(() => post("recovery", { code: code() }), "Signed in.", () => props.after("Signed in with a recovery code. Make new ones when you can."));
            }}
          >
            <label>
              Recovery code <input name="code" autocomplete="one-time-code" required value={code()} onInput={(e) => { setCode(e.currentTarget.value); }} />
            </label>
            <button>Use code</button>
          </form>
          <Said o={other()} admin={false} go={go} />
        </details>
      </Card>
      <Card title="New here?" data="sign-up" level={2}>
        <Show when={!open()}>
          <p class="hint invite-only">This node is invite-only. Ask someone on it for an invite link, or paste one below.</p>
        </Show>
        <form class="account-form sign-up-form" onSubmit={(e) => { e.preventDefault(); }}>
          <label>
            Your name <input name="name" maxLength={64} value={name()} onInput={(e) => { setName(e.currentTarget.value); }} />
          </label>
          <label>
            Invite <input name="invite" placeholder={open() ? "optional" : "the code after #invite= in your link"} value={invite()} onInput={(e) => { setInvite(e.currentTarget.value); }} />
          </label>
          <p class="hint">You don't need an email. With a passkey or this browser's key, the node never learns one; keep recovery codes, or you can't get back in if you lose the device.</p>
          <span class="account-row">
            <button type="button" class="primary" data-signup="passkey" onClick={() => { const s = signupOf(); if (s === null) { nameFirst(); return; } runSignup(() => makePasskey(s), "Account made.", () => props.after("Account made.")); }}>
              Create with a passkey
            </button>
            <button type="button" data-signup="device-key" onClick={() => { const s = signupOf(); if (s === null) { nameFirst(); return; } runSignup(() => withDeviceKey(true, { signup: s }), "Account made.", () => props.after("Account made.")); }}>
              Create with this browser's key
            </button>
            <For each={props.me.providers}>
              {(p) => {
                const q = () => {
                  const s = signupOf();
                  return s === null ? "" : `?name=${encodeURIComponent(s.name)}${s.invite === null ? "" : `&invite=${encodeURIComponent(s.invite)}`}`;
                };
                return (
                  <a class="provider" href={`/account/oidc/start/${encodeURIComponent(p.id)}${q()}`} onClick={(e) => { if (signupOf() === null) { e.preventDefault(); nameFirst(); } }}>
                    Create with {p.name}
                  </a>
                );
              }}
            </For>
          </span>
          <p class="hint">Or ask for a sign-in link by email above, and give your name when you open it.</p>
          <Said o={signup()} admin={false} go={go} />
        </form>
      </Card>
    </>
  );
}

function SignedIn(props: { me: Me & { signedIn: true }; go: Go; reload: () => Promise<void>; after: (text: string) => Promise<void> }) {
  const go = props.go;
  const [methods, runMethods] = useOutcome();
  const [codes, setCodes] = createSignal<string[] | null>(null);
  const [email, runEmail] = useOutcome();
  const [address, setAddress] = createSignal("");
  const [sessions, runSessions] = useOutcome();
  const settings = toUrl({ app: "node", section: "general" });
  return (
    <>
      <Card title="Your account" data="mine">
        <p class="beings">Signed in as {props.me.names.join(", ") || "a being on this node"}.</p>
        <p class="custody hint">This node holds your key. Whoever runs it can act as you and read anything sealed to you.</p>
        <Show when={props.me.admin}>
          <p>
            <a href={settings} data-link="node-settings" onClick={(e) => { e.preventDefault(); go(settings); }}>
              Node settings
            </a>{" "}
            <span class="hint">{props.me.owner ? "You own this node." : "You're an admin of this node."}</span>
          </p>
        </Show>
      </Card>
      <Card title="Ways to sign in" data="methods" level={2}>
        <ul class="methods">
          <For each={props.me.methods}>
            {(m) => (
              <li data-kind={m.kind}>
                {describe(m)}{" "}
                <button type="button" disabled={props.me.methods.length === 1} title={props.me.methods.length === 1 ? "An account keeps at least one way to sign in" : undefined} onClick={() => { runMethods(() => post("unlink", { method: m.id }), "Removed.", props.reload); }}>
                  Remove
                </button>
              </li>
            )}
          </For>
        </ul>
        <span class="account-row">
          <button type="button" data-link="passkey" onClick={() => { runMethods(() => makePasskey(null), "Passkey added.", props.reload); }}>
            Add a passkey
          </button>
          <button type="button" data-link="device-key" onClick={() => { runMethods(() => withDeviceKey(true, { link: true }), "This browser's key was added.", props.reload); }}>
            Add this browser's key
          </button>
          <button type="button" data-link="recovery" onClick={() => { runMethods(() => post("recovery/codes"), "Keep these somewhere safe. Each works once, and they're shown only now.", async (a) => { setCodes(Array.isArray(a.codes) ? (a.codes as string[]) : []); await props.reload(); }); }}>
            New recovery codes
          </button>
          <For each={props.me.providers}>
            {(p) => (
              <a class="provider" href={`/account/oidc/start/${encodeURIComponent(p.id)}?link=1`}>
                Add {p.name}
              </a>
            )}
          </For>
        </span>
        <Said o={methods()} admin={props.me.admin} go={go} />
        <Show when={codes()}>
          {(list) => (
            <ol class="codes">
              <For each={list()}>{(c) => <li>{c}</li>}</For>
            </ol>
          )}
        </Show>
        <form
          class="account-form"
          data-link="magic"
          onSubmit={(e) => {
            e.preventDefault();
            runEmail(() => post("magic/request", { address: address(), link: true }), (a) => String(a.said));
          }}
        >
          <label>
            Add an email <input type="email" name="address" required value={address()} onInput={(e) => { setAddress(e.currentTarget.value); }} />
          </label>
          <button>Add by link</button>
          <Said o={email()} admin={props.me.admin} go={go} />
        </form>
      </Card>
      <Show when={props.me.mayInvite}>
        <MakeInvite as={props.me.beings[0] ?? ""} admin={props.me.admin} go={go} />
      </Show>
      <Tokens me={props.me} go={go} />
      <For each={props.me.beings.slice(0, 1)}>
        {(being) => (
          <Card title="Your data" data="export" level={2}>
            <ExportPanel o={decodeExportData({ title: "", note: "Download an archive of what you've made on this node, as this account's being reads it: your profiles, posts, messages, reactions, follows and settings, with the files you attached, as JSON and the files in a zip." })} n={{ api: httpExportApi("", { device: "this node", as: being }), me: () => ({ id: being, name: props.me.names[0] ?? "data" }), icon: () => null }} />
          </Card>
        )}
      </For>
      <Card title="Sessions" data="sessions" level={2}>
        <span class="account-row">
          <button type="button" data-do="sign-out" onClick={() => { runSessions(() => post("sign-out"), "Signed out.", () => props.after("Signed out.")); }}>
            Sign out
          </button>
          <button type="button" data-do="sign-out-everywhere" onClick={() => { runSessions(() => post("sign-out-everywhere"), "Signed out everywhere.", () => props.after("Signed out everywhere.")); }}>
            Sign out everywhere
          </button>
        </span>
        <Said o={sessions()} admin={props.me.admin} go={go} />
      </Card>
    </>
  );
}

/** Making an invite to the node, as the account's first being; also in the node's settings. */
export function MakeInvite(props: { as: string; admin: boolean; go: Go; made?: () => void }) {
  const [uses, setUses] = createSignal("1");
  const [days, setDays] = createSignal("7");
  const [link, setLink] = createSignal<string | null>(null);
  const [out, run] = useOutcome();
  return (
    <Card title="Invite someone" data="invite" level={2}>
      <form
        class="account-form invite"
        onSubmit={(e) => {
          e.preventDefault();
          const u = Number(uses());
          const d = Number(days());
          if (!Number.isInteger(u) || u < 1 || !(d > 0)) {
            run(() => Promise.resolve({ ok: false, reason: "Uses is a whole number from 1, and days more than 0." }), "");
            return;
          }
          run(() => post("invite", { as: props.as, maxUses: u, lasts: d * 24 * 60 * 60 * 1000 }), "Invite made. Send this link to who you're inviting.", (a) => {
            setLink(String(a.link));
            props.made?.();
          });
        }}
      >
        <span class="account-row">
          <label>
            Uses <input name="uses" inputMode="numeric" value={uses()} onInput={(e) => { setUses(e.currentTarget.value); }} />
          </label>
          <label>
            Days <input name="days" inputMode="decimal" value={days()} onInput={(e) => { setDays(e.currentTarget.value); }} />
          </label>
        </span>
        <button>Make invite</button>
        <Said o={out()} admin={props.admin} go={props.go} />
        <Show when={link()}>{(l) => <input class="invite-link" readOnly value={l()} onFocus={(e) => { e.currentTarget.select(); }} />}</Show>
      </form>
    </Card>
  );
}

interface TokenShown {
  id: string;
  label: string;
  beings: string[] | null;
  admin: boolean;
  created: number;
  expires: number;
}

/**
 * Tokens for programs (a bot, a script, another client): each acts through the same API as this
 * page, as all of the account's beings or one, with or without the account's rights over the node.
 * A new token is shown once.
 */
function Tokens(props: { me: Me & { signedIn: true }; go: Go }) {
  const [label, setLabel] = createSignal("");
  const [as, setAs] = createSignal<string | null>(null);
  const [admin, setAdmin] = createSignal(false);
  const [days, setDays] = createSignal("90");
  const [made, setMade] = createSignal<string | null>(null);
  const [tokens, setTokens] = createSignal<TokenShown[]>([]);
  const [out, run] = useOutcome();
  const [listed, runList] = useOutcome();
  const list = () => {
    runList(() => post("tokens"), "", (a) => { setTokens(Array.isArray(a.tokens) ? (a.tokens as TokenShown[]) : []); });
  };
  list();
  const nameOf = (being: string) => props.me.names[props.me.beings.indexOf(being)] ?? being;
  return (
    <Card title="Tokens for programs" data="tokens" level={2}>
      <form
        class="account-form tokens"
        onSubmit={(e) => {
          e.preventDefault();
          const d = Number(days());
          if (!(d > 0)) {
            run(() => Promise.resolve({ ok: false, reason: "Days is a number more than 0." }), "");
            return;
          }
          const beings = as();
          run(() => post("tokens/make", { label: label() === "" ? "a program" : label(), beings: beings === null ? null : [beings], admin: admin(), lasts: d * 24 * 60 * 60 * 1000 }), "Token made. Copy it now: it isn't shown again.", (a) => {
            setMade(String(a.token));
            list();
          });
        }}
      >
        <label>
          Name <input name="label" value={label()} onInput={(e) => { setLabel(e.currentTarget.value); }} />
        </label>
        <fieldset>
          <legend>Acts as</legend>
          <label>
            <input type="radio" name="as" checked={as() === null} onChange={() => { setAs(null); }} /> every being of this account
          </label>
          <For each={props.me.beings}>
            {(b) => (
              <label>
                <input type="radio" name="as" checked={as() === b} onChange={() => { setAs(b); }} /> {nameOf(b)} only
              </label>
            )}
          </For>
        </fieldset>
        <Show when={props.me.admin}>
          <label>
            <input type="checkbox" name="admin" checked={admin()} onChange={(e) => { setAdmin(e.currentTarget.checked); }} /> may change this node's settings
          </label>
        </Show>
        <label>
          Days <input name="days" inputMode="decimal" value={days()} onInput={(e) => { setDays(e.currentTarget.value); }} />
        </label>
        <button>Make token</button>
        <Said o={out()} admin={props.me.admin} go={props.go} />
        <Show when={made()}>{(t) => <input class="token-made" readOnly value={t()} onFocus={(e) => { e.currentTarget.select(); }} />}</Show>
      </form>
      <ul class="account-list tokens-list" aria-busy={listed()?.state === "busy"}>
        <For each={tokens()}>
          {(t) => (
            <li data-token={t.id}>
              <span>{t.label}</span> <span>{t.beings === null ? "every being" : t.beings.map(nameOf).join(", ")}</span>
              {t.admin ? <span> · node settings</span> : null} <time dateTime={new Date(t.expires).toISOString()}>until {new Date(t.expires).toLocaleDateString()}</time>{" "}
              <button type="button" data-do="revoke-token" onClick={() => { run(() => post("tokens/revoke", { id: t.id }), "Token revoked.", list); }}>
                Revoke
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={listed()?.state === "failed"}>
        <Said o={listed()} admin={props.me.admin} go={props.go} />
      </Show>
    </Card>
  );
}

export { Card, Said, useOutcome, type Outcome };

/** An invite's grants the core refused when it was used are said, not left out. */
function withRefused(text: string, a: Answer & { ok: true }): string {
  const refused = Array.isArray(a.refused) ? (a.refused as string[]) : [];
  return refused.length === 0 ? text : `${text} The invite couldn't give you everything it was for: ${refused.join(", ")} was refused, since whoever made it no longer holds that role.`;
}
