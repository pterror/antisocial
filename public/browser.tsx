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
import { addressOf, KEYS_PAGE, NEW_TAB, nodeOrigin, nodeSite, parseUrl, realPath, resolveTyped, setNavigator, siteOf, SITES, type GoOptions, type Route } from "./urls.ts";
import { realHistory, traverse } from "./real-history.ts";
import { useMenu } from "./menu.ts";
import { AccountPage } from "./account/page.tsx";
import { NodeSettingsPage } from "./account/node.tsx";
import type { Commands } from "./commands.ts";
import { useCommand, useCommands } from "./use-command.ts";
import { KeySettings } from "./keyui.tsx";
import { SiteInfo } from "./site-info.tsx";
import { cell, drag, follow, leadingGaps, makeRoom, mark, slideMoved } from "@pterror/interact-list";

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

/** A browser opened at one address, as a link opened in a new window is; with none, the start tabs. */
export function browserAt(address: string | null): BrowserState {
  if (address === null) return newBrowser();
  const tab = { id: nextTab++, history: [address], index: 0, title: "" };
  return { tabs: [tab], active: tab.id, visits: [] };
}

/** Takes a browser kept from before a reload: new tabs get ids past its own. */
export function keptBrowser(s: BrowserState): BrowserState {
  for (const t of s.tabs) nextTab = Math.max(nextTab, t.id + 1);
  return s;
}

function openTab(s: BrowserState, address: string, background: boolean): BrowserState {
  const tab = { id: nextTab++, history: [address], index: 0, title: "" };
  const i = s.tabs.findIndex((t) => t.id === s.active);
  return { ...s, tabs: [...s.tabs.slice(0, i + 1), tab, ...s.tabs.slice(i + 1)], active: background ? s.active : tab.id };
}

/** The active tab's current position becomes `address`, adding no history. */
function putInActive(s: BrowserState, address: string): BrowserState {
  return { ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, history: t.history.map((h, i) => (i === t.index ? address : h)), title: "" } : t)) };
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
  const r = parseUrl(url);
  if (r.app === "account") return "Your account";
  if (r.app === "node") return "Node settings";
  return siteOf(parseUrl(url))?.name ?? url;
}

function Page(props: { s: Session; commands: Commands; route: Route; url: string; open: (url: string, opts?: GoOptions) => void }) {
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
    case "account":
      return <AccountPage address={props.url} magic={r.page === "magic"} go={props.open} />;
    case "node":
      return <NodeSettingsPage section={r.section} go={props.open} />;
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

function ProfileButton(props: { devices: Devices; session: Session; openKeys: () => void; openAccount: () => void; onPersona: (id: string) => void; onDevice: (name: string) => void; inspect: boolean; onInspect: (v: boolean) => void; vertical: boolean; onVertical: (v: boolean) => void }) {
  const menu = useMenu<HTMLButtonElement, HTMLDivElement>();
  const here = props.devices.devices.find((d) => d.device === props.session.device);
  const me = here?.beings.find((b) => b.id === props.session.as);
  return (
    <div class="menu-anchor">
      <button ref={menu.button} class="profile-btn" title={`${me?.name ?? ""} · profile`} data-profile-button aria-haspopup="menu" aria-expanded={menu.open} onClick={menu.toggle}>
        <Avatar id={props.session.as} name={me?.name ?? "?"} size={26} />
      </button>
      <div ref={menu.panel} class="browser-menu" popover="manual" role="menu" tabIndex={-1} data-menu-panel="profile">
        {menu.open && (
          <>
            <div class="menu-label">Profiles on {props.session.device}</div>
            {(here?.beings ?? []).map((b) => (
              <button key={b.id} class="menu-row" role="menuitemradio" aria-checked={b.id === props.session.as} data-persona={b.name} onClick={() => { props.onPersona(b.id); menu.set(false); }}>
                <Avatar id={b.id} name={b.name} size={22} /> {b.name} {b.id === props.session.as ? "✓" : ""}
              </button>
            ))}
            <div class="menu-label">Your other devices</div>
            {props.devices.devices
              .filter((d) => d.device !== props.session.device)
              .map((d) => (
                <button key={d.device} class="menu-row" role="menuitem" data-device={d.device} onClick={() => { props.onDevice(d.device); menu.set(false); }}>
                  ▭ {d.device}
                </button>
              ))}
            <div class="menu-label">Settings</div>
            <a class="menu-row" role="menuitem" href={nodeSite().home} data-menu="account" onClick={(e) => { e.preventDefault(); menu.set(false); props.openAccount(); }}>
              Account and sign-in
            </a>
            <label class="menu-row">
              <input type="checkbox" checked={props.vertical} onChange={(e) => { props.onVertical(e.currentTarget.checked); menu.set(false); }} /> Vertical tabs
            </label>
            <label class="menu-row">
              <input type="checkbox" checked={props.inspect} onChange={(e) => { props.onInspect(e.currentTarget.checked); menu.set(false); }} /> Developer: inspect
            </label>
            <ThemeChoice s={props.session} chosen={() => { menu.set(false); }} />
            <button class="menu-row" role="menuitem" data-menu="keys" onClick={() => { menu.set(false); props.openKeys(); }}>
              ⌨ Keyboard shortcuts
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const reducedMotion = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long a tab takes to grow in or shrink out, in ms; matches `--tab-anim` in the stylesheet. */
const TAB_ANIM_MS = 160;

/**
 * The tab strip as interact's list sees it: the drawn tabs changing, told after the commit that
 * changes them, so the new order is in the DOM by then; and the key a drag holds, let go of when
 * its tab is closed.
 */
function stripList() {
  const changes = new Set<() => void>();
  const holds = new Set<() => void>();
  let held: number | undefined;
  const tell = (listeners: Set<() => void>) => {
    for (const listener of [...listeners]) listener();
  };
  const listen = (listeners: Set<() => void>) => (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  return {
    drawn: { watch: listen(changes) },
    held: {
      get: () => held,
      set: (key: number | undefined) => {
        if (key === held) return;
        held = key;
        tell(holds);
      },
      watch: listen(holds),
    },
    changed: (ids: readonly number[]) => {
      if (held !== undefined && !ids.includes(held)) {
        held = undefined;
        tell(holds);
      }
      tell(changes);
    },
  };
}

/**
 * The tab strip's motion, from interact's list: `drag` with `leadingGaps` (a tab takes a slot once
 * its leading edge enters it), `follow` (the dragged tab drawn at the pointer, settling into place
 * when let go, marked `data-settling` meanwhile), `makeRoom` (the tabs it passes moved aside),
 * `slideMoved` (tabs moved outside a drag, by the keys or a tab opened or closed, sliding to their
 * place) and `mark` for the dragged tab. Preact draws the tabs; the facets are applied to them here
 * after each commit, and own their `translate`, `data-dragging` and `data-settling`, which Preact
 * never sets.
 */
function useTabMotion(strip: { current: HTMLDivElement | null }, vertical: boolean, ids: readonly number[], move: (key: number, target: number, after: boolean) => void) {
  const order = useRef(ids);
  order.current = ids;
  const reorder = useRef(move);
  reorder.current = move;
  const axis = vertical ? "y" : "x";
  const list = useMemo(stripList, []);

  const wired = useMemo(() => {
    const duration = reducedMotion() ? 0 : TAB_ANIM_MS;
    const dragged = cell<number | undefined>(undefined);
    const followed = follow<number>({ axis, duration });
    const room = makeRoom<number>({ axis, duration, rank: (key) => {
      const at = order.current.indexOf(key);
      return at < 0 ? undefined : at;
    } });
    const slid = slideMoved<number>({ drawn: list.drawn, duration });
    const marked = mark<number>({ attribute: "data-dragging", on: "", test: { has: (key) => dragged.get() === key, watch: (listener) => dragged.watch((keys) => { listener(keys); }) } });
    return { dragged, followed, room, facets: [followed, room, slid, marked] as const, dropping: [followed, room, slid] as const };
  }, [axis, list]);

  /** The element each tab is drawn in, as last applied to the facets. */
  const drawn = useRef(new Map<number, Element>());
  const told = useRef("");

  useLayoutEffect(() => {
    const now = new Map<number, Element>();
    for (const el of strip.current?.querySelectorAll(":scope > [data-tab]") ?? []) now.set(Number(el.getAttribute("data-tab")), el);
    for (const [key, el] of drawn.current) {
      if (now.get(key) === el) continue;
      for (const facet of wired.dropping) facet.drop(key, el);
    }
    for (const [key, el] of now) for (const facet of wired.facets) facet.apply(key, el);
    drawn.current = now;
    const keys = [...now.keys()];
    if (keys.join(",") !== told.current) {
      told.current = keys.join(",");
      list.changed(keys);
    }
  });

  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const itemOf = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest("[data-tab]") : null;
      return el?.parentElement === element ? { key: Number(el.getAttribute("data-tab")), element: el } : undefined;
    };
    const heard = wired.facets.map((facet) =>
      facet.watch((keys) => {
        for (const key of keys ?? [...drawn.current.keys()]) {
          const el = drawn.current.get(key);
          if (el) facet.apply(key, el);
        }
      }),
    );
    const stop = drag<number>({
      element,
      drawn: list.drawn,
      held: list.held,
      itemOf,
      gap: leadingGaps<number>({ axis, element, itemOf }),
      reorder: (key, target, after) => { reorder.current(key, target, after); },
      showing: (at, motion) => {
        wired.dragged.set(motion.phase === "moving" ? motion.key : undefined);
        wired.followed.show(at, motion);
        wired.room.show(at, motion);
      },
    });
    return () => {
      stop();
      for (const h of heard) h();
    };
  }, [wired, axis, strip, list]);
}

function Tabs(props: { state: BrowserState; vertical: boolean; select: (id: number) => void; close: (id: number) => void; add: () => void; move: (from: number, to: number) => void }) {
  const { vertical } = props;
  const [closing, setClosing] = useState<Set<number>>(new Set());
  const strip = useRef<HTMLDivElement>(null);
  const tabs = props.state.tabs;
  const ids = tabs.map((t) => t.id);

  useTabMotion(strip, vertical, ids, (key, target, after) => {
    // `move` puts a tab at the index another holds; a drop names the tab it lands next to.
    const rest = ids.filter((id) => id !== key);
    const to = tabs[rest.indexOf(target) + (after ? 1 : 0)];
    if (to && to.id !== key) props.move(key, to.id);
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

  return (
    <div ref={strip} class={vertical ? "tabs-v" : "tabs-h"} role="tablist" aria-orientation={vertical ? "vertical" : "horizontal"}>
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tab"
          aria-selected={t.id === props.state.active}
          tabIndex={t.id === props.state.active ? 0 : -1}
          class={`btab${t.id === props.state.active ? " on" : ""}${closing.has(t.id) ? " closing" : ""}`}
          data-tab={t.id}
          title={t.title || defaultTitle(urlOf(t))}
          onPointerDown={(e) => {
            if (e.button === 0) props.select(t.id);
          }}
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
  /** How the next change of the active tab's position is written to the real history (real-history.ts has the rule). */
  const intent = useRef<"push" | "replace">("replace");
  const navigate = useCallback(
    (to: string, opts?: GoOptions) => {
      if (opts?.background !== true) intent.current = opts?.replace === true ? "replace" : "push";
      update((s) => {
        const visits = opts?.replace === true ? s.visits : [...s.visits, { url: to, title: defaultTitle(to), at: Date.now() }].slice(-200);
        if (opts?.newTab === true) return { ...openTab(s, to, opts.background === true), visits };
        if (opts?.replace === true) return putInActive(s, to);
        return { ...s, visits, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, history: [...t.history.slice(0, t.index + 1), to], index: t.index + 1, title: "" } : t)) };
      });
    },
    [update],
  );
  useEffect(() => {
    setNavigator(navigate);
  }, [navigate]);

  const real = useMemo(() => realHistory(window), []);
  /** The tab, position and address last written to the real history, so a position is written once. */
  const written = useRef("");
  const latest = useRef({ state, setState });
  latest.current = { state, setState };
  useEffect(() => {
    if (!active) return;
    const key = `${String(active.id)}:${String(active.index)}:${url}`;
    const how = intent.current;
    intent.current = "replace";
    if (written.current === key) return;
    written.current = key;
    real.write({ tab: active.id, index: active.index }, realPath(url), how);
  }, [active?.id, active?.index, url]);
  useEffect(
    () =>
      real.traversed((e) => {
        const address = addressOf(new URL(location.href)) ?? NEW_TAB;
        const { state: s, setState: set } = latest.current;
        const r = traverse(s, e, address, (b, a) => openTab(b, a, false), putInActive);
        const now = r.state.tabs.find((t) => t.id === r.state.active);
        if (!r.rewrite && now) written.current = `${String(now.id)}:${String(now.index)}:${now.history[now.index] ?? NEW_TAB}`;
        intent.current = "replace";
        set(r.state);
      }),
    [real],
  );
  useEffect(() => {
    document.title = active ? active.title || defaultTitle(url) : "antisocial";
  }, [active?.title, url]);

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
    if (!active) return;
    const to = active.index + by;
    if (to < 0 || to >= active.history.length) return;
    const n = real.neighbour(by < 0 ? -1 : 1);
    if (Math.abs(by) === 1 && n?.tab === active.id && n.index === to) {
      real.go(by);
      return;
    }
    update((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, index: to, title: "" } : t)) }));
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
    // The node's own pages open in the shell too; its other paths (a sign-in provider's start) are left to the real browser.
    const inShell = to.startsWith("https://") || to.startsWith("about:") || (to.startsWith(`${nodeOrigin()}/`) && parseUrl(to).app !== "unknown");
    if (!inShell) return;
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
      <ProfileButton devices={props.devices} session={props.session} openKeys={() => { props.commands.run("settings.keys"); }} openAccount={() => { navigate(nodeSite().home, { newTab: true }); }} onPersona={props.onPersona} onDevice={props.onDevice} inspect={inspect} onInspect={setInspect} vertical={vertical} onVertical={(v) => {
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
                  <Page s={props.session} commands={props.commands} route={route} url={url} open={navigate} />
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
function ThemeChoice(props: { s: Session; chosen: () => void }) {
  const prefs = usePrefs(props.s);
  if (!prefs.ready) return null;
  const current = THEMES.find((t) => t.css === prefs.theme);
  return (
    <fieldset class="menu-themes">
      <legend class="menu-label">Theme</legend>
      {THEMES.map((t) => (
        <label key={t.name} class="menu-row">
          <input type="radio" name="theme" data-theme={t.name} checked={current?.name === t.name} onChange={() => { props.chosen(); void setPref(props.s, prefs.id, "theme", t.css); }} /> {t.name}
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
