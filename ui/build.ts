/** Bundles the pages. */
import { onePerPage, readFonts, uiRoutes } from "./assets.ts";
import { solidJsx } from "./solid-jsx.ts";
import { uiLists } from "./plugin.ts";

const root = new URL("..", import.meta.url).pathname;

/** One script of everything `entry` uses. */
export async function bundle(entry: string, minify: boolean): Promise<string> {
  const built = await Bun.build({ entrypoints: [`${root}${entry}`], target: "browser", minify, plugins: [uiLists, solidJsx, onePerPage] });
  if (!built.success) throw new AggregateError(built.logs, `building ${entry} failed`);
  const [script] = built.outputs;
  if (script === undefined) throw new Error(`building ${entry} produced nothing`);
  return script.text();
}

export async function buildPages(minify: boolean): Promise<ReturnType<typeof uiRoutes>> {
  const text = (p: string) => Bun.file(`${root}${p}`).text();
  return uiRoutes({
    appJs: await bundle("ui/main.tsx", minify),
    indexHtml: await text("public/index.html"),
    chromeCss: `${await text("public/chrome.css")}\n${await text("ui/pages.css")}`,
    spaceCss: await text("public/space.css"),
    manifest: await text("public/pwa/manifest.webmanifest"),
    // TODO: one that keeps the page itself, so that it opens with no network.
    serviceWorker: "",
    fonts: await readFonts((f) => Bun.file(Bun.resolveSync(f.source, root)).bytes()),
  }, "ui");
}
