/**
 * The browser on a device: its tabs, history and profiles are that device's. Each tab shows one
 * site, chosen by its URL; the sites are the apps, and none of them knows about tabs.
 */
import { batch, createComputed, createEffect, createMemo, createSignal, For, Match, on, onCleanup, Show, Switch, untrack, type JSX } from "solid-js";
import { FirstReadsContext, paths, type Devices, type FirstReads, type Session } from "./api.ts";
import { navigation, type Navigation } from "./first-reads.ts";
import { createPrefs, SitePage, setPref, type SitePageProps } from "./sites.tsx";
import { THEMES } from "./themes.ts";
import { Avatar } from "./common.tsx";
import type { Picture } from "../src/kinds.ts";
import { Logo } from "./logos.tsx";
import { TitleContext } from "./title.ts";
import { addressOf, KEYS_PAGE, NEW_TAB, nodeOrigin, nodeSite, parseUrl, realPath, redirected, resolveTyped, setNavigator, siteOf, SITES, type GoOptions, type Route } from "./urls.ts";
import { realHistory, traverse } from "./real-history.ts";
import { createMenu } from "./menu.ts";
import { roving } from "./roving.ts";
import { Failed, useFailure } from "./failure.tsx";
import { AccountPage } from "./account/page.tsx";
import { NodeSettingsPage } from "./account/node.tsx";
import type { Commands } from "./commands.ts";
import { useCommand, useCommands } from "./use-command.ts";
import { KeySettings } from "./keyui.tsx";
import { decodeOrder, makeIcon, makeIconElement, SETS, type IconFn, type SetName } from "./icons/icons.tsx";
import { Rummage } from "./rummage.tsx";
import { transition, type Navigation as Move } from "./motion/navigate.ts";
import { duration, MOTION_SETTINGS, reduced, type MotionSetting } from "./motion/motion.ts";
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
function Favicon(props: { url: string; icon?: IconFn }) {
  const site = () => siteOf(parseUrl(props.url));
  return (
    <Show when={site()} fallback={<span class="favicon blank">{props.icon?.("globe")}</span>}>
      {(s) => <span class="favicon"><Logo mark={s().mark} size={16} /></span>}
    </Show>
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

/** What a page gets from the browser around it, beyond its route. */
type PageShell = Omit<SitePageProps, "s" | "commands" | "route">;

type SiteRoute = SitePageProps["route"];
const siteRoute = (r: Route): SiteRoute | null => (r.app === "home" || r.app === "post" || r.app === "profile" || r.app === "quipline" || r.app === "chat" || r.app === "forum" || r.app === "photos" || r.app === "notes" ? r : null);

function Page(props: { s: Session; commands: Commands; route: Route; url: string; open: (url: string, opts?: GoOptions) => void; shell: PageShell }) {
  return (
    <Switch>
      <Match when={siteRoute(props.route)}>
        {(r) => (
          <SitePage
            s={props.s}
            commands={props.commands}
            route={r()}
            here={props.shell.here}
            icon={props.shell.icon}
            iconElement={props.shell.iconElement}
            editingTheme={props.shell.editingTheme}
            onThemeClose={props.shell.onThemeClose}
            editingLayout={props.shell.editingLayout}
            onLayoutClose={props.shell.onLayoutClose}
          />
        )}
      </Match>
      <Match when={props.route.app === "search" ? props.route : null}>
        {(r) => <Rummage s={props.s} q={r().q} tab={r().tab} />}
      </Match>
      <Match when={props.route.app === "newtab"}>
        <NewTab open={props.open} />
      </Match>
      <Match when={props.route.app === "keys"}>
        <KeySettings commands={props.commands} />
      </Match>
      {/* The node's own pages are made again for each address: the account page reads its address once, when made. Sites keep their page across addresses. */}
      <Match when={props.route.app === "account" ? props.url : null} keyed>
        {(url) => <AccountPage address={url} magic={props.route.app === "account" && props.route.page === "magic"} go={props.open} />}
      </Match>
      <Match when={props.route.app === "node" ? props.url : null} keyed>
        {(url) => {
          const r = parseUrl(url);
          return <NodeSettingsPage section={r.app === "node" ? r.section : "general"} go={props.open} />;
        }}
      </Match>
      <Match when={props.route.app === "unknown" ? props.route : null}>
        {(r) => (
          <div class="unreachable">
            <div class="unreachable-icon">{props.shell.icon("cloud-off")}</div>
            <h2>This site can't be reached</h2>
            <p class="unreachable-detail">{r().url} doesn't exist in this world.</p>
          </div>
        )}
      </Match>
    </Switch>
  );
}

function NewTab(props: { open: (url: string) => void }) {
  return (
    <main class="newtab" aria-label="New tab">
      <h1 class="visually-hidden">New tab</h1>
      <div class="dial">
        <For each={SITES}>
          {(s) => (
            <a class="dial-item" href={s.home}>
              <span class="dial-icon">
                <Logo mark={s.mark} size={48} />
              </span>
              <span class="dial-name">{s.name}</span>
            </a>
          )}
        </For>
      </div>
      <button type="button" class="newtab-start" onClick={() => { props.open(SITES[0]?.home ?? NEW_TAB); }}>
        Start somewhere
      </button>
    </main>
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

function AddressBar(props: { url: string; icon: IconFn; state: BrowserState; go: (url: string) => void; switchTo: (id: number) => void; focusKey: number; lock: JSX.Element }) {
  const shown = () => (props.url === NEW_TAB ? "" : props.url);
  const [text, setText] = createSignal(untrack(shown));
  const [editing, setEditing] = createSignal(false);
  const [sel, setSel] = createSignal(0);
  let input!: HTMLInputElement;
  createEffect(
    on(
      () => props.focusKey,
      (key) => {
        if (key === 0) return;
        input.focus();
        input.select();
        // Focusing an input that already has focus fires no focus event, so editing starts here too.
        setEditing(true);
        setSel(0);
      },
    ),
  );
  const list = createMemo(() => (editing() ? suggest(text(), props.state) : []));
  const choose = (s: Suggestion | undefined) => {
    setEditing(false);
    input.blur();
    if (s?.kind === "tab" && s.tab !== undefined) props.switchTo(s.tab);
    else props.go(s?.url ?? resolveTyped(text()));
  };
  return (
    <div class="omnibox">
      {props.lock}
      <input
        ref={input}
        class="omni-input"
        role="combobox"
        aria-label="Address and search"
        aria-autocomplete="list"
        aria-controls="omni-list"
        aria-expanded={list().length > 0}
        aria-activedescendant={list().length > 0 ? `omni-option-${String(sel())}` : undefined}
        value={editing() ? text() : shown()}
        placeholder="Search or type a URL"
        spellcheck={false}
        onFocus={(e) => {
          setText(shown());
          setEditing(true);
          setSel(0);
          e.currentTarget.select();
        }}
        onBlur={() => {
          // Later, so a press on a suggestion lands first; and only if focus didn't come straight back.
          setTimeout(() => {
            if (document.activeElement !== input) setEditing(false);
          }, 150);
        }}
        onInput={(e) => {
          setText(e.currentTarget.value);
          setSel(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSel((i) => Math.min(list().length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSel((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(list()[sel()]);
          } else if (e.key === "Escape") {
            setText(shown());
            setEditing(false);
            input.blur();
          }
        }}
      />
      <Show when={list().length > 0}>
        <div class="omni-list" id="omni-list" role="listbox" aria-label="Suggestions">
          <For each={list()}>
            {(s, i) => (
              <div
                role="option"
                id={`omni-option-${String(i())}`}
                aria-selected={i() === sel()}
                class={i() === sel() ? "omni-item on" : "omni-item"}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(s);
                }}
              >
                <Favicon url={s.url} icon={props.icon} />
                <span class="omni-title">{s.kind === "go" ? s.url : s.title}</span>
                <span class="omni-url">{s.kind === "tab" ? "Switch to this tab" : s.kind === "search" ? "Search with Rummage" : s.kind === "go" ? "" : s.url}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

function ProfileButton(props: { devices: Devices; session: Session; icon: IconFn; openKeys: () => void; openAccount: () => void; editTheme: () => void; onPersona: (id: string) => void; onDevice: (name: string) => void; inspect: boolean; onInspect: (v: boolean) => void; vertical: boolean; onVertical: (v: boolean) => void }) {
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const here = () => props.devices.devices.find((d) => d.device === props.session.device);
  const me = () => here()?.beings.find((b) => b.id === props.session.as);
  /** Each persona's own avatar, read as that persona. */
  const avatar = (b: { id: string; avatar?: Picture } | undefined) => (b?.avatar === undefined ? null : paths.picture({ device: props.session.device, as: b.id }, b.avatar));
  return (
    <div class="menu-anchor">
      <button ref={menu.button} class="profile-btn" title={`${me()?.name ?? ""} · profile`} data-profile-button aria-haspopup="dialog" aria-expanded={menu.open()} onClick={menu.toggle}>
        <Avatar id={props.session.as} name={me()?.name ?? "?"} size={26} src={avatar(me())} />
      </button>
      <div ref={menu.panel} class="browser-menu" popover="manual" role="dialog" aria-label="Profiles and settings" tabIndex={-1} data-menu-panel="profile">
        <Show when={menu.open()}>
          <div class="menu-label">Profiles on {props.session.device}</div>
          <For each={here()?.beings ?? []}>
            {(b) => (
              <button class="menu-row" aria-current={b.id === props.session.as ? "true" : undefined} data-persona={b.name} onClick={() => { props.onPersona(b.id); menu.set(false); }}>
                <Avatar id={b.id} name={b.name} size={22} src={avatar(b)} /> {b.name} <Show when={b.id === props.session.as}>{props.icon("check", "current")}</Show>
              </button>
            )}
          </For>
          <div class="menu-label">Your other devices</div>
          <For each={props.devices.devices.filter((d) => d.device !== props.session.device)}>
            {(d) => (
              <button class="menu-row" data-device={d.device} onClick={() => { props.onDevice(d.device); menu.set(false); }}>
                {props.icon("device")} {d.device}
              </button>
            )}
          </For>
          <div class="menu-label">Settings</div>
          <a class="menu-row" href={nodeSite().home} data-menu="account" onClick={(e) => { e.preventDefault(); menu.set(false); props.openAccount(); }}>
            Account and sign-in
          </a>
          <label class="menu-row">
            <input type="checkbox" checked={props.vertical} onChange={(e) => { props.onVertical(e.currentTarget.checked); menu.set(false); }} /> Vertical tabs
          </label>
          <label class="menu-row">
            <input type="checkbox" checked={props.inspect} onChange={(e) => { props.onInspect(e.currentTarget.checked); menu.set(false); }} /> Developer: inspect
          </label>
          <ThemeChoice s={props.session} chosen={() => { menu.set(false); }} />
          <button class="menu-row" data-menu="theme" onClick={() => { menu.set(false); props.editTheme(); }}>
            Edit your theme on this page…
          </button>
          <IconChoice s={props.session} icon={props.icon} />
          <MotionChoice s={props.session} />
          <button class="menu-row" data-menu="keys" onClick={() => { menu.set(false); props.openKeys(); }}>
            {props.icon("keyboard")} Keyboard shortcuts
          </button>
        </Show>
      </div>
    </div>
  );
}


/**
 * A press on a tab, and the drag it becomes. Kept out of reactive state: the pointer moves the
 * dragged tab directly, and the strip is drawn again only when the drag starts and ends.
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
  const vertical = props.vertical;
  const [dragging, setDragging] = createSignal<number | null>(null);
  const [closing, setClosing] = createSignal<ReadonlySet<number>>(new Set());
  let strip!: HTMLDivElement;
  let drag: Drag | null = null;
  /** Where each tab was laid out at the last change, by id, in px from the strip's start. */
  let laidOut = new Map<number, number>();
  /** The tab just dropped, which settles into its slot at the next change whether or not the layout changed. */
  let dropped: number | null = null;
  /** The tabs by id, in strip order: a tab's element stays the same while its tab changes. */
  const ids = createMemo(() => props.state.tabs.map((t) => t.id), undefined, { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) });
  const tabOf = (id: number): Tab | undefined => props.state.tabs.find((t) => t.id === id);
  const idsNow = () => ids().join(",");

  const translate = (px: number): string => (px === 0 ? "" : vertical ? `translateY(${String(px)}px)` : `translateX(${String(px)}px)`);
  const elements = (): HTMLElement[] => [...strip.querySelectorAll<HTMLElement>(":scope > [data-tab]")];
  const idOf = (el: HTMLElement): number => Number(el.dataset.tab);
  const along = (e: PointerEvent): number => (vertical ? e.clientY : e.clientX);
  /** How far `el` is drawn from where it is laid out: its transform now, part-way through any transition. */
  const shiftNow = (el: HTMLElement): number => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return vertical ? m.m42 : m.m41;
  };
  /** Each tab's untransformed extent, in px from the strip's start. */
  const measure = (els: HTMLElement[]): Extent[] => {
    const sr = strip.getBoundingClientRect();
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      const start = vertical ? r.top - sr.top + strip.scrollTop : r.left - sr.left + strip.scrollLeft;
      return { start: start - shiftNow(el), size: vertical ? r.height : r.width };
    });
  };

  // Whenever tabs are laid out somewhere new, each is drawn where it was and slides to where it is now (FLIP).
  createEffect(
    on([() => props.state.tabs, dragging, closing], () => {
    const els = elements();
    const extents = measure(els);
    const now = new Map(els.map((el, i) => [idOf(el), extents[i]?.start ?? 0]));
    const before = laidOut;
    laidOut = now;
    const d = drag;
    if (d !== null) {
      if (d.layout !== null && d.ids !== untrack(idsNow)) {
        drag = null;
        for (const el of els) el.style.transform = "";
        setDragging(null);
      }
      return;
    }
    const settling = dropped;
    dropped = null;
    const changed = els.some((el) => {
      const was = before.get(idOf(el));
      return was !== undefined && Math.abs(was - (now.get(idOf(el)) ?? was)) > 0.5;
    });
    if (settling === null && !changed) return;
    if (reduced()) {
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
    }),
  );

  const close = (id: number) => {
    const ms = duration(strip, "--tab-anim");
    if (ms === 0) {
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
    }, ms);
  };

  const follow = (e: PointerEvent, el: HTMLElement) => {
    const d = drag;
    if (d?.pointer !== e.pointerId || d.id !== idOf(el)) return;
    const moved = along(e) - d.press;
    const els = elements();
    if (d.layout === null) {
      if (Math.abs(moved) < DRAG_PX) return;
      d.layout = { tabs: measure(els), from: els.indexOf(el), gap: parseFloat(getComputedStyle(strip)[vertical ? "rowGap" : "columnGap"]) || 0 };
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
    const d = drag;
    if (d?.pointer !== e.pointerId) return;
    drag = null;
    if (d.layout === null) return;
    dropped = d.id;
    const target = drop ? d.slot : d.layout.from;
    const landed = props.state.tabs[target];
    // One change, so the settle measures the drop where it was drawn against the order it lands in.
    batch(() => {
      setDragging(null);
      if (target !== d.layout?.from && landed) props.move(d.id, landed.id);
    });
  };

  return (
    <div class={vertical ? "tabs-v" : "tabs-h"} role="region" aria-label="Tabs">
    <div ref={(el) => { strip = el; onCleanup(roving(el, { items: '[role="tab"]', orientation: vertical ? "vertical" : "horizontal", select: true })); }} class="tabs-strip" role="tablist" aria-orientation={vertical ? "vertical" : "horizontal"}>
      <For each={ids()}>
        {(id) => {
          const url = () => {
            const t = tabOf(id);
            return t === undefined ? NEW_TAB : urlOf(t);
          };
          const title = () => {
            const t = tabOf(id)?.title ?? "";
            return t === "" ? defaultTitle(url()) : t;
          };
          const on = () => id === props.state.active;
          return (
            <div
              role="tab"
              aria-selected={on()}
              tabIndex={on() ? 0 : -1}
              class={`btab${on() ? " on" : ""}${dragging() === id ? " dragging" : ""}${closing().has(id) ? " closing" : ""}`}
              data-tab={id}
              title={title()}
              onPointerDown={(e) => {
                if (e.button !== 0 || drag !== null) return;
                props.select(id);
                e.currentTarget.setPointerCapture(e.pointerId);
                drag = { id, pointer: e.pointerId, press: along(e), base: shiftNow(e.currentTarget), ids: idsNow(), layout: null, travel: STILL, slot: -1 };
              }}
              onPointerMove={(e) => { follow(e, e.currentTarget); }}
              onPointerUp={(e) => { finish(e, true); }}
              onPointerCancel={(e) => { finish(e, false); }}
              onLostPointerCapture={(e) => { finish(e, false); }}
              onClick={() => { props.select(id); }}
              onKeyDown={(e) => {
                if (e.key === "Delete") {
                  e.preventDefault();
                  close(id);
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  close(id);
                }
              }}
            >
              <Favicon url={url()} />
              <span class="btab-title">{title()}</span>
              <span
                class="btab-close"
                title="Close tab (Delete)"
                aria-hidden="true"
                onPointerDown={(e) => { e.stopPropagation(); }}
                onClick={(e) => {
                  e.stopPropagation();
                  close(id);
                }}
              >
                ✕
              </span>
            </div>
          );
        }}
      </For>
    </div>
      <button class="btab-new" title="New tab (Ctrl+T)" aria-label="New tab" onClick={() => { props.add(); }}>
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

export function Browser(props: { devices: Devices; session: Session; commands: Commands; state: BrowserState; setState: (s: BrowserState) => void; onPersona: (id: string) => void; onDevice: (name: string) => void; inspector: (scope: string) => JSX.Element }) {
  const [vertical, setVertical] = createSignal((() => {
    try {
      return localStorage.getItem("tabs") === "vertical";
    } catch {
      return false;
    }
  })());
  const [inspect, setInspect] = createSignal(false);
  const [editingTheme, setEditingTheme] = createSignal(false);
  const [editingLayout, setEditingLayout] = createSignal(false);
  const [focusKey, setFocusKey] = createSignal(0);
  const prefs = createPrefs(() => props.session);
  const order = createMemo(() => (prefs().icons ?? []).join(" "));
  const icons = createMemo(() => makeIcon(decodeOrder(order() === "" ? null : order().split(" "))));
  const icon: IconFn = (meaning, label) => icons()(meaning, label);
  const iconElement = createMemo(() => makeIconElement(decodeOrder(order() === "" ? null : order().split(" "))));
  let viewport: HTMLDivElement | undefined;
  /** How many times each tab has been reloaded, by id: part of its page's key, so a reload draws the page afresh. */
  const [reloads, setReloads] = createSignal<Readonly<Record<number, number>>>({});
  /** Where a reloaded page was scrolled, put back as its content grows enough to allow it. */
  let restore: { top: number; left: number } | null = null;
  const active = () => props.state.tabs.find((t) => t.id === props.state.active) ?? props.state.tabs[0];
  const url = createMemo(() => {
    const a = active();
    return a ? urlOf(a) : NEW_TAB;
  });
  const route = createMemo(() => parseUrl(url()));
  const site = createMemo(() => siteOf(route()));
  const reloaded = () => {
    const a = active();
    return String(a ? (reloads()[a.id] ?? 0) : 0);
  };
  // The page is kept across navigation (its frame and held answers stay, so no frame shows neither page); a reload makes it anew.
  const viewKey = createMemo(() => `${props.session.device}:${props.session.as}:${reloaded()}`);
  const pageKey = createMemo(() => `${viewKey()}:${url()}`);
  createEffect(on(url, () => { setEditingLayout(false); }, { defer: true }));
  const shell: PageShell = {
    get here() {
      return { beings: props.devices.devices.find((d) => d.device === props.session.device)?.beings ?? [], switchTo: props.onPersona };
    },
    get icon() {
      return icons();
    },
    get iconElement() {
      return iconElement();
    },
    get editingTheme() {
      return editingTheme();
    },
    onThemeClose: () => { setEditingTheme(false); },
    get editingLayout() {
      return editingLayout();
    },
    onLayoutClose: () => { setEditingLayout(false); },
  };
  // A new address starts at the top, as a loaded page would.
  createComputed(on(url, () => { viewport?.scrollTo(0, 0); }));

  createEffect(
    on(pageKey, () => {
      const to = restore;
      restore = null;
      const v = viewport;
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
      onCleanup(stop);
    }),
  );

  /** The navigation whose first reads have all answered or been stopped; the page is loading until it is the current one. */
  const [settled, setSettled] = createSignal<Navigation | null>(null);
  const nav = createMemo(() => {
    pageKey();
    const n: Navigation = navigation(() => { setSettled(() => n); });
    onCleanup(() => { n.stop(); });
    return n;
  });
  const loading = () => settled() !== nav();
  /** The current navigation's first reads, whichever navigation that is when a read starts. */
  const reads: FirstReads = { read: (start) => untrack(nav).reads.read(start) };

  // Each change applies to the state the last one made, not the one last drawn, so two in one tick (a step back, then a title from the page) don't undo each other.
  let now = untrack(() => props.state);
  createComputed(() => {
    now = props.state;
  });
  const update = (fn: (s: BrowserState) => BrowserState) => {
    now = fn(now);
    props.setState(now);
  };
  /** Moves the page to what `fn` makes of the browser, as a view transition: `fn` is applied to the state as it is when the transition runs. */
  const moveTo = (fn: (s: BrowserState) => BrowserState, how: Move) => {
    transition(() => { now = fn(now); props.setState(now); }, how, document.querySelector(".browser-page"), () => document.querySelector(".viewport"));
  };
  /** How the next change of the active tab's position is written to the real history (real-history.ts has the rule). */
  let intent: "push" | "replace" = "replace";
  const navigate = (raw: string, opts?: GoOptions) => {
    const to = redirected(raw);
    if (opts?.background !== true) intent = opts?.replace === true ? "replace" : "push";
    const here = now.tabs.find((t) => t.id === now.active);
    const how: Move = opts?.newTab === true || here === undefined || siteOf(parseUrl(to))?.host !== siteOf(parseUrl(urlOf(here)))?.host ? "site" : "forward";
    const apply = (s: BrowserState): BrowserState => {
      const visits = opts?.replace === true ? s.visits : [...s.visits, { url: to, title: defaultTitle(to), at: Date.now() }].slice(-200);
      if (opts?.newTab === true) return { ...openTab(s, to, opts.background === true), visits };
      if (opts?.replace === true) return putInActive(s, to);
      return { ...s, visits, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, history: [...t.history.slice(0, t.index + 1), to], index: t.index + 1, title: "" } : t)) };
    };
    // Moving between the sites' pages is a transition; the node's own pages (account, settings) are forms, drawn at once.
    const app = parseUrl(to).app;
    if (opts?.background === true || app === "account" || app === "node") update(apply);
    else moveTo(apply, how);
  };
  setNavigator(navigate);

  const real = realHistory(window);
  /** The tab, position and address last written to the real history, so a position is written once. */
  let written = "";
  createEffect(() => {
    const a = active();
    if (!a) return;
    const at = { tab: a.id, index: a.index };
    const address = url();
    const key = `${String(at.tab)}:${String(at.index)}:${address}`;
    const how = intent;
    intent = "replace";
    if (written === key) return;
    written = key;
    real.write(at, realPath(address), how);
  });
  onCleanup(
    real.traversed((e) => {
      const address = addressOf(new URL(location.href)) ?? NEW_TAB;
      const r = traverse(now, e, address, (b, a) => openTab(b, a, false), putInActive);
      const at = r.state.tabs.find((t) => t.id === r.state.active);
      if (!r.rewrite && at) written = `${String(at.id)}:${String(at.index)}:${at.history[at.index] ?? NEW_TAB}`;
      intent = "replace";
      now = r.state;
      props.setState(r.state);
    }),
  );
  createEffect(() => {
    const a = active();
    document.title = a ? a.title || defaultTitle(url()) : "antisocial";
  });

  const select = (id: number) => { update((s) => ({ ...s, active: id })); };
  /** Draws the current tab's page afresh, its loads made again; `hard` fetches its images again past the HTTP cache first. */
  const reloadPage = async (hard: boolean) => {
    const a = active();
    if (!a) return;
    const v = viewport;
    restore = v ? { top: v.scrollTop, left: v.scrollLeft } : null;
    if (hard && v) await Promise.allSettled(imagesIn(v).map((src) => fetch(src, { cache: "reload" })));
    setReloads((r) => ({ ...r, [a.id]: (r[a.id] ?? 0) + 1 }));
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
    const a = active();
    if (!a) return;
    const to = a.index + by;
    if (to < 0 || to >= a.history.length) return;
    const n = real.neighbour(by < 0 ? -1 : 1);
    if (Math.abs(by) === 1 && n?.tab === a.id && n.index === to) {
      real.go(by);
      return;
    }
    moveTo((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, index: to, title: "" } : t)) }), by < 0 ? "back" : "forward");
  };
  const setTitle = (title: string) => {
    const a = untrack(active);
    if (!a || a.title === title) return;
    update((s) => ({ ...s, tabs: s.tabs.map((t) => (t.id === a.id ? { ...t, title } : t)) }));
  };

  const cycle = (by: number) => {
    const s = now;
    const i = s.tabs.findIndex((t) => t.id === s.active);
    const n = s.tabs.length;
    const next = s.tabs[(i + by + n) % n];
    if (next) select(next.id);
  };
  const shiftTab = (by: number) => {
    const s = now;
    const i = s.tabs.findIndex((t) => t.id === s.active);
    const neighbour = s.tabs[i + by];
    if (neighbour) move(s.active, neighbour.id);
  };
  const { provide } = props.commands;
  useCommand(provide, "tab.new", add);
  useCommand(provide, "tab.close", () => { close(now.active); });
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
  useCommands(provide, APP_SITES.map(([id, s]) => [id, () => { navigate(s, { newTab: true }); }]));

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
    const otherSite = siteOf(parseUrl(to))?.host !== site()?.host;
    navigate(to, background || otherSite ? { newTab: true, background } : undefined);
  };

  const scope = () => {
    const r = route();
    const as = props.session.as;
    return r.app === "post" || r.app === "profile" ? r.id : r.app === "chat" ? (r.channel ?? r.server ?? as) : r.app === "forum" ? (r.post ?? r.forum ?? as) : r.app === "notes" && r.page !== null && r.page !== "graph" ? r.page : as;
  };

  const toolbar = () => (
    <nav class="toolbar" aria-label="Browser">
      <button class="nav-btn" title="Back (Alt+←)" disabled={(active()?.index ?? 0) === 0} onClick={() => { step(-1); }}>
        {icon("back")}
      </button>
      <button class="nav-btn" title="Forward (Alt+→)" disabled={(() => { const a = active(); return !a || a.index >= a.history.length - 1; })()} onClick={() => { step(1); }}>
        {icon("forward")}
      </button>
      <Show
        when={loading()}
        fallback={
          <button class="nav-btn" title="Reload (F5)" data-nav="reload" onClick={(e) => { void reloadPage(e.shiftKey); }}>
            {icon("reload", "Reload")}
          </button>
        }
      >
        <button class="nav-btn" title="Stop loading this page" data-nav="stop" onClick={() => { nav().stop(); }}>
          {icon("close", "Stop")}
        </button>
      </Show>
      <AddressBar
        url={url()}
        icon={icons()}
        state={props.state}
        go={(to) => { navigate(to); }}
        switchTo={select}
        focusKey={focusKey()}
        lock={
          <Show when={site()} keyed fallback={<span class="omni-lock">{icon("search")}</span>}>
            {(s) => <SiteInfo site={s} s={props.session} devices={props.devices} commands={props.commands} open={(to) => { navigate(to); }} style={() => <button type="button" class="site-info-action" data-info="arrange" onClick={() => { setEditingLayout(true); }}>Arrange this page for yourself…</button>} />}
          </Show>
        }
      />
      <ProfileButton devices={props.devices} session={props.session} icon={icons()} openKeys={() => { props.commands.run("settings.keys"); }} openAccount={() => { navigate(nodeSite().home, { newTab: true }); }} editTheme={() => { setEditingTheme(true); }} onPersona={props.onPersona} onDevice={props.onDevice} inspect={inspect()} onInspect={setInspect} vertical={vertical()} onVertical={(v) => {
        setVertical(v);
        try {
          localStorage.setItem("tabs", v ? "vertical" : "horizontal");
        } catch {
          // a per-viewer preference; nothing depends on it being kept
        }
      }} />
    </nav>
  );
  const tabs = () => <Tabs state={props.state} vertical={vertical()} select={select} close={close} add={add} move={move} />;

  return (
    <div class={vertical() ? "browser vertical" : "browser"}>
      <Show when={!vertical()}>
        {tabs()}
        {toolbar()}
      </Show>
      <div class="browser-body">
        <Show when={vertical()}>{tabs()}</Show>
        <div class="browser-main">
          <Show when={vertical()}>{toolbar()}</Show>
          <div class="browser-page">
            <Show when={viewKey()} keyed>
              <div ref={viewport} class="viewport" onClick={onPageClick} onAuxClick={onPageClick}>
                <FirstReadsContext.Provider value={reads}>
                  <TitleContext.Provider value={setTitle}>
                    <Page s={props.session} commands={props.commands} route={route()} url={url()} open={navigate} shell={shell} />
                  </TitleContext.Provider>
                </FirstReadsContext.Provider>
              </div>
            </Show>
            <Show when={inspect()}>{props.inspector(scope())}</Show>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Puts a group of radios back to what's saved: a choice is shown chosen once it has been saved, as the node holds it. */
function showSaved(radio: HTMLInputElement, saved: (r: HTMLInputElement) => boolean): void {
  for (const r of radio.closest("fieldset")?.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${radio.name}"]`) ?? []) r.checked = saved(r);
}

/** The viewer's client theme: one of the built-in ones, or their own as they last wrote it. `chosen` is told once a choice is saved. */
function ThemeChoice(props: { s: Session; chosen: () => void }) {
  const prefs = createPrefs(() => props.s);
  const saving = useFailure();
  const current = () => THEMES.find((t) => t.css === prefs().theme);
  return (
    <Show when={prefs().ready}>
      <fieldset class="menu-themes">
        <legend class="menu-label">Theme</legend>
        <For each={THEMES}>
          {(t) => (
            <label class="menu-row">
              <input
                type="radio"
                name="theme"
                data-theme={t.name}
                checked={current()?.name === t.name}
                onChange={(e) => {
                  showSaved(e.currentTarget, (r) => r.dataset.theme === current()?.name || (current() === undefined && r.dataset.theme === undefined));
                  void saving.attempt(setPref(props.s, prefs().id, "theme", t.css)).then((o) => { if (o.ok) props.chosen(); });
                }}
              />{" "}
              {t.name}
            </label>
          )}
        </For>
        <Show when={current() === undefined}>
          <label class="menu-row">
            <input type="radio" name="theme" checked disabled /> Your own
          </label>
        </Show>
        <Failed reason={saving.failed()} />
      </fieldset>
    </Show>
  );
}

/** The viewer's icon sets in fallback order: an icon the first set lacks comes from the next one listed. */
function IconChoice(props: { s: Session; icon: IconFn }) {
  const prefs = createPrefs(() => props.s);
  const saving = useFailure();
  const order = createMemo(() => decodeOrder(prefs().icons), undefined, { equals: (a, b) => a.join(" ") === b.join(" ") });
  const save = (next: readonly SetName[]) => void saving.attempt(setPref(props.s, prefs().id, "icons", [...next]));
  const move = (i: number, by: number) => {
    const next = [...order()];
    const [set] = next.splice(i, 1);
    if (set === undefined) return;
    next.splice(i + by, 0, set);
    save(next);
  };
  const off = () => SETS.filter((s) => !order().includes(s.name));
  return (
    <Show when={prefs().ready}>
      <fieldset class="menu-icons">
        <legend class="menu-label">Icons, in fallback order</legend>
        <ol class="menu-icons-order">
          <For each={order()}>
            {(name, i) => {
              const label = SETS.find((s) => s.name === name)?.label ?? name;
              return (
                <li class="menu-row" data-icon-set={name}>
                  <span class="menu-icons-name">{label}</span>
                  <button type="button" class="menu-icons-move" disabled={i() === 0} onClick={() => { move(i(), -1); }}>
                    {props.icon("chevron-up", `Move ${label} up`)}
                  </button>
                  <button type="button" class="menu-icons-move" disabled={i() === order().length - 1} onClick={() => { move(i(), 1); }}>
                    {props.icon("chevron-down", `Move ${label} down`)}
                  </button>
                  <button type="button" class="menu-icons-drop" disabled={order().length === 1} onClick={() => { save(order().filter((n) => n !== name)); }}>
                    {props.icon("close", `Don't use ${label}`)}
                  </button>
                </li>
              );
            }}
          </For>
        </ol>
        <For each={off()}>
          {(s) => (
            <button type="button" class="menu-row" data-icon-set-add={s.name} onClick={() => { save([...order(), s.name]); }}>
              {props.icon("add")} Use {s.label} last
            </button>
          )}
        </For>
        <Failed reason={saving.failed()} />
      </fieldset>
    </Show>
  );
}

const MOTION_LABELS: Record<MotionSetting, string> = { system: "As the system says", reduced: "Reduced", full: "Full" };

/** How much the page moves for this viewer: as their system asks, reduced, or full. */
function MotionChoice(props: { s: Session }) {
  const prefs = createPrefs(() => props.s);
  const saving = useFailure();
  return (
    <Show when={prefs().ready}>
      <fieldset class="menu-themes">
        <legend class="menu-label">Motion</legend>
        <For each={MOTION_SETTINGS}>
          {(m) => (
            <label class="menu-row">
              <input
                type="radio"
                name="motion"
                data-motion-setting={m}
                checked={prefs().motion === m}
                onChange={(e) => {
                  showSaved(e.currentTarget, (r) => r.dataset.motionSetting === prefs().motion);
                  void saving.attempt(setPref(props.s, prefs().id, "motion", m));
                }}
              />{" "}
              {MOTION_LABELS[m]}
            </label>
          )}
        </For>
        <Failed reason={saving.failed()} />
      </fieldset>
    </Show>
  );
}
