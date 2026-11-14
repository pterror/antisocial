/**
 * The sign-in page. Every request goes to `/account/api/*` as JSON from this origin, which the node
 * requires (CSRF). A device key is an ECDSA P-256 key pair made here with its private half not
 * extractable, kept in IndexedDB; only its public half and signatures ever leave the page.
 * Invite and magic-link tokens arrive in the URL's fragment, which browsers don't send to servers.
 */
import { startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";

interface Shown {
  id: string;
  kind: string;
  added: number;
  address?: string;
  issuer?: string;
  left?: number;
  backedUp?: boolean;
}

type Me =
  | { signedIn: false; providers: { id: string; name: string }[]; signups: "open" | "invite" }
  | { signedIn: true; beings: string[]; methods: Shown[]; providers: { id: string; name: string }[]; signups: "open" | "invite"; owner: boolean; mayInvite: boolean; session: { method: string } };

const $ = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`no ${sel}`);
  return el;
};

async function api(path: string, body: object): Promise<Record<string, unknown>> {
  const r = await fetch(`/account/api/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
  return (await r.json()) as Record<string, unknown>;
}

function say(text: string, bad = false): void {
  const n = $(".notice");
  n.textContent = text;
  n.hidden = false;
  if (bad) n.dataset.state = "bad";
  else delete n.dataset.state;
}

function outcome(r: Record<string, unknown>, done: string): boolean {
  if (r.ok === true) {
    say(done);
    return true;
  }
  say(typeof r.reason === "string" ? r.reason : "that didn't work", true);
  return false;
}

const fragment = new URLSearchParams(location.hash.slice(1));
const magicToken = location.pathname === "/account/magic" ? location.hash.slice(1) : null;
/** An invite or the setup link this page was opened with, until it's used. */
let entry: { invite: string } | { setup: string } | null = fragment.get("setup") !== null ? { setup: fragment.get("setup") ?? "" } : fragment.get("invite") !== null ? { invite: fragment.get("invite") ?? "" } : null;

function entered(): void {
  entry = null;
  history.replaceState(null, "", "/account");
}

function signupFields(): { name: string; invite: string | null } | null {
  const form = $(".sign-up-form") as HTMLFormElement;
  const name = (form.elements.namedItem("name") as HTMLInputElement).value.trim();
  const invite = (form.elements.namedItem("invite") as HTMLInputElement).value.trim();
  if (name === "") {
    say("give a name first", true);
    return null;
  }
  return { name, invite: invite === "" ? null : invite };
}

// --- The device's key -------------------------------------------------------------------------

function idb<T>(run: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("antisocial-account", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = () => {
      reject(open.error ?? new Error("IndexedDB failed"));
    };
    open.onsuccess = () => {
      const req = run(open.result.transaction("keys", mode).objectStore("keys"));
      req.onsuccess = () => {
        resolve(req.result);
      };
      req.onerror = () => {
        reject(req.error ?? new Error("IndexedDB failed"));
      };
    };
  });
}

async function deviceKey(make: boolean): Promise<CryptoKeyPair | null> {
  const held = (await idb((s) => s.get("device"), "readonly")) as CryptoKeyPair | undefined;
  if (held) return held;
  if (!make) return null;
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  await idb((s) => s.put(pair, "device"), "readwrite");
  return pair;
}

async function withDeviceKey(make: boolean, extra: object): Promise<Record<string, unknown> | null> {
  const pair = await deviceKey(make);
  if (!pair) {
    say("this device has no key for this node", true);
    return null;
  }
  const { challenge } = (await api("device-key/challenge", {})) as { challenge: string };
  const text = `antisocial device key v1\n${location.origin}\n${challenge}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(text)));
  const signature = btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return api("device-key", { publicKey: await crypto.subtle.exportKey("jwk", pair.publicKey), challenge, signature, ...extra });
}

// --- Actions ----------------------------------------------------------------------------------

async function afterSignIn(): Promise<void> {
  const next = new URLSearchParams(location.search).get("next");
  if (next?.startsWith("/oauth/") === true) location.assign(next);
  else await draw();
}

async function passkeySignIn(): Promise<void> {
  const options = (await api("passkey/options", {})) as unknown as PublicKeyCredentialRequestOptionsJSON;
  const response = await startAuthentication({ optionsJSON: options });
  if (outcome(await api("passkey", { response }), "signed in")) await afterSignIn();
}

async function passkeyCreate(link: boolean): Promise<void> {
  const signup = link ? null : signupFields();
  if (!link && !signup) return;
  const options = (await api("passkey/register-options", { name: signup?.name ?? "account" })) as unknown as PublicKeyCredentialCreationOptionsJSON;
  const response = await startRegistration({ optionsJSON: options });
  if (outcome(await api("passkey/register", link ? { response, link: true } : { response, signup }), link ? "passkey added" : "account made")) await afterSignIn();
}

const handlers: Record<string, () => Promise<void>> = {
  passkey: passkeySignIn,
  "device-key": async () => {
    const r = await withDeviceKey(false, {});
    if (r && outcome(r, "signed in")) await afterSignIn();
  },
  "use-link": async () => {
    if (magicToken === null) return;
    const signup = ($(".sign-up-form") as HTMLFormElement).elements.namedItem("name") as HTMLInputElement;
    const r = await api("magic/use", signup.value.trim() === "" ? { token: magicToken } : { token: magicToken, signup: { name: signup.value.trim(), invite: null } });
    history.replaceState(null, "", "/account");
    if (outcome(r, "signed in")) await afterSignIn();
  },
  accept: async () => {
    if (entry === null || !("invite" in entry)) return;
    const r = await api("invite/accept", { token: entry.invite });
    entered();
    if (outcome(r, "you're in")) await draw();
  },
  "sign-out": async () => {
    await api("sign-out", {});
    await draw();
  },
  "sign-out-everywhere": async () => {
    await api("sign-out-everywhere", {});
    say("signed out everywhere");
    await draw();
  },
};

function on(sel: string, fn: (el: HTMLElement) => Promise<void>, event = "click"): void {
  for (const el of document.querySelectorAll<HTMLElement>(sel)) {
    el.addEventListener(event, (e) => {
      e.preventDefault();
      fn(el).catch((err: unknown) => {
        say(err instanceof Error ? err.message : String(err), true);
      });
    });
  }
}

on("button[data-do]", (el) => handlers[el.dataset.do ?? ""]?.() ?? Promise.resolve());
on(
  "form[data-do=magic], form[data-link=magic]",
  async (el) => {
    const address = ((el as HTMLFormElement).elements.namedItem("address") as HTMLInputElement).value;
    const r = await api("magic/request", { address, link: el.dataset.link === "magic" });
    say(typeof r.said === "string" ? r.said : typeof r.reason === "string" ? r.reason : "", r.ok !== true);
  },
  "submit",
);
on(
  "form[data-do=recovery]",
  async (el) => {
    const code = ((el as HTMLFormElement).elements.namedItem("code") as HTMLInputElement).value;
    if (outcome(await api("recovery", { code }), "signed in with a recovery code; make new ones when you can")) await afterSignIn();
  },
  "submit",
);
on("button[data-signup]", async (el) => {
  const how = el.dataset.signup;
  if (how === "passkey") return passkeyCreate(false);
  const signup = signupFields();
  if (!signup) return;
  if (how === "device-key") {
    const r = await withDeviceKey(true, { signup });
    if (r && outcome(r, "account made")) await afterSignIn();
  } else if (how === "magic") {
    const address = prompt("Your email") ?? "";
    const r = await api("magic/request", { address });
    say(typeof r.said === "string" ? `${r.said} Open it here, then give the same name.` : "that isn't an email address", r.ok !== true);
  }
});
on("button[data-link]", async (el) => {
  const how = el.dataset.link;
  if (how === "passkey") return passkeyCreate(true);
  if (how === "device-key") {
    const r = await withDeviceKey(true, { link: true });
    if (r && outcome(r, "this device's key was added")) await draw();
  } else if (how === "recovery") {
    const r = await api("recovery/codes", {});
    if (!outcome(r, "keep these somewhere safe; each works once, and they're shown only now")) return;
    const list = $(".codes");
    list.replaceChildren(...(r.codes as string[]).map((c) => Object.assign(document.createElement("li"), { textContent: c })));
    list.hidden = false;
    await draw();
  }
});
on(
  "form.invite",
  async (el) => {
    const f = el as HTMLFormElement;
    const me = (await (await fetch("/account/api/me")).json()) as Me;
    if (!me.signedIn) return;
    const uses = Number((f.elements.namedItem("uses") as HTMLInputElement).value);
    const days = Number((f.elements.namedItem("days") as HTMLInputElement).value);
    const r = await api("invite", { as: me.beings[0], maxUses: uses, lasts: days * 24 * 60 * 60 * 1000 });
    if (outcome(r, "invite made")) $(".invite-link").textContent = String(r.link);
  },
  "submit",
);

// --- Drawing ----------------------------------------------------------------------------------

function describe(m: Shown): string {
  switch (m.kind) {
    case "passkey":
      return m.backedUp === true ? "Passkey (synced)" : "Passkey (this device only)";
    case "device-key":
      return "Key on a device";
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

function providerLinks(into: Element, providers: { id: string; name: string }[], query: () => string | null, label: (name: string) => string, item: boolean): void {
  into.replaceChildren(
    ...providers.map((p) => {
      const a = document.createElement("a");
      a.href = `/account/oidc/start/${encodeURIComponent(p.id)}`;
      a.textContent = label(p.name);
      a.className = "provider";
      a.addEventListener("click", (e) => {
        const q = query();
        if (q === null) {
          e.preventDefault();
          return;
        }
        a.href = `/account/oidc/start/${encodeURIComponent(p.id)}${q}`;
      });
      if (!item) return a;
      const li = document.createElement("li");
      li.append(a);
      return li;
    }),
  );
}

/** Says what an invite or setup link is for on the page it opens, before it's used. */
async function describeEntry(signedIn: boolean): Promise<void> {
  if (entry === null) return;
  if ("setup" in entry) {
    $(".join-title").textContent = "Set up this node";
    $(".join-form button").textContent = "Create your account";
    return;
  }
  const about = (await api("invite/about", { token: entry.invite })) as { live?: boolean; to?: string | null };
  const title = about.live !== true ? "This invite has expired or been used up" : typeof about.to === "string" ? `You've been invited to ${about.to}` : "You've been invited";
  $(signedIn ? ".accept-title" : ".join-title").textContent = title;
  for (const b of document.querySelectorAll<HTMLButtonElement>(".join-form button, [data-do=accept]")) b.disabled = about.live !== true;
}

async function draw(): Promise<void> {
  const me = (await (await fetch("/account/api/me")).json()) as Me;
  const state = magicToken !== null ? "link" : entry !== null && !me.signedIn ? "join" : entry !== null && "invite" in entry ? "accept" : me.signedIn ? "in" : "out";
  for (const s of document.querySelectorAll<HTMLElement>("[data-when]")) s.hidden = s.dataset.when !== state && !(state === "link" && s.dataset.when === "out" && s.classList.contains("sign-up"));
  providerLinks($(".providers"), me.providers, () => "", (n) => `Sign in with ${n}`, true);
  providerLinks(
    $(".signup-providers"),
    me.providers,
    () => {
      const s = signupFields();
      return s ? `?name=${encodeURIComponent(s.name)}${s.invite === null ? "" : `&invite=${encodeURIComponent(s.invite)}`}` : null;
    },
    (n) => `Create with ${n}`,
    false,
  );
  await describeEntry(me.signedIn);
  $(".invite-only").hidden = me.signups !== "invite";
  $(".sign-up-form").hidden = me.signups === "invite";
  if (!me.signedIn) return;
  $(".invite-block").hidden = !me.mayInvite;
  providerLinks($(".link-providers"), me.providers, () => "?link=1", (n) => `Add ${n}`, false);
  $(".beings").textContent = `Signed in. ${String(me.beings.length)} ${me.beings.length === 1 ? "being" : "beings"} on this node.`;
  $(".methods").replaceChildren(
    ...me.methods.map((m) => {
      const li = document.createElement("li");
      li.dataset.kind = m.kind;
      li.append(describe(m), " ");
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Remove";
      b.disabled = me.methods.length === 1;
      b.addEventListener("click", () => {
        void api("unlink", { method: m.id }).then(async (r) => {
          if (outcome(r, "removed")) await draw();
        });
      });
      li.append(b);
      return li;
    }),
  );
}

on(
  "form.join-form",
  async (el) => {
    if (entry === null) return;
    const name = ((el as HTMLFormElement).elements.namedItem("name") as HTMLInputElement).value.trim();
    if (name === "") return;
    const used = entry;
    const r = await withDeviceKey(true, { signup: { name, ...used } });
    if (r === null) return;
    if (r.ok === true) entered();
    // This browser's key already had an account here: the invite is accepted by that account.
    if (r.ok === true && r.existing === true && "invite" in used) {
      if (outcome(await api("invite/accept", { token: used.invite }), "you were already signed up here, so the invite went to that account")) await draw();
      return;
    }
    if (outcome(r, r.owner === true ? "this node is yours. Add a passkey or an email so you can sign in from other devices too." : "welcome. Add a passkey or an email so you can sign in from other devices too.")) await draw();
  },
  "submit",
);

const invite = fragment.get("invite");
if (invite !== null) (($(".sign-up-form") as HTMLFormElement).elements.namedItem("invite") as HTMLInputElement).value = invite;
const error = fragment.get("error");
if (error !== null) say(error, true);
void draw();
