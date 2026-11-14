/**
 * How the shell's addresses are laid out on the node's real URLs, and which real paths are the
 * shell's. The server, the service worker and the shell all apply this one module, so a URL the
 * shell writes is one the server and the worker answer with the shell. It imports nothing: the
 * service worker is bundled with it.
 *
 * A real path is one of:
 * - `/`: the shell's own start, standing for no address;
 * - `/http/<authority><path>?q#f` or `/https/…`: a web address, `http(s)://<authority><path>?q#f`;
 * - `/<address>`, escaped as a path segment with its first `:` kept (`/about:keys`): any other
 *   address. One without a `:` past its first character is written with a `:` in front, so this
 *   form's first segment always has a `:`;
 * - an account page (`isAccountPage`): the node's own page at that path.
 * No node route's first segment is `http`, `https` or has a `:`, so these never meet the node's
 * routes, whatever an address's host is called.
 */

const WEB = ["http", "https"];

/** The account pages' paths, which the shell draws as the node's account site. */
export function isAccountPage(path: string): boolean {
  return path === "/account" || path === "/account/magic" || path === "/account/node" || path.startsWith("/account/node/");
}

/** Invite and magic-link tokens arrive in the account pages' fragments; none of them may be framed. */
export const ACCOUNT_PAGE_HEADERS: Readonly<Record<string, string>> = { "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'", "referrer-policy": "no-referrer" };

/** The authority of a URL with a host, userinfo included, as its `href` has it. */
function authorityOf(u: URL): string {
  return `${u.username}${u.password === "" ? "" : `:${u.password}`}${u.username === "" && u.password === "" ? "" : "@"}${u.host}`;
}

/** A URL's path, query and fragment as its `href` has them: unlike `search` and `hash`, an empty `?` or `#` is kept. */
function tailOf(u: URL): string {
  return u.href.slice(`${u.protocol}//${authorityOf(u)}`.length);
}

type Parsed = { kind: "start" } | { kind: "account" } | { kind: "address"; address: string };

/** What a real URL's path (as `URL.pathname` gives it), followed by `after` (its query and fragment), stands for; null for a path that isn't the shell's. */
function parse(path: string, after: string): Parsed | null {
  if (path === "/") return { kind: "start" };
  if (isAccountPage(path)) return { kind: "account" };
  const first = path.slice(1).split("/")[0] ?? "";
  if (WEB.includes(first)) {
    const rest = path.slice(first.length + 2);
    const slash = rest.indexOf("/");
    const authority = slash < 0 ? rest : rest.slice(0, slash);
    if (authority === "") return null;
    const address = `${first}://${authority}${slash < 0 ? "/" : rest.slice(slash)}${after}`;
    return URL.canParse(address) ? { kind: "address", address } : null;
  }
  if (!first.includes(":")) return null;
  let text: string;
  try {
    text = decodeURIComponent(path.slice(1));
  } catch {
    return null;
  }
  return { kind: "address", address: `${text.startsWith(":") ? text.slice(1) : text}${after}` };
}

/** Whether the node answers this real path with the shell. */
export function isShellPath(path: string): boolean {
  return parse(path, "") !== null;
}

/** The real path, with query and fragment, of a tab's address on the node at `origin`. */
export function realPathOn(origin: string, address: string): string {
  const u = URL.canParse(address) ? new URL(address) : null;
  const scheme = u?.protocol.slice(0, -1) ?? "";
  if (u !== null && u.href === address && WEB.includes(scheme)) {
    const rest = tailOf(u);
    if (address === `${origin}${rest}` && isAccountPage(u.pathname)) return rest;
    const authority = authorityOf(u);
    if (authority !== "." && authority !== "..") return `/${scheme}/${authority}${rest === "/" ? "" : rest}`;
  }
  const colon = address.indexOf(":");
  return `/${encodeURIComponent(colon > 0 ? address : `:${address}`).replace("%3A", ":")}`;
}

/** The address a real URL on the node stands for; null for none (the shell's own start, or a path that isn't the shell's). */
export function addressOf(real: URL): string | null {
  const tail = tailOf(real);
  const p = parse(real.pathname, tail.slice(real.pathname.length));
  if (p === null || p.kind === "start") return null;
  return p.kind === "account" ? `${real.origin}${tail}` : p.address;
}
