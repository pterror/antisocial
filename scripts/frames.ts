/**
 * Every frame across a server switch, a channel switch and a post on Roomful, headless: what each frame shows
 * (any "Loading" text, the widths of the space's navigation columns) recorded from
 * requestAnimationFrame, and the frames themselves from the browser's screencast, saved to
 * `OUT/frames/<step>/`. Exits non-zero if any frame shows "Loading" or the navigation's width
 * changes. Needs CHROMIUM_PATH, which the flake's dev shell sets.
 */
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer, { type CDPSession, type Page } from "puppeteer-core";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const out = `${process.env.OUT ?? "screenshots"}/frames`;

async function freePort(): Promise<number> {
  for (;;) {
    const port = 8800 + Math.floor(Math.random() * 100);
    try {
      const s = Bun.serve({ port, fetch: () => new Response() });
      await s.stop(true);
      return port;
    } catch {
      // taken; try another
    }
  }
}

/** In the page: records each frame's state until `__stopFrames()`, which returns them. */
const RECORDER = `
globalThis.__startFrames = () => {
  const frames = [];
  let on = true;
  const all = (sel) => {
    const found = [];
    const walk = (root) => { found.push(...root.querySelectorAll(sel)); for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot); };
    walk(document);
    return found;
  };
  const text = () => [document.body.innerText, ...all(".space-host").map((h) => h.shadowRoot?.textContent ?? "")].join("\\n");
  const width = (sel) => all(sel).map((e) => Math.round(e.getBoundingClientRect().width)).join(",");
  const tick = (t) => {
    if (!on) return;
    frames.push({ t: Math.round(t), loading: /Loading/.test(text()), nav: width(".space-nav"), spaces: width(".spaces"), channels: width(".channels"), hosts: all(".space-host").length });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  globalThis.__stopFrames = () => { on = false; return frames; };
};
`;

interface Frame {
  t: number;
  loading: boolean;
  nav: string;
  spaces: string;
  channels: string;
  hosts: number;
}

declare global {
  function __startFrames(): void;
  function __stopFrames(): Frame[];
  function deepAll(sel: string): HTMLElement[];
}

const DEEP = `
globalThis.deepAll = (sel) => {
  const out = [];
  const walk = (root) => { out.push(...root.querySelectorAll(sel)); for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot); };
  walk(document);
  return out;
};
`;

const problems: string[] = [];

/** Records frames and screencast images while `action` runs and the page settles. */
async function across(page: Page, cdp: CDPSession, step: string, action: () => Promise<void>): Promise<void> {
  const dir = `${out}/${step}`;
  await mkdir(dir, { recursive: true });
  let n = 0;
  const saving: Promise<void>[] = [];
  const onFrame = (f: { data: string; sessionId: number }) => {
    const name = `${dir}/${String(n++).padStart(3, "0")}.png`;
    saving.push(writeFile(name, Buffer.from(f.data, "base64")));
    void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId });
  };
  cdp.on("Page.screencastFrame", onFrame);
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  await page.evaluate(() => { __startFrames(); });
  await action();
  await Bun.sleep(1500);
  const frames = await page.evaluate(() => __stopFrames());
  await cdp.send("Page.stopScreencast");
  cdp.off("Page.screencastFrame", onFrame);
  await Promise.all(saving);
  await writeFile(`${dir}/frames.json`, JSON.stringify(frames, null, 1));
  const loading = frames.filter((f) => f.loading);
  const widths = new Set(frames.filter((f) => f.spaces !== "").map((f) => `${f.spaces}|${f.channels}`));
  console.log(`${step}: ${String(frames.length)} frames, ${String(n)} images; loading in ${String(loading.length)}; nav widths ${[...widths].join(" ; ")}; hosts ${[...new Set(frames.map((f) => f.hosts))].join(",")}`);
  if (loading.length > 0) problems.push(`${step}: ${String(loading.length)} frame(s) show "Loading" (first at ${String(loading[0]?.t)} ms)`);
  if (widths.size > 1) problems.push(`${step}: the navigation's width changed across frames (${[...widths].join(" ; ")})`);
  if (frames.some((f) => f.spaces === "")) problems.push(`${step}: ${String(frames.filter((f) => f.spaces === "").length)} frame(s) have no navigation drawn`);
}

async function main(): Promise<void> {
  const port = await freePort();
  const base = `http://localhost:${String(port)}`;
  const server = Bun.spawn(["bun", "run", "src/cli.ts", "demo"], { env: { ...process.env, PORT: String(port) }, stdout: "pipe", stderr: "inherit" });
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
  try {
    for (let i = 0; i < 150; i++) {
      if (await fetch(`${base}/api/devices`).then((r) => r.ok, () => false)) break;
      await Bun.sleep(200);
    }
    const page = await browser.newPage();
    await page.setViewport({ width: 1400, height: 900 });
    await page.evaluateOnNewDocument(DEEP + RECORDER);
    page.on("pageerror", (e) => problems.push(`page error: ${e instanceof Error ? e.message : String(e)}`));
    await page.goto(base);
    await page.waitForSelector("[data-tab]");
    const tabs = await page.$$("[data-tab]");
    await tabs[1]?.click();
    const drawn = (sel: string) => page.waitForFunction((s) => deepAll(s).length > 0, { timeout: 8000, polling: 100 }, sel);
    await drawn(".spaces-item:not([data-home])");
    await Bun.sleep(1500);
    const cdp = await page.createCDPSession();
    await across(page, cdp, "server-switch", async () => {
      await page.evaluate(() => { deepAll(".spaces-item:not([data-home])")[0]?.click(); });
    });
    await drawn(".channel[data-kind='place.channel']");
    await across(page, cdp, "channel-switch", async () => {
      await page.evaluate(() => { deepAll(".channel[data-kind='place.channel']")[1]?.click(); });
    });
    await across(page, cdp, "post", async () => {
      const box = await page.evaluate(() => {
        const r = deepAll(".composer .cm-content")[0]?.getBoundingClientRect();
        return r === undefined ? null : { x: r.left + 20, y: r.top + r.height / 2 };
      });
      if (box === null) throw new Error("no composer");
      await page.mouse.click(box.x, box.y);
      await page.keyboard.type("frame by frame");
      await page.keyboard.press("Enter");
    });
  } finally {
    await browser.close();
    server.kill();
  }
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log("every frame was the old view or the new one");
}

await main();
