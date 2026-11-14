import { expect, test } from "bun:test";
import { api } from "../src/http.ts";
import { UI_API, UPDATE_REQUIRED } from "../src/ui-api.ts";
import { uiRoutes } from "../src/ui.ts";
import { buildWorld } from "../src/world.ts";

test("a UI whose API version the server doesn't speak is told to update; one without a version is version 1", async () => {
  const scenario = await buildWorld();
  try {
    const answer = api(scenario);
    const ask = (q: string) => answer(new Request(`http://x/api/devices${q}`));
    expect((await ask("")).status).toBe(200);
    expect((await ask(`?api=${String(UI_API.speaks)}`)).status).toBe(200);
    const newer = await ask(`?api=${String(UI_API.speaks + 1)}`);
    expect(newer.status).toBe(UPDATE_REQUIRED);
    expect(await newer.json()).toEqual({ error: "update required", api: UI_API });
  } finally {
    for (const d of scenario.devices.values()) d.close();
    await scenario.relay.stop();
  }
});

test("the page and the service worker name the same content-addressed assets, and each is served", async () => {
  const serviceWorker = await Bun.file(new URL("../public/pwa/sw.js", import.meta.url)).text();
  const files = { appJs: "app", indexHtml: `<link href="/chrome.css"><link href="/space.css" data-space-css><script src="/app.js"></script>`, chromeCss: "c", spaceCss: "s", manifest: "{}", serviceWorker };
  const routes = uiRoutes(files, "1.0.0");
  const get = async (path: string) => routes.answer(new URL(`http://x${path}`))?.text() ?? null;
  const page = (await get("/")) ?? "";
  const named = [...page.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1] ?? "");
  expect(named.every((p) => /^\/(app|chrome|space)\.[0-9a-z]+\.(js|css)$/.test(p))).toBe(true);
  const sw = (await get("/sw.js")) ?? "";
  const shell = JSON.parse(/SHELL = (\[[^\]]*\])/.exec(sw)?.[1] ?? "[]") as string[];
  for (const p of named) expect(shell).toContain(p);
  for (const p of shell) expect(await get(p)).not.toBeNull();
  expect(sw).not.toMatch(/__(BUILD|SHELL|INDEX)__/);
  const index = /INDEX = "([^"]+)"/.exec(sw)?.[1] ?? "";
  expect(await get(index)).toBe(page);
  expect(routes.answer(new URL("http://x/app.js"))).toBeNull();
  // A different build is a different worker and different names.
  const other = uiRoutes({ ...files, appJs: "app 2" }, "1.0.0");
  expect(await other.answer(new URL("http://x/sw.js"))?.text()).not.toBe(sw);
});
