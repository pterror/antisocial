/**
 * The browser on a device: its tabs, history and profiles are that device's. Each tab shows one
 * site, chosen by its URL; the sites are the apps, and none of them knows about tabs.
 */
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { FirstReadsContext, type Devices, type Session } from "./api.ts";
import { navigation, type Navigation } from "./first-reads.ts";
import { SitePage, setPref, usePrefs } from "./sites.tsx";
import { THEMES } from "./themes.ts";
import { Avatar } from "./common.tsx";
import { TitleContext } from "./title.ts";
import { KEYS_PAGE, NEW_TAB, parseUrl, resolveTyped, setNavigator, siteOf, SITES, type Route } from "./urls.ts";
import type { Commands } from "./commands.ts";
import { useCommand, useCommands } from "./use-command.ts";
import { KeySettings } from "./keyui.tsx";
import { SiteInfo } from "./site-info.tsx";
import { shiftOf, slotOf, STILL, travel, type Extent, type Layout, type Travel } from "./tab-drag.ts";

/**
 * Keys a browser keeps from the page. Firefox: Ctrl+T, Ctrl+W, Ctrl+N and Ctrl+Shift+P
 * (`reserved="true"` in browser/base/content/browser-sets.inc, gecko-dev master, read
 * 2026-11-14); Ctrl+Tab is believed kept too. Chromium: the commands in `kReservedCommandIds`
 * (chrome/browser/ui/accelerator_table.cc, checked by `BrowserCommandController::
 * IsReservedCommandOrKey`, main at 0b21771a, read 2026-11-14): Ctrl+T, Ctrl+W, Ctrl+Shift+W,
 * Ctrl+N, Ctrl+Shift+N, Ctrl+Shift+T, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PageUp and Ctrl+PageDown,
 * except in an installed app's window or full screen, where none of these are kept. Each command
 * on a kept key also has a default a page can receive. F5, Ctrl+R, Shift+F5, Ctrl+F5,
 * Ctrl+Shift+R, Ctrl+Shift+PageUp/PageDown and Ctrl+L are kept by neither.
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
  { id: "page.reload", label: "Reload", category: "Browser", keys: ["F5", "$mod+r"], typing: true },
  { id: "page.reloadHard", label: "Reload, bypassing caches", category: "Browser", keys: ["shift+F5", "$mod+F5", "$mod+shift+r"], typing: true },
  { id: "settings.keys", label: "Keyboard settings", category: "General", keys: [] },
  { id: "app.timeline", label: "Open murmur", category: "Go to", keys: [] },
  { id: "app.chat", label: "Open porch", category: "Go to", keys: [] },
  { id: "app.forum", label: "Open thicket", category: "Go to", keys: [] },
  { id: "app.photos", label: "Open glimpse", category: "Go to", keys: [] },
  { id: "app.notes", label: "Open loam", category: "Go to", keys: [] },
] as const;

const APP_SITES: readonly (readonly [string, string])[] = [
  ["app.timeline", "https://murmur.social/"],
  ["app.chat", "https://porch.chat/"],
  ["app.forum", "https://thicket.forum/"],
  ["app.photos", "https://glimpse.photos/"],
  ["app.notes", "https://loam.notes/"],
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

function Favicon(props: { url: string }) {
  const site = siteOf(parseUrl(props.url));
  if (!site) return <span class="favicon blank">◌</span>;
  return (
    <span class="favicon" style={{ "--site-hue": String(site.hue) }}>
      {site.glyph}
    </span>
  );
}

function defaultTitle(url: string): string {
  if (url === NEW_TAB) return "New Tab";
  if (url === KEYS_PAGE) return "Keyboard shortcuts";
  return siteOf(parseUrl(url))?.name ?? url;
}

function Page(props: { s: Session; commands: Commands; route: Route; open: (url: string) => void }) {
  const r = props.route;
  switch (r.app) {
    case "home":
    case "post":
    case "profile":
    case "chat":
    case "forum":
    case "photos":
    case "notes":
      return <SitePage s={props.s} commands={props.commands} route={r} />;
    case "newtab":
      return <NewTab open={props.open} />;
    case "keys":
      return <KeySettings commands={props.commands} />;
    case "unknown":
      return (
        <div class="unreachable">
          <div class="unreachable-icon">☁︎</div>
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
            <span class="dial-icon" style={{ "--site-hue": String(s.hue) }}>
              {s.glyph}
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
  kind: "tab" | "history" | "site" | "go";
  tab?: number;
}

function suggest(typed: string, state: BrowserState): Suggestion[] {
  const q = typed.trim().toLowerCase();
  if (q === "") return [];
  const match = (url: string, title: string) => url.toLowerCase().includes(q) || title.toLowerCase().includes(q);
  const out: Suggestion[] = [{ url: resolveTyped(typed), title: typed.trim(), kind: "go" }];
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

function AddressBar(props: { url: string; state: BrowserState; go: (url: string) => void; switchTo: (id: number) => void; focusKey: number; lock: ComponentChildren }) {
  const shown = props.url === NEW_TAB ? "" : props.url;
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!editing) setText(shown);
  }, [shown, editing]);
  useEffect(() => {
    if (props.focusKey === 0) return;
    input.current?.focus();
    input.current?.select();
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
      {props.lock ?? <span class="omni-lock">⌕</span>}
      <input
        ref={input}
        class="omni-input"
        value={text}
        placeholder="Search or type a URL"
        spellcheck={false}
        onFocus={(e) => {
          setEditing(true);
          setSel(0);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setTimeout(() => {
            setEditing(false);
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
              <Favicon url={s.url} />
              <span class="omni-title">{s.kind === "go" ? s.url : s.title}</span>
              <span class="omni-url">{s.kind === "tab" ? "Switch to this tab" : s.kind === "go" ? "" : s.url}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileButton(props: { devices: Devices; session: Session; openKeys: () => void; onPersona: (id: string) => void; onDevice: (name: string) => void; inspect: boolean; onInspect: (v: boolean) => void; vertical: boolean; onVertical: (v: boolean) => void }) {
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
              <Avatar id={b.id} name={b.name} size={22} /> {b.name} {b.id === props.session.as ? "✓" : ""}
            </button>
          ))}
          <div class="menu-label">Your other devices</div>
          {props.devices.devices
            .filter((d) => d.device !== props.session.device)
            .map((d) => (
              <button key={d.device} class="menu-row" data-device={d.device} onClick={() => { props.onDevice(d.device); setOpen(false); }}>
                ▭ {d.device}
              </button>
            ))}
          <div class="menu-label">Settings</div>
          <a class="menu-row" href="/account" data-menu="account">
            Account and sign-in
          </a>
          <label class="menu-row">
            <input type="checkbox" checked={props.vertical} onChange={(e) => { props.onVertical(e.currentTarget.checked); }} /> Vertical tabs
          </label>
          <label class="menu-row">
            <input type="checkbox" checked={props.inspect} onChange={(e) => { props.onInspect(e.currentTarget.checked); }} /> Developer: inspect
          </label>
          <ThemeChoice s={props.session} />
          <button class="menu-row" data-menu="keys" onClick={() => { setOpen(false); props.openKeys(); }}>
            ⌨ Keyboard shortcuts
          </button>
        </div>
      )}
    </div>
  );
}

const reducedMotion = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long a tab takes to grow in or shrink out, in ms; matches `--tab-anim` in the stylesheet. */
const TAB_ANIM_MS = 160;

/**
 * A press on a tab, and the drag it becomes. Kept out of component state: the pointer moves the
 * dragged tab directly, and a render happens only when the drag starts and ends.
 */
interface Drag {
  id: number;
  pointer: number;
  /** The pointer along the strip's axis at the press, in client px. */
  press: number;
  /** How far the tab was drawn from its slot at the press, as it is when grabbed while settling. */
  base: number;
  /** The tabs' ids in strip order at the press; a drag ends if they change under it. */
  ids: string;
  /** Measured when the press becomes a drag; null until then. */
  layout: Layout | null;
  travel: Travel;
  slot: number;
}

/** How far, in px, the pointer moves before a press on a tab becomes a drag. */
const DRAG_PX = 4;

function Tabs(props: { state: BrowserState; vertical: boolean; select: (id: number) => void; close: (id: number) => void; add: () => void; move: (from: number, to: number) => void }) {
  const { vertical } = props;
  const [dragging, setDragging] = useState<number | null>(null);
  const [closing, setClosing] = useState<Set<number>>(new Set());
  const strip = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** Where each tab was laid out at the last commit, by id, in px from the strip's start. */
  const laidOut = useRef(new Map<number, number>());
  /** The tab just dropped, which settles into its slot at the next commit whether or not the layout changed. */
  const dropped = useRef<number | null>(null);
  const tabs = props.state.tabs;
  const idsNow = tabs.map((t) => t.id).join(",");

  const translate = (px: number): string => (px === 0 ? "" : vertical ? `translateY(${String(px)}px)` : `translateX(${String(px)}px)`);
  const elements = (): HTMLElement[] => [...(strip.current?.querySelectorAll<HTMLElement>(":scope > [data-tab]") ?? [])];
  const idOf = (el: HTMLElement): number => Number(el.dataset.tab);
  const along = (e: PointerEvent): number => (vertical ? e.clientY : e.clientX);
  /** How far `el` is drawn from where it is laid out: its transform now, part-way through any transition. */
  const shiftNow = (el: HTMLElement): number => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return vertical ? m.m42 : m.m41;
  };
  /** Each tab's untransformed extent, in px from the strip's start. */
  const measure = (els: HTMLElement[]): Extent[] => {
    const s = strip.current;
    if (!s) return [];
    const sr = s.getBoundingClientRect();
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      const start = vertical ? r.top - sr.top + s.scrollTop : r.left - sr.left + s.scrollLeft;
      return { start: start - shiftNow(el), size: vertical ? r.height : r.width };
    });
  };

  // Whenever tabs are laid out somewhere new, each is drawn where it was and slides to where it is now (FLIP).
  useLayoutEffect(() => {
    const els = elements();
    const extents = measure(els);
    const now = new Map(els.map((el, i) => [idOf(el), extents[i]?.start ?? 0]));
    const before = laidOut.current;
    laidOut.current = now;
    const d = drag.current;
    if (d !== null) {
      if (d.layout !== null && d.ids !== idsNow) {
        drag.current = null;
        for (const el of els) el.style.transform = "";
        setDragging(null);
      }
      return;
    }
    const settling = dropped.current;
    dropped.current = null;
    const changed = els.some((el) => {
      const was = before.get(idOf(el));
      return was !== undefined && Math.abs(was - (now.get(idOf(el)) ?? was)) > 0.5;
    });
    if (settling === null && !changed) return;
    if (reducedMotion()) {
      for (const el of els) el.style.transform = "";
      return;
    }
    const from = els.map((el) => {
      const was = before.get(idOf(el));
      return was === undefined ? 0 : was + shiftNow(el) - (now.get(idOf(el)) ?? was);
    });
    els.forEach((el, i) => {
      el.style.transition = "none";
      el.style.transform = translate(from[i] ?? 0);
      if (idOf(el) === settling) el.style.zIndex = "2";
    });
    // Reading style here makes the browser take the transforms above as where the transitions start.
    for (const el of els) getComputedStyle(el).getPropertyValue("transform");
    for (const el of els) {
      el.style.transition = "";
      el.style.transform = "";
      if (idOf(el) === settling) {
        const done = () => {
          el.style.zIndex = "";
        };
        el.addEventListener("transitionend", done, { once: true });
        el.addEventListener("transitioncancel", done, { once: true });
      }
    }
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

  const follow = (e: PointerEvent, el: HTMLElement) => {
    const d = drag.current;
    if (d?.pointer !== e.pointerId || d.id !== idOf(el)) return;
    const moved = along(e) - d.press;
    const els = elements();
    if (d.layout === null) {
      if (Math.abs(moved) < DRAG_PX) return;
      d.layout = { tabs: measure(els), from: els.indexOf(el), gap: parseFloat(getComputedStyle(strip.current ?? el)[vertical ? "rowGap" : "columnGap"]) || 0 };
      d.slot = d.layout.from;
      setDragging(d.id);
    }
    const offset = d.base + moved;
    el.style.transform = translate(offset);
    d.travel = travel(d.travel, moved);
    const slot = slotOf(d.layout, d.base, d.travel);
    if (slot === d.slot) return;
    d.slot = slot;
    const layout = d.layout;
    els.forEach((other, i) => {
      if (other !== el) other.style.transform = translate(shiftOf(layout, slot, i));
    });
  };

  const finish = (e: PointerEvent, drop: boolean) => {
    const d = drag.current;
    if (d?.pointer !== e.pointerId) return;
    drag.current = null;
    if (d.layout === null) return;
    dropped.current = d.id;
    setDragging(null);
    const target = drop ? d.slot : d.layout.from;
    const landed = tabs[target];
    if (target !== d.layout.from && landed) props.move(d.id, landed.id);
  };

  return (
    <div ref={strip} class={vertical ? "tabs-v" : "tabs-h"} role="tablist" aria-orientation={vertical ? "vertical" : "horizontal"}>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tab"
          aria-selected={t.id === props.state.active}
          tabIndex={t.id === props.state.active ? 0 : -1}
          class={`btab${t.id === props.state.active ? " on" : ""}${dragging === t.id ? " dragging" : ""}${closing.has(t.id) ? " closing" : ""}`}
          data-tab={t.id}
          title={t.title || defaultTitle(urlOf(t))}
          onPointerDown={(e) => {
            if (e.button !== 0 || drag.current !== null) return;
            props.select(t.id);
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: t.id, pointer: e.pointerId, press: along(e), base: shiftNow(e.currentTarget), ids: idsNow, layout: null, travel: STILL, slot: -1 };
          }}
          onPointerMove={(e) => { follow(e, e.currentTarget); }}
          onPointerUp={(e) => { finish(e, true); }}
          onPointerCancel={(e) => { finish(e, false); }}
          onLostPointerCapture={(e) => { finish(e, false); }}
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
      ))}
      <button class="btab-new" title="New tab (Ctrl+T)" onClick={props.add}>
        +
      </button>
    </div>
  );
}

/** Events that mean the viewer is scrolling a reloaded page themselves, so its old place isn't put back. */
const BY_HAND = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
/** How long, in ms, a reloaded page's place is put back as its content arrives. */
const RESTORE_MS = 10_000;

/** Every image drawn in `root`, in shadow roots too. */
function imagesIn(root: Element): string[] {
  const out = new Set<string>();
  const walk = (r: Element | ShadowRoot) => {
    for (const el of r.querySelectorAll("*")) {
      if (el instanceof HTMLImageElement && el.currentSrc !== "") out.add(el.currentSrc);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(root);
  return [...out];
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
  const [focusKey, setFocusKey] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  /** How many times each tab has been reloaded, by id: part of its page's key, so a reload draws the page afresh. */
  const [reloads, setReloads] = useState<Readonly<Record<number, number>>>({});
  /** Where a reloaded page was scrolled, put back as its content grows enough to allow it. */
  const restore = useRef<{ top: number; left: number } | null>(null);
  const active = state.tabs.find((t) => t.id === state.active) ?? state.tabs[0];
  const url = active ? urlOf(active) : NEW_TAB;
  const route = useMemo(() => parseUrl(url), [url]);
  const site = siteOf(route);
  const pageKey = `${props.session.device}:${props.session.as}:${url}:${String(active ? (reloads[active.id] ?? 0) : 0)}`;

  useLayoutEffect(() => {
    const to = restore.current;
    restore.current = null;
    const v = viewport.current;
    if (!to || !v) return;
    // The page's content arrives inside shadow roots, unseen by observers here, so its height is checked each frame.
    const until = performance.now() + RESTORE_MS;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const t of BY_HAND) v.removeEventListener(t, stop);
    };
    const put = () => {
      v.scrollTo(to.left, to.top);
      if ((Math.abs(v.scrollTop - to.top) < 1 && Math.abs(v.scrollLeft - to.left) < 1) || performance.now() > until) stop();
      else frame = requestAnimationFrame(put);
    };
    for (const t of BY_HAND) v.addEventListener(t, stop, { passive: true });
    put();
    return stop;
  }, [pageKey]);

  /** The navigation whose first reads have all answered or been stopped; the page is loading until it is the current one. */
  const [settled, setSettled] = useState<Navigation | null>(null);
  const nav = useMemo(() => {
    const n: Navigation = navigation(() => { setSettled(n); });
    return n;
  }, [pageKey]);
  useEffect(() => () => { nav.stop(); }, [nav]);
  const loading = settled !== nav;

  const update = useCallback((fn: (s: BrowserState) => BrowserState) => { setState(fn(state)); }, [state, setState]);
  const navigate = useCallback(
    (to: string, opts?: { newTab?: boolean; background?: boolean }) => {
      update((s) => {
        const visits = [...s.visits, { url: to, title: defaultTitle(to), at: Date.now() }].slice(-200);
        if (opts?.newTab === true) {
          const tab = { id: nextTab++, history: [to], index: 0, title: "" };
          const i = s.tabs.findIndex((t) => t.id === s.active);
          const tabs = [...s.tabs.slice(0, i + 1), tab, ...s.tabs.slice(i + 1)];
          return { tabs, active: opts.background === true ? s.active : tab.id, visits };
        }
        return { ...s, visits, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, history: [...t.history.slice(0, t.index + 1), to], index: t.index + 1, title: "" } : t)) };
      });
    },
    [update],
  );
  useEffect(() => {
    setNavigator(navigate);
  }, [navigate]);

  const select = (id: number) => { update((s) => ({ ...s, active: id })); };
  /** Draws the current tab's page afresh, its loads made again; `hard` fetches its images again past the HTTP cache first. */
  const reloadPage = async (hard: boolean) => {
    if (!active) return;
    const v = viewport.current;
    restore.current = v ? { top: v.scrollTop, left: v.scrollLeft } : null;
    if (hard && v) await Promise.allSettled(imagesIn(v).map((src) => fetch(src, { cache: "reload" })));
    setReloads((r) => ({ ...r, [active.id]: (r[active.id] ?? 0) + 1 }));
  };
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
    update((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, index: Math.min(t.history.length - 1, Math.max(0, t.index + by)), title: "" } : t)) }));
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
  useCommand(provide, "page.reload", () => { void reloadPage(false); });
  useCommand(provide, "page.reloadHard", () => { void reloadPage(true); });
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
        ←
      </button>
      <button class="nav-btn" title="Forward (Alt+→)" disabled={!active || active.index >= active.history.length - 1} onClick={() => { step(1); }}>
        →
      </button>
      {loading ? (
        <button class="nav-btn" title="Stop loading this page" data-nav="stop" onClick={() => { nav.stop(); }}>
          ✕
        </button>
      ) : (
        <button class="nav-btn" title="Reload (F5)" data-nav="reload" onClick={(e) => { void reloadPage(e.shiftKey); }}>
          ↻
        </button>
      )}
      <AddressBar
        url={url}
        state={state}
        go={(to) => { navigate(to); }}
        switchTo={select}
        focusKey={focusKey}
        lock={site === null ? null : <SiteInfo key={site.host} site={site} s={props.session} devices={props.devices} commands={props.commands} open={(to) => { navigate(to); }} />}
      />
      <ProfileButton devices={props.devices} session={props.session} openKeys={() => { props.commands.run("settings.keys"); }} onPersona={props.onPersona} onDevice={props.onDevice} inspect={inspect} onInspect={setInspect} vertical={vertical} onVertical={(v) => {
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
            <div ref={viewport} class="viewport" onClick={onPageClick} onAuxClick={onPageClick} key={pageKey}>
              <FirstReadsContext.Provider value={nav.reads}>
                <TitleContext.Provider value={setTitle}>
                  <Page s={props.session} commands={props.commands} route={route} open={(to) => { navigate(to); }} />
                </TitleContext.Provider>
              </FirstReadsContext.Provider>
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
