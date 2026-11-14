/**
 * What's on screen is one device's browser. Switching device switches to that device's browser,
 * with its own tabs and history; switching persona is the browser's profile switcher.
 */
import { batch, createEffect, createMemo, createSignal, Show } from "solid-js";
import { render } from "solid-js/web";
import { speak } from "./live.ts";
import { announce, createLoad, createThing, onNotice, onUpdateRequired, watch, type Devices, type Session } from "./api.ts";
import { APP_COMMANDS } from "./app-commands.ts";
import { commandSet } from "./commands.ts";
import { Browser, browserAt, keptBrowser, newBrowser, type BrowserState } from "./browser.tsx";
import { arrive, realHistory } from "./real-history.ts";
import { addressOf } from "./urls.ts";
import { Ready, Skeleton } from "./common.tsx";
import { KeyOverlays } from "./keyui.tsx";
import { createPrefs } from "./sites.tsx";
import { loadSpaceSheet, setTheme } from "./space/frame.tsx";
import { applyMotion } from "./motion/motion.ts";
import { watchPresses } from "./motion/navigate.ts";

const commands = commandSet(APP_COMMANDS);

function Inspector(props: { s: Session; scope: string }) {
  const t = createThing(() => props.s, () => props.scope, 2);
  return (
    <aside class="inspector">
      <Ready load={t()}>{(v) => <pre>{JSON.stringify({ ...v, contains: (v.contains ?? []).map((c) => c.id) }, null, 1)}</pre>}</Ready>
    </aside>
  );
}

function App() {
  const devices = createLoad<Devices>(() => "/api/devices");
  const [device, setDevice] = createSignal("");
  const [as, setAs] = createSignal("");
  const [browsers, setBrowsers] = createSignal(new Map<string, BrowserState>());
  const [notice, setNotice] = createSignal<string | null>(null);
  onNotice((m) => {
    setNotice(m);
    speak(m);
    setTimeout(() => {
      setNotice(null);
    }, 4000);
  });
  createEffect(() => {
    const d = devices();
    if (d.state !== "ready" || device() !== "") return;
    const saved = kept();
    const chosen = d.value.devices.find((x) => x.device === saved?.device) ?? d.value.devices[0];
    if (!chosen) return;
    const persona = chosen.beings.find((b) => b.id === saved?.as) ?? chosen.beings[0];
    const map = new Map<string, BrowserState>(Object.entries(saved?.browsers ?? {}).map(([k, v]) => [k, keptBrowser(v)]));
    const real = realHistory(window);
    map.set(chosen.device, arrive(map.get(chosen.device) ?? null, real.current(), addressOf(new URL(location.href)), browserAt, (b, a) => browserWith(b, a)));
    batch(() => {
      setBrowsers(map);
      setDevice(chosen.device);
      setAs(persona?.id ?? "");
    });
    watch(chosen.device);
  });
  createEffect(() => {
    if (device() === "") return;
    keep({ device: device(), as: as(), browsers: Object.fromEntries(browsers()) });
  });
  const ready = () => {
    const d = devices();
    return d.state === "ready" && device() !== "" && as() !== "" ? d.value : null;
  };
  const switchDevice = (name: string) => {
    // The persona changes with the device in one step: no request goes out as someone the new device holds no key for.
    const d = devices();
    batch(() => {
      setAs(d.state === "ready" ? (d.value.devices.find((x) => x.device === name)?.beings[0]?.id ?? "") : "");
      setDevice(name);
    });
    watch(name);
  };
  const session = createMemo((): Session => ({ device: device(), as: as() }));
  return (
    <Show when={ready()} fallback={<Skeleton />}>
      {(d) => (
        <>
          <Browser
            devices={d()}
            session={session()}
            commands={commands}
            state={browsers().get(device()) ?? emptyFor(device())}
            setState={(next) => {
              const at = device();
              setBrowsers((m) => new Map(m).set(at, next));
            }}
            onPersona={setAs}
            onDevice={switchDevice}
            inspector={(scope) => <Inspector s={session()} scope={scope} />}
          />
          <ThemeOf s={session()} />
          <KeyOverlays commands={commands} />
          <Show when={notice()}>
            {(n) => (
              <div class="toast">
                {n()}
              </div>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}

/** Applies the viewer's client theme and motion setting, kept in their prefs, to the page and every space. */
function ThemeOf(props: { s: Session }) {
  const prefs = createPrefs(() => props.s);
  createEffect(() => {
    const p = prefs();
    if (p.ready) setTheme(p.theme);
  });
  createEffect(() => {
    const p = prefs();
    if (p.ready) applyMotion(p.motion);
  });
  return null;
}

watchPresses();
await loadSpaceSheet();
const root = document.getElementById("app");
if (root) render(() => <App />, root);

/**
 * Installs the UI as an app and keeps it offline-capable. A new build is looked for when the app
 * comes back into view and every hour (browsers otherwise look only on navigation, which this app
 * doesn't do), and waits until the app is next opened, unless the server says this build's API is
 * too old: then the new build takes over at once and the page reloads into it.
 */
const UPDATE_EVERY_MS = 60 * 60 * 1000;
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").then(
    (reg) => {
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        next?.addEventListener("statechange", () => {
          if (next.state === "installed" && navigator.serviceWorker.controller !== null) announce("An update is ready. It applies the next time you open the app.");
        });
      });
      const look = () => {
        reg.update().catch(() => undefined);
      };
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") look();
      });
      window.addEventListener("focus", look);
      setInterval(look, UPDATE_EVERY_MS);
      onUpdateRequired(() => void takeNewBuild(reg));
    },
    (e: unknown) => {
      console.warn("no offline support:", e instanceof Error ? e.message : e);
      onUpdateRequired(() => {
        location.reload();
      });
    },
  );
} else {
  onUpdateRequired(() => {
    location.reload();
  });
}

let taking = false;
async function takeNewBuild(reg: ServiceWorkerRegistration): Promise<void> {
  if (taking) return;
  taking = true;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    location.reload();
  });
  await reg.update().catch(() => undefined);
  const next = reg.waiting ?? (await installed(reg.installing));
  // No newer build than this one: the server's answer is about this page's state, so load it afresh.
  if (next === null) location.reload();
  else next.postMessage("activate");
}

function installed(worker: ServiceWorker | null): Promise<ServiceWorker | null> {
  if (worker === null) return Promise.resolve(null);
  return new Promise((resolve) => {
    const settle = () => {
      if (worker.state === "installed") resolve(worker);
      else if (worker.state === "redundant") resolve(null);
    };
    worker.addEventListener("statechange", settle);
    settle();
  });
}

/** What the shell keeps for this real tab's session, so a reload comes back where it was. */
interface Kept {
  device: string;
  as: string;
  browsers: Record<string, BrowserState>;
}

const KEPT = "antisocial:shell";

function kept(): Kept | null {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(KEPT) ?? "null");
    return typeof v === "object" && v !== null && "browsers" in v ? (v as Kept) : null;
  } catch {
    return null;
  }
}

function keep(k: Kept): void {
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(k));
  } catch {
    // Without storage a reload starts from the address alone.
  }
}

/** The browser a device switched to for the first time opens with. */
const fresh = new Map<string, BrowserState>();
function emptyFor(device: string): BrowserState {
  let b = fresh.get(device);
  if (!b) {
    b = newBrowser();
    fresh.set(device, b);
  }
  return b;
}

/** A browser with `address` opened in a new tab after the active one, and that tab active. */
function browserWith(b: BrowserState, address: string): BrowserState {
  const next = browserAt(address);
  const i = b.tabs.findIndex((t) => t.id === b.active);
  return { ...b, tabs: [...b.tabs.slice(0, i + 1), ...next.tabs, ...b.tabs.slice(i + 1)], active: next.active };
}
