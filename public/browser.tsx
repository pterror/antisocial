/**
 * The browser on a device: its tabs, history and profiles are that device's. Each tab shows one
 * site, chosen by its URL; the sites are the apps, and none of them knows about tabs.
 */
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { reload, type Devices, type Session } from "./api.ts";
import { SitePage, setPref, usePrefs, type SitePageProps } from "./sites.tsx";
import { THEMES } from "./themes.ts";
import { Avatar } from "./common.tsx";
import { Logo } from "./logos.tsx";
import { TitleContext } from "./title.ts";
import { KEYS_PAGE, NEW_TAB, parseUrl, redirected, resolveTyped, setNavigator, siteOf, SITES, type Route } from "./urls.ts";
import type { Commands } from "./commands.ts";
import { useCommand, useCommands } from "./use-command.ts";
import { KeySettings } from "./keyui.tsx";
import { decodeOrder, makeIcon, makeIconElement, SETS, type IconFn, type SetName } from "./icons/icons.tsx";
import { Rummage } from "./rummage.tsx";
import { transition, type Navigation } from "./motion/navigate.ts";
import { MOTION_SETTINGS, type MotionSetting } from "./motion/motion.ts";

/**
 * Ctrl+T, Ctrl+W, Ctrl+N and Ctrl+Shift+P are reserved by Firefox (`reserved="true"` in
 * browser/base/content/browser-sets.inc); Chromium's list wasn't read, and Ctrl+Tab is believed
 * reserved in both. Each command on one of those also has a default a page can receive.
 */
export const browserCommands = [
  { id: "tab.new", label: "New tab", category: "Browser", keys: ["$mod+t", "alt+n"], typing: true },
  { id: "tab.close", label: "Close tab", category: "Browser", keys: ["$mod+w", "alt+w"], typing: true },
  { id: "tab.next", label: "Next tab", category: "Browser", keys: ["ctrl+Tab", "alt+PageDown"], typing: true },
  { id: "tab.previous", label: "Previous tab", category: "Browser", keys: ["ctrl+shift+Tab", "alt+PageUp"], typing: true },
  { id: "tab.moveLeft", label: "Move tab left", category: "Browser", keys: ["$mod+shift+PageUp"], typing: true },
  { id: "tab.moveRight", label: "Move tab right", category: "Browser", keys: ["$mod+shift+PageDown"], typing: true },
  { id: "address.focus", label: "Go to address", category: "Browser", keys: ["$mod+l"], typing: true },
  { id: "history.back", label: "Back", category: "Browser", keys: ["alt+ArrowLeft"] },
  { id: "history.forward", label: "Forward", category: "Browser", keys: ["alt+ArrowRight"] },
  { id: "settings.keys", label: "Keyboard settings", category: "General", keys: [] },
  { id: "app.timeline", label: "Open Quipline", category: "Go to", keys: [] },
  { id: "app.chat", label: "Open Roomful", category: "Go to", keys: [] },
  { id: "app.forum", label: "Open Threadhouse", category: "Go to", keys: [] },
  { id: "app.photos", label: "Open Photoloop", category: "Go to", keys: [] },
  { id: "app.notes", label: "Open Jotter", category: "Go to", keys: [] },
] as const;

const APP_SITES: readonly (readonly [string, string])[] = [
  ["app.timeline", "https://quipline.social/"],
  ["app.chat", "https://roomful.chat/"],
  ["app.forum", "https://threadhouse.forum/"],
  ["app.photos", "https://photoloop.pics/"],
  ["app.notes", "https://jotter.notes/"],
];

interface Tab {
  id: number;
  history: string[];
  index: number;
  title: string;
}

interface Visit {
  url: string;
  title: string;
  at: number;
}

export interface BrowserState {
  tabs: Tab[];
  active: number;
  visits: Visit[];
}

let nextTab = 1;

export function newBrowser(): BrowserState {
  const tabs = [SITES[0]?.home ?? NEW_TAB, SITES[1]?.home ?? NEW_TAB].map((url) => ({ id: nextTab++, history: [url], index: 0, title: "" }));
  return { tabs, active: tabs[0]?.id ?? 0, visits: [] };
}

const urlOf = (t: Tab): string => t.history[t.index] ?? NEW_TAB;

function Favicon(props: { url: string; icon?: IconFn }) {
  const site = siteOf(parseUrl(props.url));
  if (!site) return <span class="favicon blank">{props.icon?.("globe")}</span>;
  return <span class="favicon"><Logo mark={site.mark} size={16} /></span>;
}

function defaultTitle(url: string): string {
  if (url === NEW_TAB) return "New Tab";
  if (url === KEYS_PAGE) return "Keyboard shortcuts";
  return siteOf(parseUrl(url))?.name ?? url;
}

/** What a page gets from the browser around it, beyond its route. */
type PageShell = Omit<SitePageProps, "s" | "commands" | "route">;

function Page(props: { s: Session; commands: Commands; route: Route; open: (url: string) => void; shell: PageShell }) {
  const r = props.route;
  switch (r.app) {
    case "home":
    case "post":
    case "profile":
    case "chat":
    case "forum":
    case "photos":
    case "notes":
      return <SitePage s={props.s} commands={props.commands} route={r} {...props.shell} />;
    case "search":
      return <Rummage s={props.s} q={r.q} tab={r.tab} />;
    case "newtab":
      return <NewTab open={props.open} />;
    case "keys":
      return <KeySettings commands={props.commands} />;
    case "unknown":
      return (
        <div class="unreachable">
          <div class="unreachable-icon">{props.shell.icon("cloud-off")}</div>
          <h2>This site can't be reached</h2>
          <p class="unreachable-detail">{r.url} doesn't exist in this world.</p>
        </div>
      );
  }
}

function NewTab(props: { open: (url: string) => void }) {
  return (
    <div class="newtab">
      <div class="dial">
        {SITES.map((s) => (
          <a key={s.host} class="dial-item" href={s.home}>
            <span class="dial-icon">
              <Logo mark={s.mark} size={48} />
            </span>
            <span class="dial-name">{s.name}</span>
          </a>
        ))}
      </div>
      <button type="button" class="newtab-start" onClick={() => { props.open(SITES[0]?.home ?? NEW_TAB); }}>
        Start somewhere
      </button>
    </div>
  );
}

interface Suggestion {
  url: string;
  title: string;
  kind: "tab" | "history" | "site" | "go" | "search";
  tab?: number;
}

function suggest(typed: string, state: BrowserState): Suggestion[] {
  const q = typed.trim().toLowerCase();
  if (q === "") return [];
  const match = (url: string, title: string) => url.toLowerCase().includes(q) || title.toLowerCase().includes(q);
  const to = resolveTyped(typed);
  const out: Suggestion[] = [{ url: to, title: typed.trim(), kind: parseUrl(to).app === "search" ? "search" : "go" }];
  const seen = new Set<string>([out[0]?.url ?? ""]);
  const add = (s: Suggestion) => {
    if (seen.has(s.url) && s.kind !== "tab") return;
    seen.add(s.url);
    out.push(s);
  };
  for (const t of state.tabs) if (t.id !== state.active && match(urlOf(t), t.title)) add({ url: urlOf(t), title: t.title || defaultTitle(urlOf(t)), kind: "tab", tab: t.id });
  for (const v of [...state.visits].reverse()) if (match(v.url, v.title)) add({ url: v.url, title: v.title, kind: "history" });
  for (const s of SITES) if (match(s.home, s.name)) add({ url: s.home, title: s.name, kind: "site" });
  return out.slice(0, 8);
}

function AddressBar(props: { url: string; icon: IconFn; state: BrowserState; go: (url: string) => void; switchTo: (id: number) => void; focusKey: number; styledBy: string | null; plain: boolean; onPlain: (v: boolean) => void; onArrange: () => void }) {
  const [info, setInfo] = useState(false);
  const shown = props.url === NEW_TAB ? "" : props.url;
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (props.focusKey === 0) return;
    input.current?.focus();
    input.current?.select();
    // Focusing an input that already has focus fires no focus event, so editing starts here too.
    setEditing(true);
    setSel(0);
  }, [props.focusKey]);
  const list = editing ? suggest(text, props.state) : [];
  const choose = (s: Suggestion | undefined) => {
    setEditing(false);
    input.current?.blur();
    if (s?.kind === "tab" && s.tab !== undefined) props.switchTo(s.tab);
    else props.go(s?.url ?? resolveTyped(text));
  };
  return (
    <div class="omnibox">
      <button type="button" class="omni-lock" data-styled={props.styledBy === null ? undefined : ""} aria-label="Site information" aria-expanded={info} disabled={props.url === NEW_TAB} onClick={() => { setInfo(!info); }}>
        {props.url === NEW_TAB ? props.icon("search") : props.icon("lock")}
      </button>
      {info && (
        <div class="site-info" role="dialog" aria-label="Site information" onMouseLeave={() => { setInfo(false); }}>
          <p class="site-info-row">Connection is secure</p>
          {props.styledBy === null ? (
            <p class="site-info-row">This page uses the site's own look.</p>
          ) : (
            <label class="site-info-row" data-info="style">
              <span>
                Styled by <b>{props.styledBy}</b>
              </span>
              <span>
                <input type="checkbox" checked={!props.plain} onChange={(e) => { props.onPlain(!e.currentTarget.checked); }} /> Show their style
              </span>
            </label>
          )}
          {siteOf(parseUrl(props.url)) !== null && (
            <button type="button" class="site-info-row site-info-action" data-info="arrange" onClick={() => { setInfo(false); props.onArrange(); }}>
              Arrange this page for yourself…
            </button>
          )}
        </div>
      )}
      <input
        ref={input}
        class="omni-input"
        value={editing ? text : shown}
        placeholder="Search or type a URL"
        spellcheck={false}
        onFocus={(e) => {
          setText(shown);
          setEditing(true);
          setSel(0);
          e.currentTarget.select();
        }}
        onBlur={() => {
          // Later, so a press on a suggestion lands first; and only if focus didn't come straight back.
          setTimeout(() => {
            if (document.activeElement !== input.current) setEditing(false);
          }, 150);
        }}
        onInput={(e) => {
          setText(e.currentTarget.value);
          setSel(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSel((i) => Math.min(list.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSel((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(list[sel]);
          } else if (e.key === "Escape") {
            setText(shown);
            setEditing(false);
            input.current?.blur();
          }
        }}
      />
      {list.length > 0 && (
        <div class="omni-list" role="listbox">
          {list.map((s, i) => (
            <div
              key={`${s.kind}:${s.url}`}
              role="option"
              aria-selected={i === sel}
              class={i === sel ? "omni-item on" : "omni-item"}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
            >
              <Favicon url={s.url} icon={props.icon} />
              <span class="omni-title">{s.kind === "go" ? s.url : s.title}</span>
              <span class="omni-url">{s.kind === "tab" ? "Switch to this tab" : s.kind === "search" ? "Search with Rummage" : s.kind === "go" ? "" : s.url}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileButton(props: { devices: Devices; session: Session; icon: IconFn; openKeys: () => void; editTheme: () => void; onPersona: (id: string) => void; onDevice: (name: string) => void; inspect: boolean; onInspect: (v: boolean) => void; vertical: boolean; onVertical: (v: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const here = props.devices.devices.find((d) => d.device === props.session.device);
  const me = here?.beings.find((b) => b.id === props.session.as);
  return (
    <div class="menu-anchor">
      <button class="profile-btn" title={`${me?.name ?? ""} · profile`} data-profile-button onClick={() => { setOpen(!open); }}>
        <Avatar id={props.session.as} name={me?.name ?? "?"} size={26} />
      </button>
      {open && (
        <div class="browser-menu" onMouseLeave={() => { setOpen(false); }}>
          <div class="menu-label">Profiles on {props.session.device}</div>
          {(here?.beings ?? []).map((b) => (
            <button key={b.id} class="menu-row" data-persona={b.name} onClick={() => { props.onPersona(b.id); setOpen(false); }}>
              <Avatar id={b.id} name={b.name} size={22} /> {b.name} {b.id === props.session.as && props.icon("check", "current")}
            </button>
          ))}
          <div class="menu-label">Your other devices</div>
          {props.devices.devices
            .filter((d) => d.device !== props.session.device)
            .map((d) => (
              <button key={d.device} class="menu-row" data-device={d.device} onClick={() => { props.onDevice(d.device); setOpen(false); }}>
                {props.icon("device")} {d.device}
              </button>
            ))}
          <div class="menu-label">Settings</div>
          <label class="menu-row">
            <input type="checkbox" checked={props.vertical} onChange={(e) => { props.onVertical(e.currentTarget.checked); }} /> Vertical tabs
          </label>
          <label class="menu-row">
            <input type="checkbox" checked={props.inspect} onChange={(e) => { props.onInspect(e.currentTarget.checked); }} /> Developer: inspect
          </label>
          <ThemeChoice s={props.session} />
          <button class="menu-row" data-menu="theme" onClick={() => { setOpen(false); props.editTheme(); }}>
            Edit your theme on this page…
          </button>
          <IconChoice s={props.session} icon={props.icon} />
          <MotionChoice s={props.session} />
          <button class="menu-row" data-menu="keys" onClick={() => { setOpen(false); props.openKeys(); }}>
            {props.icon("keyboard")} Keyboard shortcuts
          </button>
        </div>
      )}
    </div>
  );
}

const reducedMotion = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long a tab takes to grow in or shrink out, in ms; matches `--tab-anim` in the stylesheet. */
const TAB_ANIM_MS = 160;

interface Drag {
  id: number;
  from: number;
  /** Where the pointer went down, along the strip's axis, in px. */
  start: number;
  /** How far the pointer has moved along the axis since, in px. */
  offset: number;
  /** Each tab's start along the axis and its size, measured when the drag began. */
  slots: { start: number; size: number }[];
  moved: boolean;
}

/** The index a dragged tab would land at: the slot whose middle its own middle has passed. */
function landing(d: Drag): number {
  const own = d.slots[d.from];
  if (!own) return d.from;
  const mid = own.start + own.size / 2 + d.offset;
  let at = 0;
  for (let i = 0; i < d.slots.length; i++) {
    const s = d.slots[i];
    if (s && mid > s.start + s.size / 2) at = i;
  }
  return mid < (d.slots[0]?.start ?? 0) ? 0 : at;
}

function Tabs(props: { state: BrowserState; vertical: boolean; select: (id: number) => void; close: (id: number) => void; add: () => void; move: (from: number, to: number) => void }) {
  const { vertical } = props;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [closing, setClosing] = useState<Set<number>>(new Set());
  const strip = useRef<HTMLDivElement>(null);
  const settle = useRef<{ id: number; by: number } | null>(null);
  const axis = (r: DOMRect) => (vertical ? { start: r.top, size: r.height } : { start: r.left, size: r.width });
  const tabs = props.state.tabs;

  // After a drop, the tab is drawn where the pointer left it and then eased into its new slot (FLIP).
  useLayoutEffect(() => {
    const s = settle.current;
    settle.current = null;
    if (!s || reducedMotion()) return;
    const el = strip.current?.querySelector<HTMLElement>(`[data-tab="${String(s.id)}"]`);
    if (!el) return;
    el.style.transition = "none";
    el.style.transform = vertical ? `translateY(${String(s.by)}px)` : `translateX(${String(s.by)}px)`;
    // Reading layout here makes the browser apply the start transform before the transition comes back.
    el.getBoundingClientRect();
    el.style.transition = "";
    el.style.transform = "";
  });

  const close = (id: number) => {
    if (reducedMotion()) {
      props.close(id);
      return;
    }
    setClosing((c) => new Set(c).add(id));
    setTimeout(() => {
      setClosing((c) => {
        const n = new Set(c);
        n.delete(id);
        return n;
      });
      props.close(id);
    }, TAB_ANIM_MS);
  };

  const to = drag === null ? -1 : landing(drag);
  const shiftFor = (i: number): number => {
    if (drag === null || !drag.moved || i === drag.from) return 0;
    const size = drag.slots[drag.from]?.size ?? 0;
    if (drag.from < to && i > drag.from && i <= to) return -size;
    if (drag.from > to && i < drag.from && i >= to) return size;
    return 0;
  };

  return (
    <div ref={strip} class={`${vertical ? "tabs-v" : "tabs-h"}${drag?.moved === true ? " dragging-strip" : ""}`} role="tablist" aria-orientation={vertical ? "vertical" : "horizontal"}>
      {tabs.map((t, i) => {
        const dragged = drag !== null && drag.id === t.id && drag.moved;
        const shift = drag !== null && dragged ? drag.offset : shiftFor(i);
        return (
          <div
            key={t.id}
            role="tab"
            aria-selected={t.id === props.state.active}
            tabIndex={t.id === props.state.active ? 0 : -1}
            class={`btab${t.id === props.state.active ? " on" : ""}${dragged ? " dragging" : ""}${closing.has(t.id) ? " closing" : ""}`}
            data-tab={t.id}
            title={t.title || defaultTitle(urlOf(t))}
            style={shift === 0 ? undefined : { transform: vertical ? `translateY(${String(shift)}px)` : `translateX(${String(shift)}px)` }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              props.select(t.id);
              const slots = [...(strip.current?.querySelectorAll<HTMLElement>("[data-tab]") ?? [])].map((el) => axis(el.getBoundingClientRect()));
              e.currentTarget.setPointerCapture(e.pointerId);
              setDrag({ id: t.id, from: i, start: vertical ? e.clientY : e.clientX, offset: 0, slots, moved: false });
            }}
            onPointerMove={(e) => {
              if (drag?.id !== t.id) return;
              const offset = (vertical ? e.clientY : e.clientX) - drag.start;
              setDrag({ ...drag, offset, moved: drag.moved || Math.abs(offset) > 4 });
            }}
            onPointerUp={() => {
              if (drag?.id !== t.id) return;
              const target = landing(drag);
              setDrag(null);
              if (!drag.moved || target === drag.from) return;
              const landed = tabs[target];
              const ownStart = drag.slots[drag.from]?.start ?? 0;
              const targetStart = drag.slots[target]?.start ?? 0;
              const size = drag.slots[drag.from]?.size ?? 0;
              // Where the tab's new slot begins once the others have closed the gap it left.
              const slotStart = target > drag.from ? targetStart + (drag.slots[target]?.size ?? 0) - size : targetStart;
              settle.current = { id: t.id, by: ownStart + drag.offset - slotStart };
              if (landed) props.move(t.id, landed.id);
            }}
            onPointerCancel={() => { setDrag(null); }}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                close(t.id);
              }
            }}
          >
            <Favicon url={urlOf(t)} />
            <span class="btab-title">{t.title || defaultTitle(urlOf(t))}</span>
            <button
              class="btab-close"
              title="Close tab"
              onPointerDown={(e) => { e.stopPropagation(); }}
              onClick={(e) => {
                e.stopPropagation();
                close(t.id);
              }}
            >
              ✕
            </button>
          </div>
        );
      })}
      <button class="btab-new" title="New tab (Ctrl+T)" onClick={props.add}>
        +
      </button>
    </div>
  );
}

export function Browser(props: { devices: Devices; session: Session; commands: Commands; state: BrowserState; setState: (s: BrowserState) => void; onPersona: (id: string) => void; onDevice: (name: string) => void; inspector: (scope: string) => ComponentChildren }) {
  const { state, setState } = props;
  const [vertical, setVertical] = useState(() => {
    try {
      return localStorage.getItem("tabs") === "vertical";
    } catch {
      return false;
    }
  });
  const [inspect, setInspect] = useState(false);
  const [editingTheme, setEditingTheme] = useState(false);
  const [editingLayout, setEditingLayout] = useState(false);
  const [styledBy, setStyledBy] = useState<string | null>(null);
  const [plain, setPlain] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  const prefs = usePrefs(props.session);
  const order = (prefs.icons ?? []).join(" ");
  const icon = useMemo(() => makeIcon(decodeOrder(order === "" ? null : order.split(" "))), [order]);
  const iconElement = useMemo(() => makeIconElement(decodeOrder(order === "" ? null : order.split(" "))), [order]);
  const active = state.tabs.find((t) => t.id === state.active) ?? state.tabs[0];
  const url = active ? urlOf(active) : NEW_TAB;
  const route = useMemo(() => parseUrl(url), [url]);
  useEffect(() => { setPlain(false); setEditingLayout(false); }, [url]);
  const shell: PageShell = {
    here: { beings: props.devices.devices.find((d) => d.device === props.session.device)?.beings ?? [], switchTo: props.onPersona },
    icon,
    iconElement,
    editingTheme,
    onThemeClose: () => { setEditingTheme(false); },
    editingLayout,
    onLayoutClose: () => { setEditingLayout(false); },
    onStyledBy: setStyledBy,
    plain,
  };
  const viewport = useRef<HTMLDivElement>(null);
  // The page is drawn again in place rather than made anew, so a new address starts at the top as a loaded page would.
  useLayoutEffect(() => {
    viewport.current?.scrollTo(0, 0);
  }, [url]);

  // Each change applies to the state the last one made, not the one this render saw, so two in one tick (a step back, then a title from the page) don't undo each other.
  const latest = useRef(state);
  latest.current = state;
  const update = useCallback(
    (fn: (s: BrowserState) => BrowserState) => {
      latest.current = fn(latest.current);
      setState(latest.current);
    },
    [setState],
  );
  /** Moves the page to what `fn` makes of the browser, as a view transition: `fn` is applied to the state as it is when the transition runs. */
  const moveTo = useCallback((fn: (s: BrowserState) => BrowserState, how: Navigation) => {
    transition(() => { latest.current = fn(latest.current); setState(latest.current); }, how, document.querySelector(".browser-page"), () => document.querySelector(".viewport"));
  }, [setState]);
  const navigate = useCallback(
    (raw: string, opts?: { newTab?: boolean; background?: boolean }) => {
      const to = redirected(raw);
      const here = latest.current.tabs.find((t) => t.id === latest.current.active);
      const how: Navigation = opts?.newTab === true || here === undefined || siteOf(parseUrl(to))?.host !== siteOf(parseUrl(urlOf(here)))?.host ? "site" : "forward";
      const apply = (s: BrowserState): BrowserState => {
        const visits = [...s.visits, { url: to, title: defaultTitle(to), at: Date.now() }].slice(-200);
        if (opts?.newTab === true) {
          const tab = { id: nextTab++, history: [to], index: 0, title: "" };
          const i = s.tabs.findIndex((t) => t.id === s.active);
          const tabs = [...s.tabs.slice(0, i + 1), tab, ...s.tabs.slice(i + 1)];
          return { tabs, active: opts.background === true ? s.active : tab.id, visits };
        }
        return { ...s, visits, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, history: [...t.history.slice(0, t.index + 1), to], index: t.index + 1, title: "" } : t)) };
      };
      if (opts?.background === true) update(apply);
      else moveTo(apply, how);
    },
    [update, moveTo],
  );
  useEffect(() => {
    setNavigator(navigate);
  }, [navigate]);

  const select = (id: number) => { update((s) => ({ ...s, active: id })); };
  const close = (id: number) => {
    update((s) => {
      const i = s.tabs.findIndex((t) => t.id === id);
      const tabs = s.tabs.filter((t) => t.id !== id);
      if (tabs.length === 0) {
        const fresh = { id: nextTab++, history: [NEW_TAB], index: 0, title: "" };
        return { ...s, tabs: [fresh], active: fresh.id };
      }
      const nextActive = s.active === id ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? s.active) : s.active;
      return { ...s, tabs, active: nextActive };
    });
  };
  const add = () => {
    navigate(NEW_TAB, { newTab: true });
    setFocusKey((k) => k + 1);
  };
  const move = (from: number, to: number) => {
    update((s) => {
      // The moved tab takes the target's index, whichever side it came from.
      const fi = s.tabs.findIndex((t) => t.id === from);
      const ti = s.tabs.findIndex((t) => t.id === to);
      if (fi < 0 || ti < 0 || fi === ti) return s;
      const tabs = [...s.tabs];
      const [moving] = tabs.splice(fi, 1);
      if (moving) tabs.splice(ti, 0, moving);
      return { ...s, tabs };
    });
  };
  const step = (by: number) => {
    moveTo((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, index: Math.min(t.history.length - 1, Math.max(0, t.index + by)), title: "" } : t)) }), by < 0 ? "back" : "forward");
  };
  const setTitle = useCallback(
    (title: string) => {
      if (!active || active.title === title) return;
      update((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === active.id ? { ...t, title } : t)) }));
    },
    [active, update],
  );

  const cycle = (by: number) => {
    const i = state.tabs.findIndex((t) => t.id === state.active);
    const n = state.tabs.length;
    const next = state.tabs[(i + by + n) % n];
    if (next) select(next.id);
  };
  const shiftTab = (by: number) => {
    const i = state.tabs.findIndex((t) => t.id === state.active);
    const neighbour = state.tabs[i + by];
    if (neighbour) move(state.active, neighbour.id);
  };
  const { provide } = props.commands;
  useCommand(provide, "tab.new", add);
  useCommand(provide, "tab.close", () => { close(state.active); });
  useCommand(provide, "tab.next", () => { cycle(1); });
  useCommand(provide, "tab.previous", () => { cycle(-1); });
  useCommand(provide, "tab.moveLeft", () => { shiftTab(-1); });
  useCommand(provide, "tab.moveRight", () => { shiftTab(1); });
  useCommand(provide, "address.focus", () => { setFocusKey((k) => k + 1); });
  useCommand(provide, "history.back", () => { step(-1); });
  useCommand(provide, "history.forward", () => { step(1); });
  useCommand(provide, "settings.keys", () => { navigate(KEYS_PAGE, { newTab: true }); });
  useCommands(provide, APP_SITES.map(([id, site]) => [id, () => { navigate(site, { newTab: true }); }]));

  /** Links inside a page: same site navigates the tab, another site opens a new tab, middle- or Ctrl-click opens one in the background. */
  const onPageClick = (e: MouseEvent) => {
    // Links inside a space are in its shadow root; the event reaches here retargeted to the frame.
    const inner = e.composedPath()[0];
    const a = inner instanceof Element ? inner.closest("a[href]") : null;
    if (!(a instanceof HTMLAnchorElement)) return;
    const to = a.getAttribute("href") ?? "";
    if (!to.startsWith("https://") && to !== NEW_TAB) return;
    e.preventDefault();
    const background = e.button === 1 || e.ctrlKey || e.metaKey;
    const otherSite = siteOf(parseUrl(to))?.host !== siteOf(route)?.host;
    navigate(to, background || otherSite ? { newTab: true, background } : undefined);
  };

  const scope = route.app === "post" || route.app === "profile" ? route.id : route.app === "chat" ? (route.channel ?? route.server ?? props.session.as) : route.app === "forum" ? (route.post ?? route.forum ?? props.session.as) : route.app === "notes" && route.page !== null && route.page !== "graph" ? route.page : props.session.as;

  const toolbar = (
    <div class="toolbar">
      <button class="nav-btn" title="Back (Alt+←)" disabled={!active || active.index === 0} onClick={() => { step(-1); }}>
        {icon("back")}
      </button>
      <button class="nav-btn" title="Forward (Alt+→)" disabled={!active || active.index >= active.history.length - 1} onClick={() => { step(1); }}>
        {icon("forward")}
      </button>
      <button class="nav-btn" title="Reload" onClick={reload}>
        {icon("reload")}
      </button>
      <AddressBar url={url} icon={icon} state={state} go={(to) => { navigate(to); }} switchTo={select} focusKey={focusKey} styledBy={styledBy} plain={plain} onPlain={setPlain} onArrange={() => { setEditingLayout(true); }} />
      <ProfileButton devices={props.devices} session={props.session} icon={icon} openKeys={() => { props.commands.run("settings.keys"); }} editTheme={() => { setEditingTheme(true); }} onPersona={props.onPersona} onDevice={props.onDevice} inspect={inspect} onInspect={setInspect} vertical={vertical} onVertical={(v) => {
        setVertical(v);
        try {
          localStorage.setItem("tabs", v ? "vertical" : "horizontal");
        } catch {
          // a per-viewer preference; nothing depends on it being kept
        }
      }} />
    </div>
  );

  return (
    <div class={vertical ? "browser vertical" : "browser"}>
      {!vertical && <Tabs state={state} vertical={false} select={select} close={close} add={add} move={move} />}
      {!vertical && toolbar}
      <div class="browser-body">
        {vertical && <Tabs state={state} vertical select={select} close={close} add={add} move={move} />}
        <div class="browser-main">
          {vertical && toolbar}
          <div class="browser-page">
            <div class="viewport" ref={viewport} onClick={onPageClick} onAuxClick={onPageClick} key={`${props.session.device}:${props.session.as}`}>
              <TitleContext.Provider value={setTitle}>
                <Page s={props.session} commands={props.commands} route={route} open={(to) => { navigate(to); }} shell={shell} />
              </TitleContext.Provider>
            </div>
            {inspect && props.inspector(scope)}
          </div>
        </div>
      </div>
    </div>
  );
}


/** The viewer's client theme: one of the built-in ones, or their own as they last wrote it. */
function ThemeChoice(props: { s: Session }) {
  const prefs = usePrefs(props.s);
  if (!prefs.ready) return null;
  const current = THEMES.find((t) => t.css === prefs.theme);
  return (
    <fieldset class="menu-themes">
      <legend class="menu-label">Theme</legend>
      {THEMES.map((t) => (
        <label key={t.name} class="menu-row">
          <input type="radio" name="theme" data-theme={t.name} checked={current?.name === t.name} onChange={() => void setPref(props.s, prefs.id, "theme", t.css)} /> {t.name}
        </label>
      ))}
      {current === undefined && (
        <label class="menu-row">
          <input type="radio" name="theme" checked disabled /> Your own
        </label>
      )}
    </fieldset>
  );
}

/** The viewer's icon sets in fallback order: an icon the first set lacks comes from the next one listed. */
function IconChoice(props: { s: Session; icon: IconFn }) {
  const prefs = usePrefs(props.s);
  if (!prefs.ready) return null;
  const order = decodeOrder(prefs.icons);
  const save = (next: readonly SetName[]) => void setPref(props.s, prefs.id, "icons", [...next]);
  const move = (i: number, by: number) => {
    const next = [...order];
    const [set] = next.splice(i, 1);
    if (set === undefined) return;
    next.splice(i + by, 0, set);
    save(next);
  };
  const off = SETS.filter((s) => !order.includes(s.name));
  return (
    <fieldset class="menu-icons">
      <legend class="menu-label">Icons, in fallback order</legend>
      <ol class="menu-icons-order">
        {order.map((name, i) => {
          const set = SETS.find((s) => s.name === name);
          return (
            <li key={name} class="menu-row" data-icon-set={name}>
              <span class="menu-icons-name">{set?.label ?? name}</span>
              <button type="button" class="menu-icons-move" disabled={i === 0} onClick={() => { move(i, -1); }}>
                {props.icon("chevron-up", `Move ${set?.label ?? name} up`)}
              </button>
              <button type="button" class="menu-icons-move" disabled={i === order.length - 1} onClick={() => { move(i, 1); }}>
                {props.icon("chevron-down", `Move ${set?.label ?? name} down`)}
              </button>
              <button type="button" class="menu-icons-drop" disabled={order.length === 1} onClick={() => { save(order.filter((n) => n !== name)); }}>
                {props.icon("close", `Don't use ${set?.label ?? name}`)}
              </button>
            </li>
          );
        })}
      </ol>
      {off.map((s) => (
        <button key={s.name} type="button" class="menu-row" data-icon-set-add={s.name} onClick={() => { save([...order, s.name]); }}>
          {props.icon("add")} Use {s.label} last
        </button>
      ))}
    </fieldset>
  );
}

const MOTION_LABELS: Record<MotionSetting, string> = { system: "As the system says", reduced: "Reduced", full: "Full" };

/** How much the page moves for this viewer: as their system asks, reduced, or full. */
function MotionChoice(props: { s: Session }) {
  const prefs = usePrefs(props.s);
  if (!prefs.ready) return null;
  return (
    <fieldset class="menu-themes">
      <legend class="menu-label">Motion</legend>
      {MOTION_SETTINGS.map((m) => (
        <label key={m} class="menu-row">
          <input type="radio" name="motion" data-motion-setting={m} checked={prefs.motion === m} onChange={() => void setPref(props.s, prefs.id, "motion", m)} /> {MOTION_LABELS[m]}
        </label>
      ))}
    </fieldset>
  );
}
