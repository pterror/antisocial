/** The page: who is signed in, as whom, and the browser they have. */
import { batch, createEffect, createMemo, createSignal, Match, onCleanup, Show, Switch } from "solid-js";
import { render } from "solid-js/web";
import modules from "ui:modules";
import { browserStore, Client, memoryStore, NOBODY, type Key, type Socket, type Status, type Store } from "../client/index.ts";
import { me, signOut, type Account, type Ask } from "../client/session.ts";
import { commandSet } from "../public/commands.ts";
import { isSaid } from "../public/failure.tsx";
import { Skeleton } from "../public/common.tsx";
import { KeyOverlays, keyCommands } from "../public/keyui.tsx";
import { speak } from "../public/live.ts";
import { applyMotion } from "../public/motion/motion.ts";
import { watchPresses } from "../public/motion/navigate.ts";
import { arrive, realHistory } from "../public/real-history.ts";
import { loadSpaceSheet, setTheme } from "../public/space/frame.tsx";
import { editorCommands } from "../public/text/editor.tsx";
import { addressOf } from "../public/urls.ts";
import { Browser, browserAt, browserCommands, browserWith, keptBrowser, type BrowserState } from "./browser.tsx";
import { createPeople } from "./people.ts";
import { createSettings } from "./settings.ts";
import { FirstPerson, SignIn } from "./sign-in.tsx";
import { siteInfoCommands } from "./site-info.tsx";

const commands = commandSet([...browserCommands, ...siteInfoCommands, ...keyCommands, ...Object.values(modules).flatMap((m) => m.commands ?? []), ...editorCommands]);
const ask: Ask = (path, init) => fetch(path, init);

/** What's kept for this real tab's session, so a reload comes back where it was; and who they last were, for the next tab. */
const KEPT = "antisocial:tab";
const LAST = "antisocial:as";
interface Kept {
  as: Key;
  browser: BrowserState;
}
/** What was kept, for whoever wrote it to say what it is. */
function read(from: Storage, key: string): unknown {
  try {
    return JSON.parse(from.getItem(key) ?? "null") as unknown;
  } catch {
    return null;
  }
}
function write(to: Storage, key: string, v: unknown): void {
  try {
    to.setItem(key, JSON.stringify(v));
  } catch {
    // Without storage a reload starts from the address alone.
  }
}

const [notice, setNotice] = createSignal<string | null>(null);
let noticed: ReturnType<typeof setTimeout> | undefined;
/** Says something over the page for a moment, about what has no place on it to say it. */
function announce(text: string): void {
  setNotice(text);
  speak(text);
  clearTimeout(noticed);
  noticed = setTimeout(() => { setNotice(null); }, 5000);
}

function App(props: { store: Store }) {
  const [account, setAccount] = createSignal<Account | null | undefined>(undefined);
  const [as, setAs] = createSignal<Key | null>((read(sessionStorage, KEPT) as Kept | null)?.as ?? (read(localStorage, LAST) as Key | null));
  const load = async () => {
    try {
      const a = await me(ask);
      write(localStorage, "antisocial:account", a);
      setAccount(a);
    } catch {
      // Without a network, whoever was signed in goes on with what's held here.
      setAccount(read(localStorage, "antisocial:account") as Account | null);
      if (!navigator.onLine) return;
      setTimeout(() => void load(), 5000);
    }
  };
  void load();
  /** Somebody who isn't signed in chose to, or came to the page for it. */
  const [signing, setSigning] = createSignal(location.pathname === "/");
  const person = createMemo(() => {
    const people = account()?.people ?? [];
    return (people.find((p) => p.person === as()) ?? people[0])?.person ?? null;
  });
  return (
    <>
      <Switch fallback={<Skeleton />}>
        <Match when={account() === null && signing()}>
          <SignIn ask={ask} signedIn={() => void load()} />
        </Match>
        <Match when={account() === null}>
          <Person person={NOBODY} account={{ account: "", people: [] }} store={memoryStore()} switchTo={setAs} over={() => { setSigning(true); }} />
        </Match>
        <Match when={account()?.people.length === 0}>
          <FirstPerson ask={ask} made={() => void load()} />
        </Match>
        <Match when={person()} keyed>
          {(p) => <Person person={p} account={account() ?? { account: "", people: [] }} store={props.store} switchTo={setAs} over={() => void load()} />}
        </Match>
      </Switch>
      <Show when={notice()}>{(n) => <div class="toast">{n()}</div>}</Show>
    </>
  );
}

function Person(props: { person: Key; account: Account; store: Store; switchTo: (id: Key) => void; over: () => void }) {
  const visiting = props.person === NOBODY;
  const client = new Client({
    ...(visiting ? {} : { person: props.person }),
    store: props.store,
    socket: () => new WebSocket(`${location.origin.replace(/^http/, "ws")}/live${visiting ? "" : `?as=${props.person}`}`) as Socket,
    signedIn: async () => {
      const a = await me(ask);
      // Asked of a visitor whose connection was refused, which a server may do to all of them.
      return visiting ? false : a?.people.some((p) => p.person === props.person) === true;
    },
  });
  client.introduce(props.account.people.map((p) => ({ person: p.person, name: p.name, picture: p.picture })));
  const people = createPeople(client);
  const settings = createSettings(client);
  const [status, setStatus] = createSignal<Status>(client.status);
  // Said only once it has lasted: a connection that's back at once was never gone, to whoever looks.
  const [away, setAway] = createSignal(false);
  createEffect(() => {
    if (status() === "live") {
      setAway(false);
      return;
    }
    const t = setTimeout(() => { setAway(true); }, 2000);
    onCleanup(() => { clearTimeout(t); });
  });
  const stops = [
    client.onStatus((s) => {
      setStatus(s);
      if (s === "ended") props.over();
    }),
    // What was done here says so where it was done, once it has heard. What was waiting from before a reload, or nothing speaks for, is said here.
    client.onRefused((r) => { setTimeout(() => { if (!isSaid(r.why)) announce(r.why); }); }),
    people.stop,
  ];
  const back = () => { client.wake(); };
  const gone = () => { client.lost(); };
  const seen = () => { if (document.visibilityState === "visible") client.wake(); };
  window.addEventListener("online", back);
  window.addEventListener("offline", gone);
  document.addEventListener("visibilitychange", seen);
  const leaving = () => void client.save();
  window.addEventListener("pagehide", leaving);
  onCleanup(() => {
    window.removeEventListener("online", back);
    window.removeEventListener("offline", gone);
    document.removeEventListener("visibilitychange", seen);
    window.removeEventListener("pagehide", leaving);
    for (const s of stops) s();
    void client.close();
  });

  const kept = read(sessionStorage, KEPT) as Kept | null;
  const [state, setState] = createSignal<BrowserState>(arrive(kept === null ? null : keptBrowser(kept.browser), realHistory(window).current(), addressOf(new URL(location.href)), browserAt, browserWith));
  createEffect(() => {
    write(sessionStorage, KEPT, { as: props.person, browser: state() } satisfies Kept);
    if (!visiting) write(localStorage, LAST, props.person);
  });
  createEffect(() => { if (settings.ready()) batch(() => { setTheme(settings.theme()); applyMotion(settings.motion()); }); });
  Object.assign(window, { world: client });
  return (
    <>
      <Browser
        client={client}
        people={people}
        settings={settings}
        commands={commands}
        state={state()}
        setState={setState}
        here={{ people: () => props.account.people.map((p) => ({ id: p.person, name: p.name, picture: p.picture })), switchTo: props.switchTo }}
        signIn={visiting ? props.over : null}
        signOut={() => void client.forget().then(() => signOut(ask)).then(props.over, () => { announce("You can't sign out without a connection."); })}
      />
      <KeyOverlays commands={commands} />
      <Show when={away()}>
        <div class="toast" data-offline role="status">You're offline. What you do is kept, and sent when you're back.</div>
      </Show>
    </>
  );
}

watchPresses();
/** A page the browser froze while it was making the store keeps every later one waiting for it, for as long as it's frozen (Chromium 157). Without a store, only what outlives the page is lost. */
const STORE_MS = 1000;
const [store] = await Promise.all([
  Promise.race([browserStore().catch(() => null), new Promise<null>((r) => { setTimeout(() => { r(null); }, STORE_MS); })]).then((s) => s ?? memoryStore()),
  loadSpaceSheet(),
]);
const root = document.getElementById("app");
if (root !== null) render(() => <App store={store} />, root);
