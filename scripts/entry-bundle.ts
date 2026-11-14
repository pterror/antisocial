/** The packaged server's entry: the command line, with the UI read from `ui/` beside the bundle. */
import { main } from "../src/cli.ts";

const ui = (name: string) => Bun.file(new URL(`./ui/${name}`, import.meta.url)).text();
await main(process.argv.slice(2), {
  appJs: await ui("app.js"),
  indexHtml: await ui("index.html"),
  chromeCss: await ui("chrome.css"),
  spaceCss: await ui("space.css"),
  manifest: await ui("manifest.webmanifest"),
  serviceWorker: await ui("sw.js"),
  account: { html: await ui("account.html"), js: await ui("account.js"), css: await ui("account.css") },
});
