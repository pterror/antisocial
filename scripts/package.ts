/**
 * Builds the release directory `dist/antisocial-network/`, which runs anywhere Bun does, with
 * nothing else installed:
 *
 *   server.js   the server and the core's TypeScript wrapper, bundled
 *   ui/         the web UI, minified; also servable by any static host
 *   native/     the core's Node-API module for this platform, if built in the core's checkout
 *   pkg/        the core as WebAssembly (any platform), if built
 *
 * The core's wrapper finds its backends beside the file that loads it (`./native`, `./pkg`), so
 * they are copied beside the bundle. A single executable (`bun build --compile`) can't hold them:
 * the wrapper loads both by computed paths, which a compiled binary can't embed (see CORE-FINDINGS).
 *
 *   nix develop -c bun run package
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { bundleApp, bundleWorker, readFonts } from "../src/ui.ts";

const root = new URL("..", import.meta.url).pathname;
const out = `${root}dist/antisocial-network`;
const core = `${root}deps/antisocial/bindings`;
await rm(`${root}dist`, { recursive: true, force: true });
await mkdir(`${out}/ui`, { recursive: true });
await Bun.write(`${out}/ui/app.js`, await bundleApp(true));
await Bun.write(`${out}/ui/sw.js`, await bundleWorker(true));
for (const [name, bytes] of Object.entries(await readFonts((f) => Bun.file(Bun.resolveSync(f.source, root)).bytes()))) await Bun.write(`${out}/ui/fonts/${name}.woff2`, bytes);
for (const [from, to] of [
  ["public/index.html", "index.html"],
  ["public/chrome.css", "chrome.css"],
  ["public/space.css", "space.css"],
  ["public/pwa/manifest.webmanifest", "manifest.webmanifest"],
] as const) {
  await Bun.write(`${out}/ui/${to}`, Bun.file(`${root}${from}`));
}

const built = await Bun.build({ entrypoints: [`${root}scripts/entry-bundle.ts`], target: "bun", minify: true, naming: "server.js", outdir: out });
if (!built.success) throw new AggregateError(built.logs, "bundling the server failed");

let backends = 0;
for (const dir of ["native", "pkg"]) {
  if (!existsSync(`${core}/${dir}`)) continue;
  await cp(`${core}/${dir}`, `${out}/${dir}`, { recursive: true });
  backends++;
}
if (backends === 0) throw new Error(`no core backend is built in ${core}; build it there first`);
await Bun.write(`${out}/VERSION`, (await Bun.file(`${root}package.json`).json() as { version: string }).version);
console.log(`built ${out}`);
