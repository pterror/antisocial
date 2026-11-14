/**
 * What's on screen is one device's browser. Switching device switches to that device's browser,
 * with its own tabs and history; switching persona is the browser's profile switcher.
 */
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { announce, onNotice, onUpdateRequired, useLoad, useThing, watch, type Devices, type Session } from "./api.ts";
import { APP_COMMANDS } from "./app-commands.ts";
import { commandSet } from "./commands.ts";
import { Browser, newBrowser, type BrowserState } from "./browser.tsx";
import { Show } from "./common.tsx";
import { KeyOverlays } from "./keyui.tsx";
import { usePrefs } from "./sites.tsx";
import { loadSpaceSheet, setTheme } from "./space/frame.tsx";
import type { IconFn } from "./space/compose.tsx";

const commands = commandSet(APP_COMMANDS);

/** Stands in for the icon sets until they are merged in from their branch. */
const icon: IconFn = (meaning, label) => <span class="icon" data-icon={meaning} role={label === undefined ? undefined : "img"} aria-label={label} aria-hidden={label === undefined ? "true" : undefined} />;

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
    const first = devices.value.devices[0];
    if (!first) return;
    setDevice(first.device);
    setAs(first.beings[0]?.id ?? "");
    watch(first.device);
  }, [devices, device]);
  if (devices.state !== "ready" || device === "" || as === "") return <p class="loading">Loading…</p>;
  const state = browsers.get(device) ?? newBrowser();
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
        icon={icon}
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

/** Applies the viewer's client theme, kept in their prefs, to the page and every space. */
function ThemeOf(props: { s: Session }) {
  const prefs = usePrefs(props.s);
  useEffect(() => {
    if (prefs.ready) setTheme(prefs.theme);
  }, [prefs.ready, prefs.theme]);
  return null;
}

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
