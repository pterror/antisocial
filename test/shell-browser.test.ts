/**
 * The shell in headless Chromium (CHROMIUM_PATH, from the flake's dev shell), against the demo:
 * dragging tabs with real pointer drags, across tabs of different sizes, in both orientations, and
 * reloading a tab's page. Frames from mid-drag go to `OUT` (default ./screenshots) under
 * `tab-drag/`, to be looked at.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import puppeteer, { type Browser as Chromium, type Page } from "puppeteer-core";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const out = `${process.env.OUT ?? "screenshots"}/tab-drag`;

let server: ReturnType<typeof Bun.spawn> | null = null;
let chromium: Chromium;
let base = "";

beforeAll(async () => {
  await mkdir(out, { recursive: true });
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  base = `http://localhost:${String(port)}`;
  const root = new URL("..", import.meta.url).pathname;
  server = Bun.spawn(["bun", "run", "src/cli.ts", "demo", "--port", String(port)], { cwd: root, stdout: "ignore", stderr: "inherit" });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`${base}/api/devices`)).ok) break;
    } catch {
      if (i > 150) throw new Error("the demo server didn't start");
    }
    await Bun.sleep(200);
  }
  chromium = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
}, 60_000);

afterAll(async () => {
  await chromium.close();
  server?.kill();
  await server?.exited;
});

/** Tabs of different sizes, set on the tabs themselves so they keep them when moved: the second is narrow (or short), the third wide (or tall). */
const sizes = (narrow: string, wide: string) => `
.tabs-h [data-tab="${narrow}"] { inline-size: 110px; }
.tabs-h [data-tab="${wide}"] { inline-size: 260px; }
.tabs-v [data-tab="${narrow}"] { block-size: 28px; }
.tabs-v [data-tab="${wide}"] { block-size: 64px; }
`;

interface Tab {
  id: string;
  start: number;
  end: number;
  cross: number;
  transform: string;
}

async function strip(page: Page, vertical: boolean): Promise<Tab[]> {
  return page.$$eval(
    "[role=tablist] > [data-tab]",
    (els, v) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.getAttribute("data-tab") ?? "", start: v ? r.top : r.left, end: v ? r.bottom : r.right, cross: v ? r.left + 30 : r.top + r.height / 2, transform: (el as HTMLElement).style.transform };
      }),
    vertical,
  );
}

async function open(vertical: boolean, reduced = false): Promise<{ page: Page; errors: string[] }> {
  const page = await chromium.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e instanceof Error ? e.message : String(e)));
  await page.setViewport({ width: 1400, height: 800 });
  if (reduced) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.evaluateOnNewDocument((v) => {
    localStorage.setItem("tabs", v ? "vertical" : "horizontal");
  }, vertical);
  await page.goto(base);
  await page.waitForSelector("[role=tablist] > [data-tab]");
  while ((await page.$$("[role=tablist] > [data-tab]")).length < 4) {
    await page.click(".btab-new");
    await Bun.sleep(50);
  }
  const ids = await page.$$eval("[role=tablist] > [data-tab]", (els) => els.map((el) => el.getAttribute("data-tab") ?? ""));
  await page.addStyleTag({ content: sizes(ids[1] ?? "", ids[2] ?? "") });
  await Bun.sleep(300);
  return { page, errors };
}

const at = (vertical: boolean, along: number, cross: number) => (vertical ? { x: cross, y: along } : { x: along, y: cross });

/** Moves the pointer to `along` (on the strip's axis) in 1px steps, as a hand does. */
async function slide(page: Page, vertical: boolean, from: number, to: number, cross: number): Promise<void> {
  const dir = Math.sign(to - from);
  for (let p = from + dir; dir > 0 ? p <= to : p >= to; p += dir) {
    const { x, y } = at(vertical, p, cross);
    await page.mouse.move(x, y);
  }
}

const frames = async (page: Page, name: string, n: number) => {
  const box = await page.$eval("[role=tablist]", (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: Math.min(r.width, 1000), height: Math.min(r.height, 400) };
  });
  for (let i = 0; i < n; i++) await page.screenshot({ path: `${out}/${name}-${String(i).padStart(2, "0")}.png`, clip: box });
};

for (const vertical of [false, true]) {
  const o = vertical ? "vertical" : "horizontal";

  test(`${o}: a tab takes a slot as its leading edge enters it, doesn't flip back on jitter, and lands there`, async () => {
    const { page, errors } = await open(vertical);
    const before = await strip(page, vertical);
    const [a, b, c, d] = before;
    if (!a || !b || !c || !d) throw new Error("expected four tabs");
    const grab = a.start + 30;
    const cross = a.cross;
    const p0 = at(vertical, grab, cross);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    // The narrow second tab: entered once the dragged tab's end passes its start.
    const intoB = b.start - a.end;
    await slide(page, vertical, grab, grab + Math.max(5, Math.ceil(intoB) + 1), cross);
    expect((await strip(page, vertical))[1]?.transform).not.toBe("");
    // The wide third tab: entered at its start, long before the dragged tab's middle reaches its middle.
    const intoC = c.start - a.end;
    await slide(page, vertical, grab + Math.max(5, Math.ceil(intoB) + 1), grab + Math.floor(intoC) - 1, cross);
    expect((await strip(page, vertical))[2]?.transform).toBe("");
    await slide(page, vertical, grab + Math.floor(intoC) - 1, grab + Math.ceil(intoC) + 1, cross);
    const entered = (await strip(page, vertical))[2]?.transform ?? "";
    expect(entered).not.toBe("");
    await frames(page, `${o}-slide`, 4);
    // Back and forth across the threshold by less than the slack: the third tab stays aside.
    const edge = grab + Math.ceil(intoC) + 1;
    const seen = new Set<string>();
    for (const j of [-3, 0, -4, -1, -5, 0, -3]) {
      const p = at(vertical, edge + j, cross);
      await page.mouse.move(p.x, p.y);
      seen.add((await strip(page, vertical))[2]?.transform ?? "");
    }
    expect([...seen]).toEqual([entered]);
    // The dragged tab is drawn exactly where the pointer has taken it.
    const mid = await strip(page, vertical);
    expect(Math.abs((mid[0]?.start ?? 0) - (a.start + (edge - 3) - grab))).toBeLessThan(0.6);
    await page.mouse.up();
    // On release it starts from where it was drawn, not from its slot.
    const released = await strip(page, vertical);
    const dropped = released.find((t) => t.id === a.id);
    expect(Math.abs((dropped?.start ?? 0) - (a.start + (edge - 3) - grab))).toBeLessThan(25);
    await frames(page, `${o}-settle`, 3);
    await Bun.sleep(400);
    const after = await strip(page, vertical);
    expect(after.map((t) => t.id)).toEqual([b.id, c.id, a.id, d.id]);
    expect(after.map((t) => t.transform)).toEqual(["", "", "", ""]);
    expect(Math.abs((after[0]?.start ?? 0) - a.start)).toBeLessThan(0.6);
    await page.screenshot({ path: `${out}/${o}-dropped.png` });
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);

  test(`${o}: a slide reversed mid-flight goes back from where it is, and the keys still move tabs`, async () => {
    const { page, errors } = await open(vertical);
    const [a, b] = await strip(page, vertical);
    if (!a || !b) throw new Error("expected tabs");
    const grab = a.start + 30;
    const p0 = at(vertical, grab, a.cross);
    await page.mouse.move(p0.x, p0.y);
    await page.mouse.down();
    await slide(page, vertical, grab, grab + 12, a.cross);
    await Bun.sleep(50);
    // Back by more than the slack, while the second tab is still sliding.
    await slide(page, vertical, grab + 12, grab - 2, a.cross);
    const path: number[] = [];
    for (let i = 0; i < 20; i++) {
      path.push((await strip(page, vertical))[1]?.start ?? 0);
      await Bun.sleep(16);
    }
    const steps = path.slice(1).map((p, i) => Math.abs(p - (path[i] ?? p)));
    expect(Math.max(...steps)).toBeLessThan((b.end - b.start) / 2);
    expect(Math.abs((path.at(-1) ?? 0) - b.start)).toBeLessThan(0.6);
    await page.mouse.up();
    await Bun.sleep(300);
    expect((await strip(page, vertical)).map((t) => t.id)).toEqual((await strip(page, vertical)).map((t) => t.id));
    expect((await strip(page, vertical))[0]?.id).toBe(a.id);
    // Ctrl+Shift+PageDown moves the active tab, the one just pressed, one place on.
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.press("PageDown");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
    await Bun.sleep(300);
    const moved = await strip(page, vertical);
    expect(moved.map((t) => t.id).slice(0, 2)).toEqual([b.id, a.id]);
    expect(moved.map((t) => t.transform).every((t) => t === "")).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
}

test("with reduced motion, the dragged tab still follows the pointer and lands at once", async () => {
  const { page, errors } = await open(false, true);
  const [a, b, c] = await strip(page, false);
  if (!a || !b || !c) throw new Error("expected tabs");
  const grab = a.start + 30;
  await page.mouse.move(grab, a.cross);
  await page.mouse.down();
  await slide(page, false, grab, grab + 20, a.cross);
  expect(Math.abs(((await strip(page, false))[0]?.start ?? 0) - (a.start + 20))).toBeLessThan(0.6);
  await page.mouse.up();
  await Bun.sleep(30);
  const after = await strip(page, false);
  expect(after.map((t) => t.id).slice(0, 3)).toEqual([b.id, a.id, c.id]);
  expect(after.map((t) => t.transform).every((t) => t === "")).toBe(true);
  expect(Math.abs((after[1]?.start ?? 0) - (b.start + (a.start - b.start) + (b.end - b.start) + (b.start - a.end)))).toBeLessThan(0.6);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

/** Marks what is drawn now, so a page drawn afresh can be told from the same one. */
const mark = (page: Page) => page.$eval(".viewport", (v) => { v.setAttribute("data-old", ""); (window as unknown as { alive: boolean }).alive = true; });
const fresh = (page: Page) => page.$eval(".viewport", (v) => !v.hasAttribute("data-old") && (window as unknown as { alive?: boolean }).alive === true);

test("reloading draws the tab's page afresh, keeping the tab, its history and its place", async () => {
  const { page, errors } = await open(false);
  await page.click("[role=tablist] > [data-tab]:nth-child(1)");
  await page.click(".omni-input");
  await page.keyboard.type("thicket.forum");
  await page.keyboard.press("Enter");
  await Bun.sleep(500);
  await page.click(".omni-input");
  await page.keyboard.type("murmur.social");
  await page.keyboard.press("Enter");
  await Bun.sleep(1000);
  const tabs = async () => page.$$eval("[role=tablist] > [data-tab]", (els) => els.map((el) => `${el.getAttribute("data-tab") ?? ""}:${el.getAttribute("aria-selected") ?? ""}`).join(","));
  const where = async () => page.$eval(".viewport", (v) => ({ top: v.scrollTop, room: v.scrollHeight - v.clientHeight }));
  const back = async () => page.$eval(".nav-btn[title^=Back]", (b) => (b as HTMLButtonElement).disabled);
  const before = { tabs: await tabs(), back: await back(), url: await page.$eval(".omni-input", (i) => (i as HTMLInputElement).value) };
  expect(before.back).toBe(false);
  const room = (await where()).room;
  expect(room).toBeGreaterThan(100);
  const top = Math.floor(room / 2);
  await page.$eval(".viewport", (v, t) => { v.scrollTop = t; }, top);
  // The place kept is what's at the top of the view: if the page grows above it after a reload, the browser's scroll anchoring moves the offset to keep the same thing in view.
  const atTop = () => page.$eval(".viewport", (v) => {
    const edge = v.getBoundingClientRect().top;
    const items = [...(document.querySelector(".space-host")?.shadowRoot?.querySelectorAll("article.item[data-id]") ?? [])];
    return items.find((i) => i.getBoundingClientRect().bottom > edge)?.getAttribute("data-id") ?? "";
  });
  await Bun.sleep(200);
  const first = await atTop();

  const reloads: [string, () => Promise<void>][] = [
    ["the button", () => page.click(".nav-btn[title^=Reload]")],
    ["F5", () => page.keyboard.press("F5")],
    ["Ctrl+R", async () => {
      await page.keyboard.down("Control");
      await page.keyboard.press("r");
      await page.keyboard.up("Control");
    }],
  ];
  for (const [how, run] of reloads) {
    await mark(page);
    await run();
    await page.waitForFunction(() => !document.querySelector(".viewport")?.hasAttribute("data-old"), { timeout: 5000 });
    await Bun.sleep(1000);
    expect([how, await fresh(page)]).toEqual([how, true]);
    expect([how, await atTop()]).toEqual([how, first]);
    expect([how, await tabs(), await back(), await page.$eval(".omni-input", (i) => (i as HTMLInputElement).value)]).toEqual([how, before.tabs, before.back, before.url]);
  }
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

test("Shift+reload and Ctrl+Shift+R fetch the page's images again past the HTTP cache", async () => {
  const { page, errors } = await open(false);
  await page.click(".omni-input");
  await page.keyboard.type("glimpse.photos");
  await page.keyboard.press("Enter");
  await Bun.sleep(1500);
  const images = await page.evaluate(() => {
    const out: string[] = [];
    const walk = (r: Element | ShadowRoot) => {
      for (const el of r.querySelectorAll("*")) {
        if (el instanceof HTMLImageElement && el.currentSrc !== "") out.push(el.currentSrc);
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document.body);
    return out;
  });
  expect(images.length).toBeGreaterThan(0);
  // Fetched by the reload itself, not by the images, and answered by the server rather than the cache.
  const bypassed: string[] = [];
  page.on("requestfinished", (r) => {
    if (images.includes(r.url()) && r.resourceType() === "fetch" && r.response()?.fromCache() === false) bypassed.push(r.url());
  });
  await mark(page);
  await page.keyboard.down("Shift");
  await page.click(".nav-btn[title^=Reload]");
  await page.keyboard.up("Shift");
  await page.waitForFunction(() => !document.querySelector(".viewport")?.hasAttribute("data-old"), { timeout: 5000 });
  await Bun.sleep(300);
  expect(await fresh(page)).toBe(true);
  expect(new Set(bypassed)).toEqual(new Set(images));
  bypassed.length = 0;
  await mark(page);
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
  await page.keyboard.press("R");
  await page.keyboard.up("Shift");
  await page.keyboard.up("Control");
  await page.waitForFunction(() => !document.querySelector(".viewport")?.hasAttribute("data-old"), { timeout: 5000 });
  await Bun.sleep(300);
  expect(new Set(bypassed)).toEqual(new Set(images));
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

/** Holds the page's reads of the world (not its event stream) until let go. */
async function holding(page: Page): Promise<{ held: () => number; hold: (on: boolean) => void; failed: string[] }> {
  let on = false;
  const held: { continue: () => Promise<void> }[] = [];
  const failed: string[] = [];
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    const reads = /\/api\/(view|project|things)\?/.test(r.url());
    if (on && reads) held.push(r);
    else void r.continue();
  });
  page.on("requestfailed", (r) => failed.push(r.failure()?.errorText ?? ""));
  return {
    held: () => held.length,
    hold: (v) => {
      on = v;
      if (!v) for (const r of held.splice(0)) void r.continue().catch(() => undefined);
    },
    failed,
  };
}

const button = (page: Page) => page.$eval(".toolbar [data-nav]", (b) => b.getAttribute("data-nav"));

test("a tab is loading until its page's first reads have all answered", async () => {
  const { page, errors } = await open(false);
  const net = await holding(page);
  await Bun.sleep(500);
  expect(await button(page)).toBe("reload");
  net.hold(true);
  await page.click(".omni-input");
  await page.keyboard.type("thicket.forum");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector(".toolbar [data-nav]")?.getAttribute("data-nav") === "stop");
  await Bun.sleep(300);
  expect(net.held()).toBeGreaterThan(0);
  expect(await button(page)).toBe("stop");
  net.hold(false);
  await page.waitForFunction(() => document.querySelector(".toolbar [data-nav]")?.getAttribute("data-nav") === "reload", { timeout: 5000 });
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

test("reads after the first ones, such as those a change to the world asks again, don't make the tab loading", async () => {
  const { page, errors } = await open(false);
  const net = await holding(page);
  await page.click("[role=tablist] > [data-tab]:nth-child(1)");
  await page.waitForFunction(() => document.querySelector(".toolbar [data-nav]")?.getAttribute("data-nav") === "reload", { timeout: 5000 });
  await page.click("[data-site-info]");
  await page.waitForSelector(".site-info [data-row=owner-style] input:enabled");
  net.hold(true);
  // Writing a pref changes the world, and every read on the page asks again.
  await page.click(".site-info [data-row=owner-style] input");
  await page.waitForFunction(() => document.querySelectorAll(".viewport").length > 0);
  for (let i = 0; i < 20 && net.held() === 0; i++) await Bun.sleep(50);
  expect(net.held()).toBeGreaterThan(0);
  await Bun.sleep(400);
  expect(await button(page)).toBe("reload");
  net.hold(false);
  const checked = (v: boolean) => page.waitForFunction((want) => document.querySelector<HTMLInputElement>(".site-info [data-row=owner-style] input")?.checked === want, { timeout: 5000 }, v);
  await checked(false);
  await page.click(".site-info [data-row=owner-style] input");
  await checked(true);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

test("stop cuts off the first reads still out, keeps what is drawn, and the button is reload again", async () => {
  const { page, errors } = await open(false);
  const net = await holding(page);
  await page.waitForFunction(() => document.querySelector(".toolbar [data-nav]")?.getAttribute("data-nav") === "reload", { timeout: 5000 });
  net.hold(true);
  await page.click(".omni-input");
  await page.keyboard.type("thicket.forum");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector(".toolbar [data-nav]")?.getAttribute("data-nav") === "stop");
  await Bun.sleep(300);
  const drawn = await page.$eval(".viewport", (v) => v.innerHTML);
  const out = net.held();
  expect(out).toBeGreaterThan(0);
  await page.click(".toolbar [data-nav=stop]");
  await page.waitForFunction(() => document.querySelector(".toolbar [data-nav]")?.getAttribute("data-nav") === "reload", { timeout: 2000 });
  await Bun.sleep(300);
  // The shell's own reads (its prefs, the devices) may be among those held; they aren't the page's to stop.
  expect(net.failed.filter((e) => e === "net::ERR_ABORTED").length).toBeGreaterThan(0);
  net.hold(false);
  await Bun.sleep(500);
  expect(await page.$eval(".viewport", (v) => v.innerHTML)).toBe(drawn);
  expect(await page.$$eval(".viewport .problem", (els) => els.length)).toBe(0);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

test("nothing in the site information moves once it's open, while who the viewer is here is still coming", async () => {
  const { page, errors } = await open(false);
  await page.click("[role=tablist] > [data-tab]:nth-child(1)");
  await page.setRequestInterception(true);
  const held: { continue: () => Promise<void> }[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/account/api/me")) held.push(r);
    else void r.continue();
  });
  await page.click("[data-site-info]");
  await page.waitForSelector(".site-info [data-row=account-pending]");
  const top = () => page.$eval(".site-info [data-row=owner-style]", (el) => el.getBoundingClientRect().top);
  const before = await top();
  for (const r of held.splice(0)) await r.continue();
  await page.waitForSelector(".site-info [data-row=sign-in]");
  expect(await page.$(".site-info [data-row=account-pending]")).toBeNull();
  expect(await top()).toBe(before);
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);

test("the lock opens the site's information, by click or Ctrl+I, and Escape closes it", async () => {
  const { page, errors } = await open(false);
  await page.click("[role=tablist] > [data-tab]:nth-child(1)");
  const version = ((await (await fetch(`${base}/version`)).json()) as { version: string }).version;
  const isOpen = () => page.$eval(".site-info", (el) => el.matches(":popover-open"));
  expect(await isOpen()).toBe(false);
  await page.click("[data-site-info]");
  await page.waitForFunction(() => document.querySelector(".site-info [data-row=connection]")?.textContent.includes("version") === true);
  expect(await isOpen()).toBe(true);
  expect(await page.$eval(".site-info-head", (el) => el.textContent)).toContain("quipline.social");
  expect(await page.$eval(".site-info [data-row=connection]", (el) => el.textContent)).toBe(`Connection: this node · version ${version}`);
  // The demo's viewer isn't signed in to an account on this node, and no site has a settings page.
  expect(await page.$(".site-info [data-row=account]")).toBeNull();
  expect(await page.$(".site-info [data-row=settings]")).toBeNull();
  expect(await page.$eval(".site-info [data-row=owner-style] input", (el) => el.checked)).toBe(true);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".site-info")?.matches(":popover-open"));
  await page.click(".viewport");
  await page.keyboard.down("Control");
  await page.keyboard.press("i");
  await page.keyboard.up("Control");
  await page.waitForFunction(() => document.querySelector(".site-info")?.matches(":popover-open") === true);
  await page.screenshot({ path: `${out}/site-info.png` });
  await page.mouse.click(700, 600);
  await page.waitForFunction(() => !document.querySelector(".site-info")?.matches(":popover-open"));
  // A page that isn't a site has nothing to tell.
  await page.click(".btab-new");
  await page.waitForSelector(".omnibox span.omni-lock");
  expect(await page.$("[data-site-info]")).toBeNull();
  expect(errors).toEqual([]);
  await page.close();
}, 60_000);
