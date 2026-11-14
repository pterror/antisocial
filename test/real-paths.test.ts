/** The layout of tab addresses on real URLs (public/real-paths.ts), and that the server and the service worker both answer by it. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { addressOf, isShellPath, realPathOn } from "../public/real-paths.ts";
import { serveDemo, type Running } from "../src/server.ts";
import { buildUi, bundleWorker, uiRoutes } from "../src/ui.ts";

const node = "http://localhost:4321";

/** Every combination of these is an address the shell may hold. */
const schemes = ["https", "http"];
const hosts = ["murmur.social", "foo", "localhost", "account", "api", "sw.js", "build", "oauth", ".well-known", "about", "http", "https", "[::1]", "[2001:db8::7]", "127.0.0.1", "xn--bcher-kva.example", "a-b"];
const ports = ["", ":8080", ":1"];
const users = ["", "u@", "u:p@"];
const paths = ["", "/", "/x", "/x/", "/@id", "/a/b/c", "/a%2Fb", "/%20sp ace", "//double", "/caf%C3%A9", "/account", "/:colon", "/a.b.js"];
const queries = ["", "?", "?q=1", "?a=b&c=%20d", "?x=/y?z"];
const hashes = ["", "#", "#f", "#invite=t", "#a/b?c"];
const others = ["about:newtab", "about:keys", "about:", "about:a/b?c#d", "about:a%2Fb", "mailto:a@b.example", "file:///etc/hosts", "ftp://x/y", "javascript:void(0)", "https://foo bar", "not a url", "", ":x", "x:", "..", ".", "%", "https://.", "https://../x"];

/** A deterministic sample of the combinations: all of them would be 17 × 3 × 3 × 13 × 5 × 5 × 2. */
function* addresses(): Generator<string> {
  let seed = 7;
  const pick = <T,>(xs: readonly T[]): T => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return xs[seed % xs.length] as T;
  };
  for (const h of hosts) for (const s of schemes) for (const p of paths) yield new URL(`${s}://${h}${p}`).href;
  for (let i = 0; i < 3000; i++) {
    const raw = `${pick(schemes)}://${pick(users)}${pick(hosts)}${pick(ports)}${pick(paths)}${pick(queries)}${pick(hashes)}`;
    if (URL.canParse(raw)) yield new URL(raw).href;
  }
  for (const p of ["/account", "/account/magic", "/account/node", "/account/node/email", "/account/x"]) for (const q of queries) for (const f of hashes) yield new URL(`${node}${p}${q}${f}`).href;
  yield* others;
}

/** Real paths that are the node's own routes. */
const nodeRoutes = ["/account/api/me", "/account/oidc/start", "/api/devices", "/sw.js", "/version", "/healthz", "/build", "/oauth/authorize", "/.well-known/openid-configuration", "/app.abc.js", "/chrome.abc.css", "/index.abc.html", "/manifest.webmanifest", "/favicon.ico", "/murmur.social", "/foo/x", "/https", "/http/", "/about"];

test("every address the shell holds goes to a real path and back unchanged, and that path is the shell's", () => {
  let n = 0;
  for (const a of addresses()) {
    const real = new URL(realPathOn(node, a), node);
    expect({ a, back: addressOf(real) }).toEqual({ a, back: a });
    expect({ a, shell: isShellPath(real.pathname) }).toEqual({ a, shell: true });
    n++;
  }
  expect(n).toBeGreaterThan(1500);
});

test("a site is at /<scheme>/<authority><path>, a browser page at /about:<name>, the node's own pages at their paths", () => {
  expect(realPathOn(node, "https://murmur.social/")).toBe("/https/murmur.social");
  expect(realPathOn(node, "https://murmur.social/@abc?x=1#y")).toBe("/https/murmur.social/@abc?x=1#y");
  expect(realPathOn(node, "https://foo/x")).toBe("/https/foo/x");
  expect(realPathOn(node, "http://[::1]:8080/")).toBe("/http/[::1]:8080");
  expect(realPathOn(node, "about:keys")).toBe("/about:keys");
  expect(realPathOn(node, `${node}/account/node/email`)).toBe("/account/node/email");
  expect(realPathOn(node, "https://localhost:4321/account")).toBe("/https/localhost:4321/account");
  expect(addressOf(new URL("/", node))).toBeNull();
});

test("the node's own routes are not the shell's", () => {
  for (const p of nodeRoutes) expect({ p, shell: isShellPath(p) }).toEqual({ p, shell: false });
  expect(addressOf(new URL("/api/devices", node))).toBeNull();
});

let demo: Running;
beforeAll(async () => {
  demo = await serveDemo({ port: 0, ui: await buildUi(), env: {} });
});
afterAll(async () => {
  await demo.stop();
});

test("the server answers the shell at each address's real path, and its own routes as its own", async () => {
  const shell = await (await fetch(`${demo.url}/`)).text();
  const seen = new Set<string>();
  for (const a of addresses()) {
    const path = new URL(realPathOn(demo.url, a), demo.url);
    const key = `${path.pathname}${path.search}`;
    if (seen.has(key) || seen.size > 400) continue;
    seen.add(key);
    const r = await fetch(new URL(key, demo.url));
    expect({ key, status: r.status, shell: (await r.text()) === shell }).toEqual({ key, status: 200, shell: true });
  }
  for (const p of ["/account", "/account/magic", "/account/node/email"]) {
    const r = await fetch(`${demo.url}${p}`);
    expect({ p, shell: (await r.text()) === shell, framing: r.headers.get("x-frame-options") }).toEqual({ p, shell: true, framing: "DENY" });
  }
  for (const p of ["/version", "/build", "/sw.js", "/api/devices", "/account/api/me", "/manifest.webmanifest", "/.well-known/openid-configuration", "/murmur.social", "/https"]) {
    const r = await fetch(`${demo.url}${p}`);
    expect({ p, shell: (await r.text()) === shell }).toEqual({ p, shell: false });
  }
});

interface FetchEvent {
  request: { url: string; mode: string };
  respondWith: (r: unknown) => void;
}

test("the service worker answers navigations to exactly the shell's real paths, the account pages with their headers", async () => {
  const files = { appJs: "app", indexHtml: "<p>shell</p>", chromeCss: "c", spaceCss: "s", manifest: "{}", serviceWorker: await bundleWorker(false), fonts: {} };
  const sw = (await uiRoutes(files, "1.0.0").answer(new URL("http://x/sw.js"))?.text()) ?? "";
  const listeners = new Map<string, (e: FetchEvent) => void>();
  const page = new Response("<p>shell</p>", { headers: { "content-type": "text/html" } });
  const self = { location: { origin: node }, addEventListener: (type: string, fn: (e: FetchEvent) => void) => listeners.set(type, fn), skipWaiting: () => Promise.resolve() };
  const caches = { open: () => Promise.resolve({ match: (p: string) => Promise.resolve(p === "/" ? page.clone() : undefined) }), keys: () => Promise.resolve([]) };
  const network = () => Promise.reject(new Error("offline"));
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- runs the served worker as a classic script, with its globals given
  (new Function("self", "caches", "fetch", sw) as (...globals: unknown[]) => void)(self, caches, network);
  const onFetch = listeners.get("fetch");
  if (!onFetch) throw new Error("the worker hears no fetch");
  const navigate = async (path: string): Promise<Response | null> => {
    const answered: { by: Promise<Response> | null } = { by: null };
    onFetch({ request: { url: new URL(path, node).href, mode: "navigate" }, respondWith: (r) => { answered.by = r as Promise<Response>; } });
    return answered.by === null ? null : await answered.by;
  };
  for (const a of addresses()) {
    const real = new URL(realPathOn(node, a), node);
    const r = await navigate(`${real.pathname}${real.search}`);
    expect({ a, served: r !== null }).toEqual({ a, served: true });
  }
  for (const p of nodeRoutes) expect({ p, served: (await navigate(p)) !== null }).toEqual({ p, served: false });
  const account = await navigate("/account/magic");
  expect(account?.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
  expect(await account?.text()).toBe("<p>shell</p>");
  expect((await navigate("/https/foo/x"))?.headers.get("content-security-policy")).toBeNull();
});
