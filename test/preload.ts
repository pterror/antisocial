/**
 * The UI's Solid components compile and run under Bun as they do in the bundle. Bun's runtime picks
 * Solid's server build by its export conditions, which renders nothing reactively, and its runtime
 * plugins don't resolve bare specifiers, so Solid's browser build is put in its place here.
 */
import { mock } from "bun:test";
import { BROWSER, solidJsx } from "../src/solid-jsx.ts";

void Bun.plugin(solidJsx);
for (const [specifier, file] of Object.entries(BROWSER)) {
  const browser: unknown = await import(new URL(`../node_modules/solid-js/${file}`, import.meta.url).pathname);
  void mock.module(specifier, () => browser as Record<string, unknown>);
}
