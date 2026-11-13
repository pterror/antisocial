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

export async function bundleApp(minify: boolean): Promise<string> {
  const built = await Bun.build({ entrypoints: [`${root}public/main.tsx`], target: "browser", minify, plugins: [onePerPage] });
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
 * Answers for the UI's own paths, or null for any other. The service worker is given the build's
 * hash, so a new build is a new worker and the browser replaces the old one (see public/pwa/sw.js).
 */
export function uiRoutes(ui: UiFiles, version: string): (url: URL) => Response | null {
  const build = `${version}+${Bun.hash(ui.appJs + ui.chromeCss + ui.spaceCss + ui.indexHtml).toString(36)}`;
  const sw = ui.serviceWorker.replace("__BUILD__", build);
  const typed = (body: string, type: string, cache = "no-cache") => new Response(body, { headers: { "content-type": type, "cache-control": cache } });
  return (url) => {
    switch (url.pathname) {
      case "/":
        return typed(ui.indexHtml, "text/html; charset=utf-8");
      case "/app.js":
        return typed(ui.appJs, "text/javascript");
      case "/chrome.css":
        return typed(ui.chromeCss, "text/css");
      case "/space.css":
        return typed(ui.spaceCss, "text/css");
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
}
