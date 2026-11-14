/**
 * Every view has a URL, and every app is a site at its own made-up domain. URLs are parsed here once
 * into routes; nothing else looks at a URL's text, except public/real-paths.ts, which places an
 * address on the node's real URLs.
 */
import type { SiteMark } from "./logos.tsx";
import { realPathOn } from "./real-paths.ts";

export { addressOf } from "./real-paths.ts";

export type Route =
  | { app: "home" }
  | { app: "post"; id: string }
  | { app: "profile"; id: string }
  /** One of Quipline's own pages: Explore, Notifications, Messages (with a conversation), Bookmarks, Lists (with a list), Settings. */
  | { app: "quipline"; page: "explore" | "notifications" | "messages" | "bookmarks" | "lists" | "settings"; sub: string | null }
  | { app: "chat"; server: string | null; channel: string | null }
  | { app: "forum"; forum: string | null; post: string | null }
  /** Photoloop's home, a person's profile there (`who`), or the viewer's settings. */
  | { app: "photos"; who: string | null; page?: "settings" }
  | { app: "notes"; page: string | null }
  | { app: "search"; q: string | null; tab: string | null }
  | { app: "newtab" }
  | { app: "keys" }
  /** The node's own account pages, at its real origin: your account, a sign-in link's landing, and the node's settings. */
  | { app: "account"; page: "account" | "magic" }
  | { app: "node"; section: NodeSection }
  | { app: "unknown"; url: string };

export interface Site {
  host: string;
  name: string;
  /** The site's mark, its favicon and logo. */
  mark: SiteMark;
  home: string;
  /** The site's own settings page, if it has one. */
  settings?: string;
}

export const SITES: Site[] = [
  { host: "quipline.social", name: "Quipline", mark: "quipline", home: "https://quipline.social/" },
  { host: "roomful.chat", name: "Roomful", mark: "roomful", home: "https://roomful.chat/" },
  { host: "threadhouse.forum", name: "Threadhouse", mark: "threadhouse", home: "https://threadhouse.forum/" },
  { host: "photoloop.pics", name: "Photoloop", mark: "photoloop", home: "https://photoloop.pics/" },
  { host: "jotter.notes", name: "Jotter", mark: "jotter", home: "https://jotter.notes/" },
  { host: "rummage.search", name: "Rummage", mark: "rummage", home: "https://rummage.search/" },
];

/** The sites' domains before Round 13, each to the domain that replaced it. */
const MOVED: Readonly<Record<string, string>> = {
  "murmur.social": "quipline.social",
  "porch.chat": "roomful.chat",
  "thicket.forum": "threadhouse.forum",
  "glimpse.photos": "photoloop.pics",
  "loam.notes": "jotter.notes",
};

/** Where a URL on a moved domain now lives (same path), or the URL itself, as a permanent redirect would answer. */
export function redirected(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const to = MOVED[u.host];
  if (to === undefined) return url;
  u.host = to;
  return u.toString();
}

export const NEW_TAB = "about:newtab";
export const KEYS_PAGE = "about:keys";

const seg = (s: string) => encodeURIComponent(s);

export function siteOf(route: Route): Site | null {
  if (route.app === "account" || route.app === "node") return nodeSite();
  const host = { home: "quipline.social", post: "quipline.social", profile: "quipline.social", quipline: "quipline.social", chat: "roomful.chat", forum: "threadhouse.forum", photos: "photoloop.pics", notes: "jotter.notes", search: "rummage.search", newtab: null, keys: null, unknown: null }[route.app];
  return SITES.find((s) => s.host === host) ?? null;
}

export function toUrl(r: Route): string {
  switch (r.app) {
    case "home":
      return "https://quipline.social/";
    case "post":
      return `https://quipline.social/post/${seg(r.id)}`;
    case "profile":
      return `https://quipline.social/@${seg(r.id)}`;
    case "quipline":
      return r.page === "bookmarks" || r.page === "lists" ? `https://quipline.social/i/${r.page}${r.sub === null ? "" : `/${seg(r.sub)}`}` : `https://quipline.social/${r.page}${r.sub === null ? "" : `/${seg(r.sub)}`}`;
    case "chat":
      if (r.server === null) return r.channel === null ? "https://roomful.chat/channels/@me" : `https://roomful.chat/channels/@me/${seg(r.channel)}`;
      return r.channel === null ? `https://roomful.chat/channels/${seg(r.server)}` : `https://roomful.chat/channels/${seg(r.server)}/${seg(r.channel)}`;
    case "forum":
      return r.forum === null ? "https://threadhouse.forum/" : r.post === null ? `https://threadhouse.forum/c/${seg(r.forum)}` : `https://threadhouse.forum/c/${seg(r.forum)}/${seg(r.post)}`;
    case "photos":
      return r.page === "settings" ? "https://photoloop.pics/accounts/settings/" : r.who === null ? "https://photoloop.pics/" : `https://photoloop.pics/${seg(r.who)}/`;
    case "notes":
      return r.page === null ? "https://jotter.notes/" : `https://jotter.notes/${seg(r.page)}`;
    case "search":
      return r.q === null ? "https://rummage.search/" : `https://rummage.search/search?${new URLSearchParams(r.tab === null ? { q: r.q } : { q: r.q, tab: r.tab }).toString()}`;
    case "newtab":
      return NEW_TAB;
    case "keys":
      return KEYS_PAGE;
    case "account":
      return `${nodeOrigin()}/account${r.page === "magic" ? "/magic" : ""}`;
    case "node":
      return `${nodeOrigin()}/account/node${r.section === "general" ? "" : `/${r.section}`}`;
    case "unknown":
      return r.url;
  }
}

/** What the address bar would load for what was typed: a URL, a bare host, a site's name, or else a search on Rummage. */
export function resolveTyped(typed: string): string {
  const t = typed.trim();
  if (t === "" || t === NEW_TAB) return NEW_TAB;
  if (t === KEYS_PAGE) return KEYS_PAGE;
  const href = (u: string) => (URL.canParse(u) ? new URL(u).href : u);
  if (/^https?:\/\//.test(t)) return href(t);
  const bySite = SITES.find((s) => s.name.toLowerCase() === t.toLowerCase() || s.host === t.toLowerCase().replace(/\/$/, ""));
  if (bySite) return bySite.home;
  const moved = Object.keys(MOVED).find((h) => h === t.toLowerCase() || h.split(".")[0] === t.toLowerCase());
  if (moved !== undefined) return redirected(`https://${moved}/`);
  return looksLikeAddress(t) ? href(`https://${t}`) : toUrl({ app: "search", q: t, tab: null });
}

/** A host, with or without a path: no spaces, and a dot or a port. Anything else typed is a search. */
function looksLikeAddress(t: string): boolean {
  return !/\s/.test(t) && (/^[^/]+\.[a-z0-9-]{2,}(\/|:|$)/i.test(t) || /^localhost(:\d+)?(\/|$)/.test(t));
}

export function parseUrl(url: string): Route {
  if (url === NEW_TAB) return { app: "newtab" };
  if (url === KEYS_PAGE) return { app: "keys" };
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { app: "unknown", url };
  }
  const parts = u.pathname.split("/").filter((p) => p !== "").map(decodeURIComponent);
  if (u.origin === nodeOrigin()) {
    const [x, y, z] = parts;
    if (x === "account" && y === undefined) return { app: "account", page: "account" };
    if (x === "account" && y === "magic" && z === undefined) return { app: "account", page: "magic" };
    if (x === "account" && y === "node") {
      const section = z ?? "general";
      if ((NODE_SECTIONS as readonly string[]).includes(section)) return { app: "node", section: section as NodeSection };
    }
    return { app: "unknown", url };
  }
  const [a, b, c] = parts;
  switch (u.host) {
    case "quipline.social":
      if (a === undefined) return { app: "home" };
      if (a === "post" && b !== undefined) return { app: "post", id: b };
      if (a.startsWith("@")) return { app: "profile", id: a.slice(1) };
      if (a === "explore" || a === "notifications" || a === "settings") return { app: "quipline", page: a, sub: null };
      if (a === "messages") return { app: "quipline", page: "messages", sub: b ?? null };
      if (a === "i" && b === "bookmarks") return { app: "quipline", page: "bookmarks", sub: null };
      if (a === "i" && b === "lists") return { app: "quipline", page: "lists", sub: c ?? null };
      break;
    case "roomful.chat":
      if (a === undefined) return { app: "chat", server: null, channel: null };
      if (a === "channels") return b === undefined || b === "@me" ? { app: "chat", server: null, channel: c ?? null } : { app: "chat", server: b, channel: c ?? null };
      // Addresses from before Round 13: /dm/<chat> and /<server>/<channel>.
      if (a === "dm") return { app: "chat", server: null, channel: b ?? null };
      return { app: "chat", server: a, channel: b ?? null };
    case "threadhouse.forum":
      if (a === undefined) return { app: "forum", forum: null, post: null };
      if (a === "c" && b !== undefined) return { app: "forum", forum: b, post: c ?? null };
      break;
    case "photoloop.pics":
      if (a === "accounts" && b === "settings") return { app: "photos", who: null, page: "settings" };
      return { app: "photos", who: a ?? null };
    case "jotter.notes":
      return { app: "notes", page: a ?? null };
    case "rummage.search":
      if (a === "search") return { app: "search", q: u.searchParams.get("q") ?? "", tab: u.searchParams.get("tab") };
      if (a === undefined) return { app: "search", q: null, tab: null };
      break;
    default:
      break;
  }
  return { app: "unknown", url };
}

/** A link to a view, by the same names the apps already use. */
export function href(view: string, ...parts: string[]): string {
  const [a, b] = parts;
  switch (view) {
    case "home":
      return toUrl({ app: "home" });
    case "post":
      return toUrl({ app: "post", id: a ?? "" });
    case "profile":
      return toUrl({ app: "profile", id: a ?? "" });
    case "chat":
      return toUrl(a === "dm" || a === undefined ? { app: "chat", server: null, channel: b ?? null } : { app: "chat", server: a, channel: b ?? null });
    case "forum":
      return toUrl({ app: "forum", forum: a ?? null, post: b ?? null });
    case "photos":
      return toUrl({ app: "photos", who: null });
    case "notes":
      return toUrl({ app: "notes", page: a ?? null });
    default:
      return NEW_TAB;
  }
}

/** `replace`: the tab's current position becomes `url`, as `location.replace` does, adding no history. */
export interface GoOptions {
  newTab?: boolean;
  background?: boolean;
  replace?: boolean;
}

type Go = (url: string, opts?: GoOptions) => void;
let goImpl: Go = () => undefined;

/** Navigate the current tab (or open a tab) to `url`, as a link click would. */
export function go(url: string, opts?: GoOptions): void {
  goImpl(url, opts);
}

export function setNavigator(fn: Go): void {
  goImpl = fn;
}

export const NODE_SECTIONS = ["general", "signups", "members", "invites", "email", "sign-in", "apps"] as const;
export type NodeSection = (typeof NODE_SECTIONS)[number];

/** The node this UI is served by: its own pages have its real origin as their address. */
export function nodeOrigin(): string {
  return typeof location === "undefined" ? "http://localhost" : location.origin;
}

export function nodeSite(): Site {
  const host = new URL(nodeOrigin()).host;
  return { host, name: "this node", mark: "node", home: `${nodeOrigin()}/account`, settings: `${nodeOrigin()}/account` };
}

/** The real URL a tab's address is reached at on this node, so it can be shared, bookmarked and reloaded. */
export function realPath(address: string): string {
  return realPathOn(nodeOrigin(), address);
}
