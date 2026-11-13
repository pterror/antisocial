/**
 * What's on screen is one device's browser. Switching device switches to that device's browser,
 * with its own tabs and history; switching persona is the browser's profile switcher.
 */
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { announce, onNotice, useLoad, useThing, watch, type Devices, type Session } from "./api.ts";
import { APP_COMMANDS } from "./app-commands.ts";
import { commandSet } from "./commands.ts";
import { Browser, newBrowser, type BrowserState } from "./browser.tsx";
import { Show } from "./common.tsx";
import { KeyOverlays } from "./keyui.tsx";
import { usePrefs } from "./sites.tsx";
import { loadSpaceSheet, setTheme } from "./space/frame.tsx";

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

/** Installs the UI as an app and keeps it offline-capable; a new build waits until the app is next opened. */
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").then(
    (reg) => {
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        next?.addEventListener("statechange", () => {
          if (next.state === "installed" && navigator.serviceWorker.controller !== null) announce("An update is ready. It applies the next time you open the app.");
        });
      });
    },
    (e: unknown) => {
      console.warn("no offline support:", e instanceof Error ? e.message : e);
    },
  );
}
