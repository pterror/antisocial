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
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useTitle } from "../title.ts";
import { toUrl } from "../urls.ts";
import { attempt, me as askMe, post, value, type Answer, type Me, type Problem, type Shown } from "./api.ts";
import { withDeviceKey } from "./device-key.ts";
import { makePasskey, signInWithPasskey } from "./passkey.ts";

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

/** An action's outcome, shown where it was taken. */
function useOutcome(): [Outcome, (run: () => Promise<Answer>, done: string | ((a: Answer & { ok: true }) => string), then?: (a: Answer & { ok: true }) => void | Promise<void>) => void] {
  const [o, setO] = useState<Outcome>(null);
  const run = (go: () => Promise<Answer>, done: string | ((a: Answer & { ok: true }) => string), then?: (a: Answer & { ok: true }) => void | Promise<void>) => {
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
  const o = props.o;
  if (o === null) return null;
  if (o.state === "busy") return <p class="account-said" data-state="busy">Working…</p>;
  if (o.state === "done") return <p class="account-said" role="status">{o.text}</p>;
  const email = toUrl({ app: "node", section: "email" });
  return (
    <p class="account-said" role="alert" data-state="bad">
      {o.reason}
      {o.fix === "email" && (
        <>
          {" "}
          {props.admin ? "You can set up email in " : "Whoever runs this node can set up email in "}
          <a href={email} onClick={(e) => { e.preventDefault(); props.go(email); }}>
            Node settings → Email
          </a>
          .
        </>
      )}
    </p>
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

function Card(props: { title: string; children: ComponentChildren; data?: string; level?: 1 | 2 }) {
  const H = props.level === 2 ? "h2" : "h1";
  return (
    <section class="account-card" data-section={props.data}>
      <H>{props.title}</H>
      {props.children}
    </section>
  );
}

export function AccountPage(props: { address: string; magic: boolean; go: Go }) {
  const { go } = props;
  const [o] = useState(() => opened(props.address, props.magic));
  const [me, setMe] = useState<Me | null>(null);
  const [unreachable, setUnreachable] = useState<string | null>(null);
  const [notice, setNotice] = useState(() => {
    const c = carried;
    carried = null;
    return c ?? (o.error !== null ? { text: o.error, bad: true } : o.said !== null ? { text: o.said, bad: false } : null);
  });
  const signedIn = me?.signedIn === true;
  useTitle(signedIn ? "Your account" : o.entry !== null ? "Join" : "Sign in");

  const load = async () => {
    const r = await askMe();
    if (r.ok) {
      setMe(r.me);
      setUnreachable(null);
    } else setUnreachable(r.reason);
  };
  useEffect(() => {
    void load();
    // A fragment that was only a message is taken out of the address at once.
    if (o.entry === null && o.magic === null && (o.said !== null || o.error !== null)) go(clean(props.address), { replace: true });
  }, []);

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

  if (unreachable !== null) {
    return (
      <main class="account">
        <Card title="Your account">
          <p class="account-said" role="alert" data-state="bad">{unreachable}</p>
          <button type="button" onClick={() => void load()}>Try again</button>
        </Card>
      </main>
    );
  }
  if (me === null) return <main class="account"><p class="loading">Loading…</p></main>;
  const admin = me.signedIn && me.admin;
  const state = o.magic !== null ? "link" : o.entry !== null && !me.signedIn ? "join" : o.entry !== null && "invite" in o.entry ? "accept" : me.signedIn ? "in" : "out";
  return (
    <main class="account" data-state={state}>
      {notice !== null && (
        <p class="account-notice" role={notice.bad ? "alert" : "status"} data-state={notice.bad ? "bad" : undefined}>
          {notice.text}
        </p>
      )}
      {state === "link" && o.magic !== null && <UseLink token={o.magic} admin={admin} go={go} done={finish} after={changed} />}
      {state === "join" && o.entry !== null && <Join entry={o.entry} admin={admin} go={go} done={finish} />}
      {state === "accept" && o.entry !== null && "invite" in o.entry && <Accept token={o.entry.invite} admin={admin} go={go} done={finish} />}
      {state === "out" && !me.signedIn && <SignedOut me={me} go={go} after={changed} />}
      {state === "in" && me.signedIn && <SignedIn me={me} go={go} reload={load} after={changed} />}
    </main>
  );
}

function clean(address: string): string {
  const u = new URL(address);
  return `${u.origin}${u.pathname === "/account/magic" ? "/account" : u.pathname}${u.search}`;
}

function UseLink(props: { token: string; admin: boolean; go: Go; done: (text: string, bad?: boolean) => void; after: (text: string) => Promise<void> }) {
  const [out, run] = useOutcome();
  const [name, setName] = useState("");
  return (
    <Card title="Continue?" data="magic">
      <p>This link signs you in once.</p>
      <form
        class="account-form"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => post("magic/use", name.trim() === "" ? { token: props.token } : { token: props.token, signup: { name: name.trim(), invite: null } }),
            "Signed in.",
            async () => {
              props.done("Signed in.");
              await props.after("Signed in.");
            },
          );
        }}
      >
        <label>
          Your name, if you're new here <input name="name" maxLength={64} value={name} onInput={(e) => { setName(e.currentTarget.value); }} />
        </label>
        <button class="primary">Continue</button>
        <Said o={out} admin={props.admin} go={props.go} />
      </form>
    </Card>
  );
}

function Join(props: { entry: { invite: string } | { setup: string }; admin: boolean; go: Go; done: (text: string, bad?: boolean) => void }) {
  const [about, setAbout] = useState<{ live: boolean; to: string | null } | { reason: string } | null>(null);
  const [name, setName] = useState("");
  const [out, run] = useOutcome();
  useEffect(() => {
    if ("setup" in props.entry) return;
    void value("invite/about", { token: props.entry.invite }).then((a) => {
      setAbout(a.ok ? { live: a.value.live === true, to: typeof a.value.to === "string" ? a.value.to : null } : { reason: a.reason });
    });
  }, []);
  const setup = "setup" in props.entry;
  const live = setup || (about !== null && "live" in about && about.live);
  const title = setup ? "Set up this node" : about === null ? "You've been invited" : "reason" in about ? "This invite couldn't be checked" : !about.live ? "This invite has expired or been used up" : about.to !== null ? `You've been invited to ${about.to}` : "You've been invited";
  return (
    <Card title={title} data="join">
      {about !== null && "reason" in about && <p class="account-said" role="alert" data-state="bad">{about.reason}</p>}
      <form
        class="account-form join-form"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim();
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
          What should people call you? <input name="name" maxLength={64} autocomplete="nickname" required value={name} onInput={(e) => { setName(e.currentTarget.value); }} />
        </label>
        <button class="primary" disabled={!live}>
          {setup ? "Create your account" : "Join"}
        </button>
        <Said o={out} admin={props.admin} go={props.go} />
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
      <Said o={out} admin={props.admin} go={props.go} />
    </Card>
  );
}


function SignedOut(props: { me: Me & { signedIn: false }; go: Go; after: (text: string) => Promise<void> }) {
  const { me, go } = props;
  const [passkey, runPasskey] = useOutcome();
  const [email, runEmail] = useOutcome();
  const [other, runOther] = useOutcome();
  const [signup, runSignup] = useOutcome();
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [invite, setInvite] = useState("");
  const signupOf = () => (name.trim() === "" ? null : { name: name.trim(), invite: invite.trim() === "" ? null : invite.trim() });
  const open = me.signups === "open";
  return (
    <>
      <Card title="Sign in" data="sign-in">
        <button type="button" class="primary" data-do="passkey" onClick={() => { runPasskey(signInWithPasskey, "Signed in.", () => props.after("Signed in.")); }}>
          Sign in with a passkey
        </button>
        <Said o={passkey} admin={false} go={go} />
        {me.providers.length > 0 && (
          <ul class="account-providers">
            {me.providers.map((p) => (
              <li key={p.id}>
                <a class="provider" href={`/account/oidc/start/${encodeURIComponent(p.id)}`}>
                  Sign in with {p.name}
                </a>
              </li>
            ))}
          </ul>
        )}
        <form
          class="account-form"
          data-do="magic"
          onSubmit={(e) => {
            e.preventDefault();
            runEmail(() => post("magic/request", { address }), (a) => String(a.said));
          }}
        >
          <label>
            Email <input type="email" name="address" autocomplete="email" required value={address} onInput={(e) => { setAddress(e.currentTarget.value); }} />
          </label>
          <button>Email me a link</button>
          <Said o={email} admin={false} go={go} />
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
              runOther(() => post("recovery", { code }), "Signed in.", () => props.after("Signed in with a recovery code. Make new ones when you can."));
            }}
          >
            <label>
              Recovery code <input name="code" autocomplete="one-time-code" required value={code} onInput={(e) => { setCode(e.currentTarget.value); }} />
            </label>
            <button>Use code</button>
          </form>
          <Said o={other} admin={false} go={go} />
        </details>
      </Card>
      <Card title="New here?" data="sign-up" level={2}>
        {!open && <p class="hint invite-only">This node is invite-only. Ask someone on it for an invite link, or paste one below.</p>}
        <form class="account-form sign-up-form" onSubmit={(e) => { e.preventDefault(); }}>
          <label>
            Your name <input name="name" maxLength={64} value={name} onInput={(e) => { setName(e.currentTarget.value); }} />
          </label>
          <label>
            Invite <input name="invite" placeholder={open ? "optional" : "the code after #invite= in your link"} value={invite} onInput={(e) => { setInvite(e.currentTarget.value); }} />
          </label>
          <p class="hint">You don't need an email. With a passkey or this browser's key, the node never learns one; keep recovery codes, or you can't get back in if you lose the device.</p>
          <span class="account-row">
            <button type="button" class="primary" data-signup="passkey" onClick={() => { const s = signupOf(); if (s === null) { runSignup(() => Promise.resolve({ ok: false, reason: "Give a name first." }), ""); return; } runSignup(() => makePasskey(s), "Account made.", () => props.after("Account made.")); }}>
              Create with a passkey
            </button>
            <button type="button" data-signup="device-key" onClick={() => { const s = signupOf(); if (s === null) { runSignup(() => Promise.resolve({ ok: false, reason: "Give a name first." }), ""); return; } runSignup(() => withDeviceKey(true, { signup: s }), "Account made.", () => props.after("Account made.")); }}>
              Create with this browser's key
            </button>
            {me.providers.map((p) => {
              const s = signupOf();
              const q = s === null ? "" : `?name=${encodeURIComponent(s.name)}${s.invite === null ? "" : `&invite=${encodeURIComponent(s.invite)}`}`;
              return (
                <a key={p.id} class="provider" href={`/account/oidc/start/${encodeURIComponent(p.id)}${q}`} onClick={(e) => { if (s === null) { e.preventDefault(); runSignup(() => Promise.resolve({ ok: false, reason: "Give a name first." }), ""); } }}>
                  Create with {p.name}
                </a>
              );
            })}
          </span>
          <p class="hint">Or ask for a sign-in link by email above, and give your name when you open it.</p>
          <Said o={signup} admin={false} go={go} />
        </form>
      </Card>
    </>
  );
}

function SignedIn(props: { me: Me & { signedIn: true }; go: Go; reload: () => Promise<void>; after: (text: string) => Promise<void> }) {
  const { me, go } = props;
  const [methods, runMethods] = useOutcome();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [email, runEmail] = useOutcome();
  const [address, setAddress] = useState("");
  const [sessions, runSessions] = useOutcome();
  const settings = toUrl({ app: "node", section: "general" });
  return (
    <>
      <Card title="Your account" data="mine">
        <p class="beings">Signed in as {me.names.join(", ") || "a being on this node"}.</p>
        <p class="custody hint">This node holds your key. Whoever runs it can act as you and read anything sealed to you.</p>
        {me.admin && (
          <p>
            <a href={settings} data-link="node-settings" onClick={(e) => { e.preventDefault(); go(settings); }}>
              Node settings
            </a>{" "}
            <span class="hint">{me.owner ? "You own this node." : "You're an admin of this node."}</span>
          </p>
        )}
      </Card>
      <Card title="Ways to sign in" data="methods" level={2}>
        <ul class="methods">
          {me.methods.map((m) => (
            <li key={m.id} data-kind={m.kind}>
              {describe(m)}{" "}
              <button type="button" disabled={me.methods.length === 1} title={me.methods.length === 1 ? "An account keeps at least one way to sign in" : undefined} onClick={() => { runMethods(() => post("unlink", { method: m.id }), "Removed.", props.reload); }}>
                Remove
              </button>
            </li>
          ))}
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
          {me.providers.map((p) => (
            <a key={p.id} class="provider" href={`/account/oidc/start/${encodeURIComponent(p.id)}?link=1`}>
              Add {p.name}
            </a>
          ))}
        </span>
        <Said o={methods} admin={me.admin} go={go} />
        {codes !== null && <ol class="codes">{codes.map((c) => <li key={c}>{c}</li>)}</ol>}
        <form
          class="account-form"
          data-link="magic"
          onSubmit={(e) => {
            e.preventDefault();
            runEmail(() => post("magic/request", { address, link: true }), (a) => String(a.said));
          }}
        >
          <label>
            Add an email <input type="email" name="address" required value={address} onInput={(e) => { setAddress(e.currentTarget.value); }} />
          </label>
          <button>Add by link</button>
          <Said o={email} admin={me.admin} go={go} />
        </form>
      </Card>
      {me.mayInvite && <MakeInvite as={me.beings[0] ?? ""} admin={me.admin} go={go} />}
      <Card title="Sessions" data="sessions" level={2}>
        <span class="account-row">
          <button type="button" data-do="sign-out" onClick={() => { runSessions(() => post("sign-out"), "Signed out.", () => props.after("Signed out.")); }}>
            Sign out
          </button>
          <button type="button" data-do="sign-out-everywhere" onClick={() => { runSessions(() => post("sign-out-everywhere"), "Signed out everywhere.", () => props.after("Signed out everywhere.")); }}>
            Sign out everywhere
          </button>
        </span>
        <Said o={sessions} admin={me.admin} go={go} />
      </Card>
    </>
  );
}

/** Making an invite to the node, as the account's first being; also in the node's settings. */
export function MakeInvite(props: { as: string; admin: boolean; go: Go; made?: () => void }) {
  const [uses, setUses] = useState("1");
  const [days, setDays] = useState("7");
  const [link, setLink] = useState<string | null>(null);
  const [out, run] = useOutcome();
  return (
    <Card title="Invite someone" data="invite" level={2}>
      <form
        class="account-form invite"
        onSubmit={(e) => {
          e.preventDefault();
          const u = Number(uses);
          const d = Number(days);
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
            Uses <input name="uses" inputMode="numeric" value={uses} onInput={(e) => { setUses(e.currentTarget.value); }} />
          </label>
          <label>
            Days <input name="days" inputMode="decimal" value={days} onInput={(e) => { setDays(e.currentTarget.value); }} />
          </label>
        </span>
        <button>Make invite</button>
        <Said o={out} admin={props.admin} go={props.go} />
        {link !== null && <input class="invite-link" readOnly value={link} onFocus={(e) => { e.currentTarget.select(); }} />}
      </form>
    </Card>
  );
}

export { Card, Said, useOutcome, type Outcome };

/** An invite's grants the core refused when it was used are said, not left out. */
function withRefused(text: string, a: Answer & { ok: true }): string {
  const refused = Array.isArray(a.refused) ? (a.refused as string[]) : [];
  return refused.length === 0 ? text : `${text} The invite couldn't give you everything it was for: ${refused.join(", ")} was refused, since whoever made it no longer holds that role.`;
}
