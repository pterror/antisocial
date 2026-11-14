/**
 * The look editor in headless Chromium (CHROMIUM_PATH, from the flake's dev shell), on a page of
 * its own (`test/look-page.tsx`): the theme level, the colour picker by keyboard, typing and the
 * eyedropper, a box-model drag on the page, a forced hover state, what the policy drops shown in
 * place, clicks through the picker, and undo after a reload. Screenshots of each state go to
 * `SHOTS` (default ./screenshots/look).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir } from "node:fs/promises";
import puppeteer, { type Browser as Chromium, type Page } from "puppeteer-core";
import type { Server } from "bun";
import { bundleApp } from "../src/ui.ts";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const shots = process.env.SHOTS ?? "screenshots/look";
const root = new URL("..", import.meta.url).pathname;

let server: Server<undefined>;
let chromium: Chromium;
let base = "";

const HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>look</title>
<link rel="stylesheet" href="/chrome.css"><link rel="preload" as="fetch" href="/space.css" data-space-css crossorigin>
<style>body { overflow: auto; } .hosted-body { display: flex; min-block-size: 100vh; } .space-frame { flex: 1; }</style>
</head><body><div id="app"></div><script type="module" src="/app.js"></script></body></html>`;

beforeAll(async () => {
  await mkdir(shots, { recursive: true });
  const js = await bundleApp(false, "test/look-page.tsx");
  const files: Record<string, [string, string]> = {
    "/": [HTML, "text/html"],
    "/app.js": [js, "text/javascript"],
    "/chrome.css": [await Bun.file(`${root}public/chrome.css`).text(), "text/css"],
    "/space.css": [await Bun.file(`${root}public/space.css`).text(), "text/css"],
  };
  server = Bun.serve({
    port: 0,
    fetch: (req) => {
      const f = files[new URL(req.url).pathname];
      return f === undefined ? new Response("not found", { status: 404 }) : new Response(f[0], { headers: { "content-type": f[1] } });
    },
  });
  base = `http://localhost:${String(server.port)}`;
  chromium = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
}, 30_000);

afterAll(async () => {
  await chromium.close();
  await server.stop(true);
});

async function open(errors: string[]): Promise<Page> {
  const page = await chromium.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  page.on("pageerror", (e) => errors.push(e.message));
  // The fallback eyedropper (picking from the page) is what's tested; Chromium's own opens a native picker.
  await page.evaluateOnNewDocument(() => {
    Reflect.deleteProperty(window, "EyeDropper");
  });
  await page.goto(base);
  await page.waitForSelector(".look-editor");
  return page;
}

const shot = async (page: Page, name: string) => {
  await Bun.sleep(150);
  await page.screenshot({ path: `${shots}/${name}.png` });
};
/** The CSS view's text, without its placeholder. */
const source = (page: Page) =>
  page.$eval(".style-source .cm-content", (e) => {
    const copy = e.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(".cm-placeholder").forEach((p) => { p.remove(); });
    return [...copy.querySelectorAll(".cm-line")].map((l) => l.textContent).join("\n");
  });
/** A computed style of the first element in the space matching `sel`. */
const styleIn = (page: Page, sel: string, prop: string) =>
  page.evaluate(
    (s, p) => {
      const host = document.querySelector(".space-host");
      const el = host?.shadowRoot?.querySelector(s);
      return el ? getComputedStyle(el).getPropertyValue(p) : "";
    },
    sel,
    prop,
  );
const centreIn = (page: Page, sel: string) =>
  page.evaluate((s) => {
    const el = document.querySelector(".space-host")?.shadowRoot?.querySelector(s);
    if (!el) throw new Error(`nothing matches ${s}`);
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
const option = (name: string, label: string) => `.look-choice[data-name="${name}"] > button[title="${label}"]`;
const mod = process.platform === "darwin" ? "Meta" : "Control";
const chord = async (page: Page, key: "z" | "y", shift = false) => {
  await page.keyboard.down(mod);
  if (shift) await page.keyboard.down("Shift");
  await page.keyboard.press(key);
  if (shift) await page.keyboard.up("Shift");
  await page.keyboard.up(mod);
  await Bun.sleep(100);
};

test("the theme level: presets, accent and base, density, corners, fonts, background, motion, each live", async () => {
  const errors: string[] = [];
  const page = await open(errors);
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector(".look-editor");
  await shot(page, "01-theme-level");
  const bgBefore = await styleIn(page, ".space", "background-color");

  await page.click(option("presets", "Night"));
  await Bun.sleep(150);
  expect(await source(page)).toContain("color-scheme: dark");
  const bgNight = await styleIn(page, ".space", "background-color");
  expect(bgNight).not.toBe(bgBefore);
  await shot(page, "02-preset-night");

  await page.click(option("density", "Compact"));
  await page.click(option("fonts", "Code"));
  await page.focus('.look-slider[data-name="radius"] .look-slider-thumb');
  await page.keyboard.press("End");
  await page.click(option("backdrop", "Pattern"));
  await page.click(option("motion", "None"));
  await Bun.sleep(150);
  const css = await source(page);
  expect(css).toContain("--density: 0.7");
  expect(css).toContain("--radius: 28px");
  expect(css).toContain("--font: ui-monospace");
  expect(css).toContain("--backdrop: radial-gradient(");
  expect(css).toContain("--motion: 0");
  expect(parseFloat(await styleIn(page, ".item", "padding-top"))).toBeCloseTo(12 * 0.7, 2);
  expect(await styleIn(page, ".composer", "border-top-left-radius")).toBe("28px");
  expect(await styleIn(page, ".space", "background-image")).toContain("radial-gradient");
  expect(await page.$eval(option("presets", "Night"), (b) => b.getAttribute("aria-checked"))).toBe("false");
  await shot(page, "03-theme-changed");

  // The base colour, through its picker, typed.
  await page.click('.look-colour-field[data-name="base"] .look-colour');
  await page.waitForSelector(".look-popover:popover-open .look-picker");
  await page.click(".look-picker-text", { clickCount: 3 });
  await page.keyboard.type("#336699");
  await page.keyboard.press("Enter");
  await Bun.sleep(150);
  expect(await source(page)).toContain("--base: #336699");
  await shot(page, "04-base-picker");
  await page.keyboard.press("Escape");
  expect(errors).toEqual([]);
  await page.close();
}, 30_000);

test("the colour picker: area and strips by keyboard, alpha, formats, gamut, contrast, the eyedropper", async () => {
  const errors: string[] = [];
  const page = await open(errors);
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector(".look-editor");

  await page.click('.look-colour-field[data-name="accent"] .look-colour');
  await page.waitForSelector(".look-popover:popover-open .look-area-thumb");
  await page.click(".look-picker-text", { clickCount: 3 });
  await page.keyboard.type("#ff0066");
  await page.keyboard.press("Enter");
  await Bun.sleep(400);
  expect(await source(page)).toContain("--accent: #ff0066");
  expect(await styleIn(page, ".composer-submit", "background-color")).toBe("rgb(255, 0, 102)");

  // The area: down lowers lightness, one step a press; the thumb says so.
  const before = await page.$eval(".look-area-thumb", (t) => t.getAttribute("aria-valuetext"));
  await page.focus(".look-area-thumb");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
  const after = await page.$eval(".look-area-thumb", (t) => t.getAttribute("aria-valuetext"));
  expect(after).not.toBe(before);
  expect(await source(page)).not.toContain("--accent: #ff0066");

  // Alpha: ten percent less, written as 8-digit hex.
  await page.focus('.look-strip[data-name="alpha"] .look-strip-thumb');
  await page.keyboard.down("Shift");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.up("Shift");
  await Bun.sleep(100);
  expect(await source(page)).toMatch(/--accent: (#[0-9a-f]{6}e6|oklch\([^)]*\/ 0\.9\));/);

  // Formats: OKLCH, then a wide-gamut colour typed in, which the gamut line names.
  await page.click(option("format", "OKLCH"));
  await page.click(".look-picker-text", { clickCount: 3 });
  await page.keyboard.type("oklch(65% 0.27 29)");
  await page.keyboard.press("Enter");
  await Bun.sleep(100);
  expect(await source(page)).toContain("--accent: oklch(65% 0.27 29)");
  expect(await page.$eval(".look-gamut", (g) => g.getAttribute("data-gamut"))).toBe("p3");
  await shot(page, "05-picker-oklch-p3");

  // Hue by keyboard; Home goes to 0°.
  await page.focus('.look-strip[data-name="hue"] .look-strip-thumb');
  await page.keyboard.press("Home");
  expect(await page.$eval('.look-strip[data-name="hue"] .look-strip-thumb', (t) => t.getAttribute("aria-valuenow"))).toBe("0");

  // The eyedropper, from the page: the composer's button now has the accent.
  await page.click(".look-eyedropper");
  const at = await centreIn(page, ".title-name");
  await page.mouse.click(at.x, at.y);
  await Bun.sleep(150);
  expect(await page.$(".look-popover:popover-open")).not.toBeNull();
  const picked = await page.$eval(".look-picker-text", (i) => (i as HTMLInputElement).value);
  expect(picked).toStartWith("oklch(");
  await page.keyboard.press("Escape");
  await Bun.sleep(100);
  expect(await page.$(".look-popover:popover-open")).toBeNull();

  // Contrast: text colour of a picked element, against what it's seen on.
  const name = await centreIn(page, ".byline-name");
  await page.mouse.click(name.x, name.y);
  await page.waitForSelector('.look-colour-field[data-name="color"]');
  await page.click('.look-colour-field[data-name="color"] .look-colour');
  await page.waitForSelector(".look-popover:popover-open .look-contrast");
  const ratio = await page.$eval(".look-contrast dd b", (b) => b.textContent);
  expect(ratio).toMatch(/^\d+\.\d\d:1$/);
  expect(await page.$eval(".look-contrast div:last-child dd b", (b) => b.textContent)).toMatch(/^Lc -?\d+$/);
  await shot(page, "06-picker-contrast");
  expect(errors).toEqual([]);
  await page.close();
}, 30_000);

test("the element level: pick, a box drag on the page and on the diagram, corners, a forced hover, a drop shown in place", async () => {
  const errors: string[] = [];
  const page = await open(errors);
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector(".look-editor");

  // Hover names the hook; a press picks it and doesn't reach the page.
  const btn = await centreIn(page, ".reaction");
  await page.mouse.move(btn.x, btn.y);
  await page.waitForSelector('.pick-box[data-state="hover"] .pick-label');
  expect(await page.$eval(".pick-label", (l) => l.textContent)).toBe(".reaction");
  await page.mouse.click(btn.x, btn.y);
  await Bun.sleep(100);
  expect(await page.evaluate(() => window.clicks)).toBe(0);
  // Alt lets a click through, and so does Use page.
  await page.keyboard.down("Alt");
  await page.mouse.click(btn.x, btn.y);
  await page.keyboard.up("Alt");
  expect(await page.evaluate(() => window.clicks)).toBe(1);
  await page.click(option("pointer", "Use page"));
  await page.mouse.click(btn.x, btn.y);
  expect(await page.evaluate(() => window.clicks)).toBe(2);
  await page.click(option("pointer", "Pick"));
  await Bun.sleep(100);

  const item = await centreIn(page, ".item-foot");
  await page.mouse.click(item.x, item.y);
  await page.waitForSelector(".look-element");
  expect(await page.$eval(".look-target code", (c) => c.textContent)).toBe(".item-foot");
  // Widened to the item around it.
  await page.$$eval(".style-path button", (bs) => { bs.find((b) => b.textContent === ".item")?.click(); });
  await Bun.sleep(100);
  expect(await page.$eval(".look-target code", (c) => c.textContent)).toBe(".item");
  expect(await page.$$eval('.pick-box[data-state="selected"]', (b) => b.length)).toBe(3);
  await shot(page, "07-element-level");

  // Drag the padding's top handle 10px down: padding-top grows by 10.
  const was = parseFloat(await styleIn(page, ".item", "padding-top"));
  const h = await page.$eval('.look-handle[data-kind="padding"][data-side="top"]', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(h.x, h.y + 5, { steps: 3 });
  await page.mouse.move(h.x, h.y + 10, { steps: 3 });
  await page.mouse.up();
  await Bun.sleep(150);
  expect(await source(page)).toContain(`padding-top: ${String(was + 10)}px`);
  expect(parseFloat(await styleIn(page, ".item", "padding-top"))).toBe(was + 10);
  await shot(page, "08-box-drag-on-page");

  // With Shift, every side; one drag is one undo step.
  const h2 = await page.$eval('.look-handle[data-kind="padding"][data-side="left"]', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.keyboard.down("Shift");
  await page.mouse.move(h2.x, h2.y);
  await page.mouse.down();
  await page.mouse.move(h2.x + 4, h2.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await Bun.sleep(150);
  const left = parseFloat(await styleIn(page, ".item", "padding-left"));
  expect(parseFloat(await styleIn(page, ".item", "padding-right"))).toBe(left);
  expect(parseFloat(await styleIn(page, ".item", "padding-bottom"))).toBe(left);
  await chord(page, "z");
  expect(parseFloat(await styleIn(page, ".item", "padding-top"))).toBe(was + 10);
  await chord(page, "z", true);

  // The diagram's margin-bottom, dragged by its handle.
  const m = await page.$eval('.look-box-side[data-side="bottom"] .look-scrub[data-name="margin-bottom"] .look-scrub-handle', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(m.x, m.y);
  await page.mouse.down();
  await page.mouse.move(m.x + 16, m.y, { steps: 4 });
  await page.mouse.up();
  await Bun.sleep(150);
  expect(await source(page)).toContain("margin-bottom: 8px");
  expect(await styleIn(page, ".item", "margin-bottom")).toBe("8px");

  // A corner handle dragged inward rounds every corner.
  const c = await page.$eval('.look-corner-handle[data-corner="top-left"]', (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 12, c.y + 12, { steps: 4 });
  await page.mouse.up();
  await Bun.sleep(150);
  expect(await source(page)).toMatch(/border-radius: \d+px/);
  expect(await styleIn(page, ".item", "border-bottom-right-radius")).not.toBe("0px");
  await shot(page, "09-corners");

  // Hover, forced: the byline name's hover colour shows without a pointer over it.
  const name = await centreIn(page, ".byline-name");
  await page.mouse.click(name.x, name.y);
  await page.click(option("state", "Hover"));
  await page.click('.look-colour-field[data-name="color"] .look-colour');
  await page.waitForSelector(".look-popover:popover-open .look-picker-text");
  await page.click(".look-picker-text", { clickCount: 3 });
  await page.keyboard.type("#ff0066");
  await page.keyboard.press("Enter");
  await Bun.sleep(150);
  expect(await source(page)).toContain(".byline-name:hover {\n  color: #ff0066;");
  await page.mouse.move(5, 890);
  expect(await styleIn(page, ".byline-name", "color")).toBe("rgb(255, 0, 102)");
  await shot(page, "10-forced-hover");
  await page.keyboard.press("Escape");
  await page.click(option("state", "Normal"));
  await Bun.sleep(100);
  expect(await styleIn(page, ".byline-name", "color")).not.toBe("rgb(255, 0, 102)");

  // This one only.
  await page.click(option("scope", "This one"));
  expect(await page.$eval(".look-target code", (c) => c.textContent)).toBe('.item[data-id="m1"] .byline-name');

  // What the policy drops, said where it's set.
  await page.click(option("view", "CSS"));
  await page.click(".style-source .cm-content");
  await page.keyboard.down(mod);
  await page.keyboard.press("End");
  await page.keyboard.up(mod);
  await page.keyboard.type("\n.item-foot { background-color: url(https://evil.example/x) }");
  await Bun.sleep(150);
  const foot = await centreIn(page, ".item-foot");
  await page.mouse.click(foot.x, foot.y);
  await page.click(option("scope", "All .item-foot"));
  await page.waitForSelector('.look-colour-field[data-name="background-color"][data-dropped]');
  expect(await page.$eval('.look-colour-field[data-name="background-color"] .look-dropped', (d) => d.textContent)).toContain("would load something from elsewhere");
  await shot(page, "11-dropped-in-place");
  expect(errors).toEqual([]);
  await page.close();
}, 40_000);

test("undo and redo after a reload, past a publish", async () => {
  const errors: string[] = [];
  const page = await open(errors);
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector(".look-editor");
  await page.click(option("presets", "Moss"));
  await page.click(".look-publish-button");
  await page.waitForFunction(() => document.querySelector(".look-status")?.getAttribute("data-state") === "published");
  expect(await page.evaluate(() => window.published.length)).toBe(1);
  await page.click(option("density", "Roomy"));
  await Bun.sleep(100);
  expect(await page.$eval(".look-status", (s) => s.getAttribute("data-state"))).toBe("draft");
  const draft = await source(page);

  await page.reload();
  await page.waitForSelector(".look-editor");
  await Bun.sleep(150);
  await page.click(option("view", "CSS"));
  expect(await source(page)).toBe(draft);
  await page.click(option("view", "Theme"));
  await page.click(".look-undo");
  await Bun.sleep(100);
  await page.click(option("view", "CSS"));
  expect(await source(page)).not.toContain("--density");
  expect(await source(page)).toContain("--radius: 14px");
  // Back past the publish, then redo by keyboard.
  await page.click(".look-undo");
  await Bun.sleep(100);
  expect(await source(page)).toBe("");
  await page.click(".look-head h2");
  await chord(page, "z", true);
  expect(await source(page)).toContain("--radius: 14px");
  await chord(page, "y");
  expect(await source(page)).toContain("--density: 1.35");
  await shot(page, "12-after-reload");
  expect(errors).toEqual([]);
  await page.close();
}, 30_000);

test("a publish that fails says why beside Publish, and the draft stays a draft", async () => {
  const errors: string[] = [];
  const page = await open(errors);
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector(".look-editor");
  for (const reason of ["You aren't allowed to do that here: it takes write access, which you don't have.", "This node isn't answering. Check your connection, then try again."]) {
    await page.evaluate((r) => { window.refuse = { ok: false, reason: r }; }, reason);
    await page.click(option("presets", "Moss"));
    await page.click(".look-publish-button");
    await page.waitForFunction(() => document.querySelector(".look-status")?.getAttribute("data-state") === "failed");
    expect(await page.$eval(".look-publish [data-failed]", (e) => e.textContent)).toBe(reason);
    expect(await page.evaluate(() => window.published.length)).toBe(0);
    await page.click(option("density", "Roomy"));
    await Bun.sleep(100);
    expect(await page.$eval(".look-status", (s) => s.getAttribute("data-state"))).toBe("draft");
    expect(await page.$(".look-publish [data-failed]")).toBeNull();
  }
  await shot(page, "13-publish-failed");
  expect(errors).toEqual([]);
  await page.close();
}, 30_000);
