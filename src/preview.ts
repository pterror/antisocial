/**
 * Link previews, made at the node's edge: on a reader's request the node fetches a page and reads its
 * title, description, site name and image from its OpenGraph and Twitter card tags (falling back to
 * `<title>` and the description meta), and fetches that image for the reader, so the reader's
 * browser never contacts the linked site. This is the only place the node calls out (FEATURES EDGE).
 *
 * Safety: only http(s) on their usual ports; every hop (redirects included, at most `MAX_HOPS`) is
 * resolved and refused if any address it resolves to is loopback, private, link-local or otherwise
 * not public, unless the node allows private addresses (`allowPrivate`, for a local test server).
 * A node may preview only some hosts (`hosts`), refusing every other before anything is resolved.
 * A page is read up to `MAX_PAGE` bytes and an image up to `MAX_IMAGE`, within `TIMEOUT_MS` each.
 * Answers (failures included) are kept for `KEEP_MS`, at most `KEPT` of them.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface Preview {
  url: string;
  title: string;
  description: string;
  site: string;
  /** Whether the page names an image; it is fetched through `image(url)`, never by the reader. */
  image: string | null;
}

export type Previewed = { ok: true; preview: Preview } | { ok: false; reason: string };
export type Pictured = { ok: true; type: string; bytes: Uint8Array } | { ok: false; reason: string };

export interface Previews {
  page: (url: string) => Promise<Previewed>;
  image: (url: string) => Promise<Pictured>;
}

const MAX_HOPS = 3;
const MAX_PAGE = 512 * 1024;
const MAX_IMAGE = 4 * 1024 * 1024;
const TIMEOUT_MS = 5000;
const KEEP_MS = 60 * 60 * 1000;
const KEPT = 500;

/** Whether an IPv4 or IPv6 address is one the public internet routes to. */
export function isPublic(address: string): boolean {
  if (isIP(address) === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224);
  }
  const v6 = address.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPublic(v6.slice(7));
  return !(v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb") || v6.startsWith("ff"));
}

class Refused extends Error {}

/** Reads a body up to `max` bytes, refusing a larger one. */
async function bounded(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > max) throw new Refused("it's larger than a preview reads");
  const reader = res.body?.getReader();
  if (reader === undefined) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Refused("it's larger than a preview reads");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " };
const unescape = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e.startsWith("#x") || e.startsWith("#X")) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith("#") && e !== "#39") return String.fromCodePoint(Number(e.slice(1)));
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** The `content` of every `<meta>` by its `property` or `name`, and the `<title>`. */
export function readMeta(html: string): { meta: Map<string, string>; title: string } {
  const meta = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const key = attr("property") ?? attr("name");
    const content = attr("content");
    if (key === null || content === null) continue;
    const k = (key[2] ?? key[3] ?? key[4] ?? "").toLowerCase();
    if (!meta.has(k)) meta.set(k, unescape(content[2] ?? content[3] ?? content[4] ?? "").trim());
  }
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  return { meta, title: unescape(title).replace(/\s+/g, " ").trim() };
}

/** A page's preview from its markup, `url` being where it was finally read. */
export function previewOf(html: string, url: string): Preview {
  const { meta, title } = readMeta(html);
  const first = (...keys: string[]) => keys.map((k) => meta.get(k) ?? "").find((v) => v !== "") ?? "";
  const image = first("og:image", "og:image:url", "twitter:image", "twitter:image:src");
  let resolved: string | null = null;
  if (image !== "") {
    try {
      const u = new URL(image, url);
      if (u.protocol === "http:" || u.protocol === "https:") resolved = u.href;
    } catch {
      resolved = null;
    }
  }
  return {
    url,
    title: first("og:title", "twitter:title") || title,
    description: first("og:description", "twitter:description", "description"),
    site: first("og:site_name") || new URL(url).hostname,
    image: resolved,
  };
}

export function makePreviews(o: { allowPrivate: boolean; hosts?: readonly string[]; fetch?: typeof fetch; now?: () => number }): Previews {
  const get = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  const kept = new Map<string, { at: number; answer: Promise<Previewed | Pictured> }>();

  const checked = async (raw: string): Promise<URL> => {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      throw new Refused("that isn't a web address");
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Refused("only web addresses are previewed");
    if (u.username !== "" || u.password !== "") throw new Refused("addresses with a name and password aren't previewed");
    if (o.hosts !== undefined && !o.hosts.includes(u.hostname)) throw new Refused("this node doesn't preview that site");
    if (o.allowPrivate) return u;
    if (u.port !== "" && u.port !== "80" && u.port !== "443") throw new Refused("only the usual web ports are previewed");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) === 0 ? (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address) : [host];
    if (addresses.length === 0) throw new Refused("that site's name doesn't resolve");
    if (!addresses.every(isPublic)) throw new Refused("that address isn't on the public internet");
    return u;
  };

  /** Follows redirects by hand, checking every hop, and answers the last response and where it was read. */
  const hop = async (raw: string, accept: string): Promise<{ res: Response; url: string }> => {
    let at = raw;
    for (let i = 0; i <= MAX_HOPS; i++) {
      const u = await checked(at);
      const res = await get(u.href, { redirect: "manual", headers: { accept, "user-agent": "antisocial-network link preview" }, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((e: unknown) => {
        throw new Refused(e instanceof Error && e.name === "TimeoutError" ? "the site took too long to answer" : "the site couldn't be reached");
      });
      const next = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && next !== null) {
        await res.body?.cancel();
        at = new URL(next, u).href;
        continue;
      }
      if (!res.ok) throw new Refused(`the site answered ${String(res.status)}`);
      return { res, url: u.href };
    }
    throw new Refused("the site redirected too many times");
  };

  const once = <T extends Previewed | Pictured>(key: string, make: () => Promise<T>): Promise<T> => {
    const held = kept.get(key);
    if (held !== undefined && now() - held.at < KEEP_MS) return held.answer as Promise<T>;
    const answer = make().catch((e: unknown): T => {
      if (e instanceof Refused) return { ok: false, reason: e.message } as T;
      throw e;
    });
    kept.delete(key);
    kept.set(key, { at: now(), answer });
    if (kept.size > KEPT) kept.delete(kept.keys().next().value ?? "");
    return answer;
  };

  return {
    page: (url) =>
      once(`page ${url}`, async (): Promise<Previewed> => {
        const { res, url: read } = await hop(url, "text/html,application/xhtml+xml");
        const type = res.headers.get("content-type") ?? "";
        if (!/^(text\/html|application\/xhtml\+xml)/i.test(type)) {
          await res.body?.cancel();
          throw new Refused("it isn't a web page");
        }
        const html = new TextDecoder().decode(await bounded(res, MAX_PAGE));
        return { ok: true, preview: previewOf(html, read) };
      }),
    image: (url) =>
      once(`image ${url}`, async (): Promise<Pictured> => {
        const { res } = await hop(url, "image/*");
        const type = (res.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
        // SVG can carry script; only raster images are passed on.
        if (!/^image\/(png|jpeg|gif|webp|avif)$/i.test(type)) {
          await res.body?.cancel();
          throw new Refused("it isn't an image a preview shows");
        }
        return { ok: true, type, bytes: await bounded(res, MAX_IMAGE) };
      }),
  };
}
