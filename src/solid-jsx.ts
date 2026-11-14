/**
 * The UI is written in Solid, whose JSX compiles to DOM updates per expression (babel-preset-solid);
 * Bun's own JSX transform makes calls a runtime would diff, which Solid has none of. This plugin
 * compiles the UI's `.tsx` files with that preset and leaves the TypeScript to Bun, and resolves
 * Solid to its browser build wherever the UI runs: the bundle, and the tests under Bun, whose
 * conditions would otherwise pick Solid's server build, which renders nothing reactively.
 */
import type { BunPlugin } from "bun";
import { transformAsync } from "@babel/core";
import solid from "babel-preset-solid";
import typescript from "@babel/plugin-syntax-typescript";

const root = new URL("..", import.meta.url).pathname;

/** Solid's browser builds, by the specifiers the UI and interact's bridge import. */
export const BROWSER: Readonly<Record<string, string>> = {
  "solid-js": "dist/solid.js",
  "solid-js/web": "web/dist/web.js",
  "solid-js/store": "store/dist/store.js",
};

/** Compiles one Solid component file to TypeScript without JSX. */
export async function compileSolid(path: string, source: string): Promise<string> {
  const out = await transformAsync(source, {
    filename: path,
    babelrc: false,
    configFile: false,
    presets: [[solid, { generate: "dom", delegateEvents: false }]],
    plugins: [[typescript, { isTSX: true }]],
    sourceMaps: "inline",
  });
  if (typeof out?.code !== "string") throw new Error(`compiling ${path} produced nothing`);
  return out.code;
}

export const solidJsx: BunPlugin = {
  name: "solid jsx",
  setup(build) {
    build.onResolve({ filter: /^solid-js(\/web|\/store)?$/ }, (args) => {
      const file = BROWSER[args.path];
      return file === undefined ? undefined : { path: `${root}node_modules/solid-js/${file}` };
    });
    build.onLoad({ filter: /\.tsx$/ }, async (args) => ({ contents: await compileSolid(args.path, await Bun.file(args.path).text()), loader: "ts" }));
  },
};
