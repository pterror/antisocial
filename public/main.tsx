/**
 * The shell: which device you're looking through, who you are on it, and which app. Apps are
 * different ways of looking at the same world; none owns anything.
 */
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { onNotice, useLoad, useThing, watch, type Devices, type Session } from "./api.ts";
import { Chat } from "./apps/chat.tsx";
import { Forum } from "./apps/forum.tsx";
import { Notes } from "./apps/notes.tsx";
import { Photos } from "./apps/photos.tsx";
import { Profile, Thread, Timeline } from "./apps/timeline.tsx";
import { Avatar, href, Show } from "./common.tsx";

type Route =
  | { app: "home" }
  | { app: "post"; id: string }
  | { app: "profile"; id: string }
  | { app: "chat"; server: string | null; channel: string | null }
  | { app: "forum"; forum: string | null; post: string | null }
  | { app: "photos" }
  | { app: "notes"; page: string | null };

function parse(hash: string): Route {
  const [app, a, b] = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  switch (app) {
    case "post":
      return a === undefined ? { app: "home" } : { app: "post", id: a };
    case "profile":
      return a === undefined ? { app: "home" } : { app: "profile", id: a };
    case "chat":
      return a === "dm" || a === undefined ? { app: "chat", server: null, channel: b ?? null } : { app: "chat", server: a, channel: b ?? null };
    case "forum":
      return { app: "forum", forum: a ?? null, post: b ?? null };
    case "photos":
      return { app: "photos" };
    case "notes":
      return { app: "notes", page: a ?? null };
    default:
      return { app: "home" };
  }
}

function useRoute(): Route {
  const [r, setR] = useState(parse(location.hash));
  useEffect(() => {
    const on = () => {
      setR(parse(location.hash));
    };
    addEventListener("hashchange", on);
    return () => {
      removeEventListener("hashchange", on);
    };
  }, []);
  return r;
}

const APPS: { app: Route["app"]; label: string; icon: string; path: string; key: string }[] = [
  { app: "home", label: "Timeline", icon: "⌂", path: "#/home", key: "1" },
  { app: "chat", label: "Chat", icon: "☷", path: "#/chat", key: "2" },
  { app: "forum", label: "Forum", icon: "▲", path: "#/forum", key: "3" },
  { app: "photos", label: "Photos", icon: "◫", path: "#/photos", key: "4" },
  { app: "notes", label: "Notes", icon: "✎", path: "#/notes", key: "5" },
];

function Inspector(props: { s: Session; scope: string }) {
  const t = useThing(props.s, props.scope, 2);
  return (
    <aside class="inspector">
      <Show load={t}>{(v) => <pre>{JSON.stringify({ ...v, contains: (v.contains ?? []).map((c) => c.id) }, null, 1)}</pre>}</Show>
    </aside>
  );
}

function routeScope(r: Route, s: Session): string {
  switch (r.app) {
    case "post":
    case "profile":
      return r.id;
    case "chat":
      return r.channel ?? r.server ?? s.as;
    case "forum":
      return r.post ?? r.forum ?? s.as;
    case "notes":
      return r.page !== null && r.page !== "graph" ? r.page : s.as;
    default:
      return s.as;
  }
}

function App() {
  const devices = useLoad<Devices>("/api/devices");
  const route = useRoute();
  const [device, setDevice] = useState<string>("");
  const [as, setAs] = useState<string>("");
  const [inspect, setInspect] = useState(false);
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
    if (devices.state !== "ready") return;
    const d = devices.value.devices.find((x) => x.device === device) ?? devices.value.devices[0];
    if (!d) return;
    if (d.device !== device) {
      setDevice(d.device);
      watch(d.device);
    }
    if (!d.beings.some((b) => b.id === as)) setAs(d.beings[0]?.id ?? "");
  }, [devices, device, as]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const a = APPS.find((x) => x.key === e.key);
      if (a) location.hash = a.path;
    };
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
    };
  }, []);
  if (devices.state !== "ready" || device === "" || as === "") return <div class="muted pad">Loading…</div>;
  const s: Session = { device, as };
  const here = devices.value.devices.find((d) => d.device === device);
  const me = here?.beings.find((b) => b.id === as);
  return (
    <div class="shell">
      <nav class="apps">
        {APPS.map((a) => (
          <a key={a.app} class={route.app === a.app || (a.app === "home" && (route.app === "post" || route.app === "profile")) ? "app on" : "app"} href={a.path} title={`${a.label} (${a.key})`} data-app={a.app}>
            <span class="app-icon">{a.icon}</span>
            <span class="app-label">{a.label}</span>
          </a>
        ))}
        <div class="apps-bottom">
          <a href={href("profile", as)} title="Your profile" class="app">
            <Avatar id={as} name={me?.name ?? ""} size={34} />
          </a>
        </div>
      </nav>
      <div class="body">
        <header class="top">
          <label class="who">
            <span class="muted small">Device</span>
            <select
              value={device}
              onChange={(e) => {
                const next = e.currentTarget.value;
                // The persona changes with the device in one step: no request goes out as someone the new device holds no key for.
                setAs(devices.value.devices.find((x) => x.device === next)?.beings[0]?.id ?? "");
                setDevice(next);
                watch(next);
              }}
            >
              {devices.value.devices.map((d) => (
                <option key={d.device} value={d.device}>
                  {d.device}
                </option>
              ))}
            </select>
          </label>
          <label class="who">
            <span class="muted small">Signed in as</span>
            <select
              value={as}
              data-persona=""
              onChange={(e) => {
                setAs(e.currentTarget.value);
              }}
            >
              {(here?.beings ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label class="who dev">
            <input type="checkbox" checked={inspect} onChange={(e) => { setInspect(e.currentTarget.checked); }} /> <span class="small">inspect</span>
          </label>
        </header>
        <div class="content">
          <div class="app-view" key={`${device}:${as}`}>
            {route.app === "home" && <Timeline s={s} />}
            {route.app === "post" && <Thread s={s} id={route.id} />}
            {route.app === "profile" && <Profile s={s} id={route.id} />}
            {route.app === "chat" && <Chat s={s} server={route.server} channel={route.channel} />}
            {route.app === "forum" && <Forum s={s} forum={route.forum} post={route.post} />}
            {route.app === "photos" && <Photos s={s} />}
            {route.app === "notes" && <Notes s={s} page={route.page} />}
          </div>
          {inspect && <Inspector s={s} scope={routeScope(route, s)} />}
        </div>
      </div>
      {notice !== null && (
        <div class="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}

const root = document.getElementById("app");
if (root) render(<App />, root);
