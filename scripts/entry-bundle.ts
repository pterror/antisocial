/** The packaged server's entry: the command line, with the UI read from `ui/` beside the bundle. */
import { main } from "../src/cli.ts";
import { readFonts } from "../src/ui.ts";

const ui = (name: string) => Bun.file(new URL(`./ui/${name}`, import.meta.url)).text();
await main(process.argv.slice(2), {
  appJs: await ui("app.js"),
  indexHtml: await ui("index.html"),
  chromeCss: await ui("chrome.css"),
  spaceCss: await ui("space.css"),
  manifest: await ui("manifest.webmanifest"),
  serviceWorker: await ui("sw.js"),
  fonts: await readFonts((f) => Bun.file(new URL(`./ui/fonts/${f.name}.woff2`, import.meta.url)).bytes()),
});
