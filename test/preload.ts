/**
 * The UI's Solid components compile and run under Bun as they do in the bundle. Bun's runtime picks
 * Solid's server build by its export conditions, which renders nothing reactively, and its runtime
 * plugins don't resolve bare specifiers, so Solid's browser build is put in its place here.
 */
import { mock } from "bun:test";
import { BROWSER, solidJsx } from "../ui/solid-jsx.ts";
import { uiListsHere } from "../ui/plugin.ts";

void Bun.plugin(solidJsx);
void Bun.plugin(uiListsHere);
for (const [specifier, file] of Object.entries(BROWSER)) {
  const browser: unknown = await import(new URL(`../node_modules/solid-js/${file}`, import.meta.url).pathname);
  void mock.module(specifier, () => browser as Record<string, unknown>);
}

// One copy of each CodeMirror package, as the bundle has (`ui/assets.ts`): Bun resolves a bare import
// from TypeScript to a package's CommonJS build and from interact's JavaScript to its ES build, and
// CodeMirror refuses extensions made by another copy of `@codemirror/state`.
for (const pkg of ["state", "view", "language", "commands", "autocomplete"]) {
  const esm: unknown = await import(new URL(`../node_modules/@codemirror/${pkg}/dist/index.js`, import.meta.url).pathname);
  void mock.module(`@codemirror/${pkg}`, () => esm as Record<string, unknown>);
}
