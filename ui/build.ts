/** Bundles the pages over the new server, with the same styles, fonts and compiler as the ones over the old. */
import { onePerPage, readFonts, uiRoutes } from "../src/ui.ts";
import { solidJsx } from "../src/solid-jsx.ts";
import { uiLists } from "./plugin.ts";

const root = new URL("..", import.meta.url).pathname;

export async function buildPages(minify: boolean): Promise<ReturnType<typeof uiRoutes>> {
  const text = (p: string) => Bun.file(`${root}${p}`).text();
  const built = await Bun.build({ entrypoints: [`${root}ui/main.tsx`], target: "browser", minify, plugins: [uiLists, solidJsx, onePerPage] });
  if (!built.success) throw new AggregateError(built.logs, "building the pages failed");
  const [bundle] = built.outputs;
  if (bundle === undefined) throw new Error("building the pages produced nothing");
  return uiRoutes({
    appJs: await bundle.text(),
    indexHtml: await text("public/index.html"),
    chromeCss: `${await text("public/chrome.css")}\n${await text("ui/pages.css")}`,
    spaceCss: await text("public/space.css"),
    manifest: await text("public/pwa/manifest.webmanifest"),
    // The old one keeps the old server's answers. What's needed offline here is only the page itself; that comes with the move of `public/pwa`.
    serviceWorker: "",
    fonts: await readFonts((f) => Bun.file(Bun.resolveSync(f.source, root)).bytes()),
  }, "ui");
}
