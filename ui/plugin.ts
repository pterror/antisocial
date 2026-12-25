/**
 * What there is to compose with is what's in the directories: each file in `wiring/` is a module by
 * that name, each directory in `sites/` with an `index.tsx` a site. `ui:modules` and `ui:sites` are their lists, so
 * adding one is adding a file and changes no other.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { BunPlugin } from "bun";

const names = (dir: string): string[] => readdirSync(join(import.meta.dir, dir)).filter((f) => !f.startsWith(".")).map((f) => f.replace(/\.tsx?$/, "")).sort();

const listing = (dir: string, file: (name: string) => string): string => {
  const all = names(dir).filter((n) => existsSync(join(import.meta.dir, dir, file(n))));
  return `${all.map((n, i) => `import m${String(i)} from ${JSON.stringify(join(import.meta.dir, dir, file(n)))};`).join("\n")}\nexport default { ${all.map((n, i) => `${JSON.stringify(n)}: m${String(i)}`).join(", ")} };\n`;
};

const LISTS: Readonly<Record<string, () => string>> = {
  "ui:modules": () => listing("wiring", (n) => `${n}.tsx`),
  "ui:sites": () => listing("sites", (n) => `${n}/index.tsx`),
};

/** For the bundle. */
export const uiLists: BunPlugin = {
  name: "ui lists",
  setup(build) {
    build.onResolve({ filter: /^ui:/ }, (args) => ({ path: args.path, namespace: "ui-lists" }));
    build.onLoad({ filter: /.*/, namespace: "ui-lists" }, (args) => ({ contents: LISTS[args.path]?.() ?? "", loader: "ts", resolveDir: import.meta.dir }));
  },
};

/** For Bun itself, in tests: the same lists as modules of its own. */
export const uiListsHere: BunPlugin = {
  name: "ui lists here",
  setup(build) {
    for (const [name, list] of Object.entries(LISTS)) build.module(name, () => ({ contents: list(), loader: "ts" }));
  },
};
