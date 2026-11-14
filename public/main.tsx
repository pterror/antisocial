/**
 * What's on screen is one device's browser. Switching device switches to that device's browser,
 * with its own tabs and history; switching persona is the browser's profile switcher.
 */
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { announce, onNotice, onUpdateRequired, useLoad, useThing, watch, type Devices, type Session } from "./api.ts";
import { APP_COMMANDS } from "./app-commands.ts";
import { commandSet } from "./commands.ts";
import { Browser, browserAt, keptBrowser, newBrowser, type BrowserState } from "./browser.tsx";
import { arrive, realHistory } from "./real-history.ts";
import { addressOf } from "./urls.ts";
import { Show, Skeleton } from "./common.tsx";
import { KeyOverlays } from "./keyui.tsx";
import { usePrefs } from "./sites.tsx";
import { loadSpaceSheet, setTheme } from "./space/frame.tsx";
import { applyMotion } from "./motion/motion.ts";
import { watchPresses } from "./motion/navigate.ts";

const commands = commandSet(APP_COMMANDS);

function Inspector(props: { s: Session; scope: string }) {
  const t = useThing(props.s, props.scope, 2);
  return (
    <aside class="inspector">
      <Show load={t}>{(v) => <pre>{JSON.stringify({ ...v, contains: (v.contains ?? []).map((c) => c.id) }, null, 1)}</pre>}</Show>
    </aside>
  );
}

function App() {
  const devices = useLoad<Devices>("/api/devices");
  const [device, setDevice] = useState("");
  const [as, setAs] = useState("");
  const [browsers, setBrowsers] = useState(new Map<string, BrowserState>());
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    onNotice((m) => {
      setNotice(m);
      setTimeout(() => {
        setNotice(null);
      }, 4000);
    });
  }, []);
  useEffect(() => {
    if (devices.state !== "ready" || device !== "") return;
    const saved = kept();
    const chosen = devices.value.devices.find((d) => d.device === saved?.device) ?? devices.value.devices[0];
    if (!chosen) return;
    const persona = chosen.beings.find((b) => b.id === saved?.as) ?? chosen.beings[0];
    const map = new Map<string, BrowserState>(Object.entries(saved?.browsers ?? {}).map(([k, v]) => [k, keptBrowser(v)]));
    const real = realHistory(window);
    map.set(chosen.device, arrive(map.get(chosen.device) ?? null, real.current(), addressOf(new URL(location.href)), browserAt, (b, a) => browserWith(b, a)));
    setBrowsers(map);
    setDevice(chosen.device);
    setAs(persona?.id ?? "");
    watch(chosen.device);
  }, [devices, device]);
  useEffect(() => {
    if (device === "") return;
    keep({ device, as, browsers: Object.fromEntries(browsers) });
  }, [device, as, browsers]);
  if (devices.state !== "ready" || device === "" || as === "") return <Skeleton />;
  const state = browsers.get(device) ?? emptyFor(device);
  const switchDevice = (name: string) => {
    // The persona changes with the device in one step: no request goes out as someone the new device holds no key for.
    setAs(devices.value.devices.find((d) => d.device === name)?.beings[0]?.id ?? "");
    setDevice(name);
    watch(name);
  };
  const s: Session = { device, as };
  return (
    <>
      <Browser
        devices={devices.value}
        session={s}
        commands={commands}
        state={state}
        setState={(next) => {
          setBrowsers((m) => new Map(m).set(device, next));
        }}
        onPersona={setAs}
        onDevice={switchDevice}
        inspector={(scope) => <Inspector s={s} scope={scope} />}
      />
      <ThemeOf s={s} />
      <KeyOverlays commands={commands} />
      {notice !== null && (
        <div class="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}

/** Applies the viewer's client theme and motion setting, kept in their prefs, to the page and every space. */
function ThemeOf(props: { s: Session }) {
  const prefs = usePrefs(props.s);
  useEffect(() => {
    if (prefs.ready) setTheme(prefs.theme);
  }, [prefs.ready, prefs.theme]);
  useEffect(() => {
    if (prefs.ready) applyMotion(prefs.motion);
  }, [prefs.ready, prefs.motion]);
  return null;
}

watchPresses();
await loadSpaceSheet();
const root = document.getElementById("app");
if (root) render(<App />, root);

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
