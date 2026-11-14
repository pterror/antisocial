/**
 * The web UI's files, and serving them. `buildUi` bundles from source (development); a packaged
 * binary passes the files it embedded instead (scripts/package.ts).
 */
import type { BunPlugin } from "bun";

export interface UiFiles {
  appJs: string;
  indexHtml: string;
  chromeCss: string;
  spaceCss: string;
  manifest: string;
  serviceWorker: string;
}

const root = new URL("..", import.meta.url).pathname;

/**
 * Interact's packages are linked from its checkout, so a bare import inside them would resolve
 * from that checkout's own node_modules. CodeMirror stops working with two copies of
 * `@codemirror/state` on a page, so every shared package resolves from this project's install.
 */
export const onePerPage: BunPlugin = {
  name: "one copy per page",
  setup(build) {
    build.onResolve({ filter: /^@(codemirror|lezer|pterror)\// }, (args) => ({ path: Bun.resolveSync(args.path, root) }));
  },
};

export async function bundleApp(minify: boolean, entry = "public/main.tsx"): Promise<string> {
  const built = await Bun.build({ entrypoints: [`${root}${entry}`], target: "browser", minify, plugins: [onePerPage] });
  if (!built.success) throw new AggregateError(built.logs, "building the UI failed");
  const [bundle] = built.outputs;
  if (!bundle) throw new Error("building the UI produced nothing");
  return bundle.text();
}

export async function buildUi(): Promise<UiFiles> {
  const text = (p: string) => Bun.file(`${root}${p}`).text();
  return {
    appJs: await bundleApp(false),
    indexHtml: await text("public/index.html"),
    chromeCss: await text("public/chrome.css"),
    spaceCss: await text("public/space.css"),
    manifest: await text("public/pwa/manifest.webmanifest"),
    serviceWorker: await text("public/pwa/sw.js"),
  };
}

/**
 * Answers for the UI's own paths, or null for any other. Assets are served under content-addressed
 * names (`/app.<hash>.js`), which the page and the service worker name, so a worker's cache holds one
 * build exactly; the worker is given the build's hash, so a new build is a new worker (see
 * public/pwa/sw.js).
 */
export function uiRoutes(ui: UiFiles, version: string): { answer: (url: URL) => Response | null; shell: () => Response } {
  const hash = (s: string) => Bun.hash(s).toString(36);
  const app = `/app.${hash(ui.appJs)}.js`;
  const chrome = `/chrome.${hash(ui.chromeCss)}.css`;
  const space = `/space.${hash(ui.spaceCss)}.css`;
  const index = ui.indexHtml.replaceAll("/app.js", app).replaceAll("/chrome.css", chrome).replaceAll("/space.css", space);
  const indexPath = `/index.${hash(index)}.html`;
  const build = `${version}+${hash(index)}`;
  const shell = ["/", app, chrome, space, "/manifest.webmanifest"];
  const sw = ui.serviceWorker.replaceAll("__BUILD__", build).replaceAll("__SHELL__", JSON.stringify(shell)).replaceAll("__INDEX__", indexPath);
  const typed = (body: string, type: string, cache = "no-cache") => new Response(body, { headers: { "content-type": type, "cache-control": cache } });
  const immutable = "public, max-age=31536000, immutable";
  const page = () => typed(index, "text/html; charset=utf-8");
  const answer = (url: URL): Response | null => {
    if (isShellPath(url.pathname)) return page();
    switch (url.pathname) {
      case indexPath:
        return typed(index, "text/html; charset=utf-8", immutable);
      case app:
        return typed(ui.appJs, "text/javascript", immutable);
      case chrome:
        return typed(ui.chromeCss, "text/css", immutable);
      case space:
        return typed(ui.spaceCss, "text/css", immutable);
      case "/manifest.webmanifest":
        return typed(ui.manifest, "application/manifest+json");
      case "/sw.js":
        return typed(sw, "text/javascript", "no-store");
      case "/build":
        return Response.json({ build });
      case "/favicon.ico":
        return new Response(null, { status: 204 });
      default:
        return null;
    }
  };
  return { answer, shell: page };
}

/**
 * The addresses the shell answers for, so a tab's address reloads into it: `/`, and any path whose
 * first segment names a site's host (it has a dot: `/murmur.social/@id`) or a browser page
 * (`/about:keys`). The node's own pages (`/account…`) are answered by the account routes.
 */
export function isShellPath(path: string): boolean {
  if (path === "/") return true;
  const first = decodeURIComponent(path.split("/")[1] ?? "");
  return first.startsWith("about:") || (first.includes(".") && !/\.(js|css|html|json|webmanifest|ico|png|svg)$/.test(first));
}
