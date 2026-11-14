/**
 * Every view has a URL, and every app is a site at its own made-up domain. URLs are parsed here once
 * into routes; nothing else looks at a URL's text.
 */

export type Route =
  | { app: "home" }
  | { app: "post"; id: string }
  | { app: "profile"; id: string }
  | { app: "chat"; server: string | null; channel: string | null }
  | { app: "forum"; forum: string | null; post: string | null }
  | { app: "photos" }
  | { app: "notes"; page: string | null }
  | { app: "newtab" }
  | { app: "keys" }
  | { app: "unknown"; url: string };

export interface Site {
  host: string;
  name: string;
  /** Favicon: a glyph on a colour. */
  glyph: string;
  hue: number;
  home: string;
  /** The site's own settings page, if it has one. */
  settings?: string;
}

export const SITES: Site[] = [
  { host: "murmur.social", name: "murmur", glyph: "◖", hue: 200, home: "https://murmur.social/" },
  { host: "porch.chat", name: "porch", glyph: "☷", hue: 265, home: "https://porch.chat/" },
  { host: "thicket.forum", name: "thicket", glyph: "▲", hue: 18, home: "https://thicket.forum/" },
  { host: "glimpse.photos", name: "glimpse", glyph: "◉", hue: 330, home: "https://glimpse.photos/" },
  { host: "loam.notes", name: "loam", glyph: "✎", hue: 140, home: "https://loam.notes/" },
];

export const NEW_TAB = "about:newtab";
export const KEYS_PAGE = "about:keys";

const seg = (s: string) => encodeURIComponent(s);

export function siteOf(route: Route): Site | null {
  const host = { home: "murmur.social", post: "murmur.social", profile: "murmur.social", chat: "porch.chat", forum: "thicket.forum", photos: "glimpse.photos", notes: "loam.notes", newtab: null, keys: null, unknown: null }[route.app];
  return SITES.find((s) => s.host === host) ?? null;
}

export function toUrl(r: Route): string {
  switch (r.app) {
    case "home":
      return "https://murmur.social/";
    case "post":
      return `https://murmur.social/post/${seg(r.id)}`;
    case "profile":
      return `https://murmur.social/@${seg(r.id)}`;
    case "chat":
      if (r.server === null) return r.channel === null ? "https://porch.chat/" : `https://porch.chat/dm/${seg(r.channel)}`;
      return r.channel === null ? `https://porch.chat/${seg(r.server)}` : `https://porch.chat/${seg(r.server)}/${seg(r.channel)}`;
    case "forum":
      return r.forum === null ? "https://thicket.forum/" : r.post === null ? `https://thicket.forum/c/${seg(r.forum)}` : `https://thicket.forum/c/${seg(r.forum)}/${seg(r.post)}`;
    case "photos":
      return "https://glimpse.photos/";
    case "notes":
      return r.page === null ? "https://loam.notes/" : `https://loam.notes/${seg(r.page)}`;
    case "newtab":
      return NEW_TAB;
    case "keys":
      return KEYS_PAGE;
    case "unknown":
      return r.url;
  }
}

/** What the address bar would load for what was typed: a URL, a bare host, or a site's name. */
export function resolveTyped(typed: string): string {
  const t = typed.trim();
  if (t === "" || t === NEW_TAB) return NEW_TAB;
  if (t === KEYS_PAGE) return KEYS_PAGE;
  if (/^https?:\/\//.test(t)) return t;
  const bySite = SITES.find((s) => s.name === t.toLowerCase() || s.host === t.toLowerCase().replace(/\/$/, ""));
  if (bySite) return bySite.home;
  return `https://${t}`;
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
  const [a, b, c] = parts;
  switch (u.host) {
    case "murmur.social":
      if (a === undefined) return { app: "home" };
      if (a === "post" && b !== undefined) return { app: "post", id: b };
      if (a.startsWith("@")) return { app: "profile", id: a.slice(1) };
      break;
    case "porch.chat":
      if (a === undefined) return { app: "chat", server: null, channel: null };
      if (a === "dm") return { app: "chat", server: null, channel: b ?? null };
      return { app: "chat", server: a, channel: b ?? null };
    case "thicket.forum":
      if (a === undefined) return { app: "forum", forum: null, post: null };
      if (a === "c" && b !== undefined) return { app: "forum", forum: b, post: c ?? null };
      break;
    case "glimpse.photos":
      return { app: "photos" };
    case "loam.notes":
      return { app: "notes", page: a ?? null };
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
      return toUrl({ app: "photos" });
    case "notes":
      return toUrl({ app: "notes", page: a ?? null });
    default:
      return NEW_TAB;
  }
}

type Go = (url: string, opts?: { newTab?: boolean; background?: boolean }) => void;
let goImpl: Go = () => undefined;

/** Navigate the current tab (or open a tab) to `url`, as a link click would. */
export function go(url: string, opts?: { newTab?: boolean; background?: boolean }): void {
  goImpl(url, opts);
}

export function setNavigator(fn: Go): void {
  goImpl = fn;
}
