/**
 * Records the key transitions headless, against a fresh demo server: every frame the compositor
 * draws (CDP screencast) into `OUT/motion/<name>/`, and a performance trace of each. Fails when a
 * transition has a main-thread task longer than a frame (16.7 ms); gaps between drawn frames are
 * reported. Needs CHROMIUM_PATH (the dev shell sets it).
 *
 * `BROWSE_PORT` picks the server's port (else one in 8900-8999 at random).
 */
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer, { type CDPSession, type Page } from "puppeteer-core";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const out = `${process.env.OUT ?? "screenshots"}/motion`;
const port = process.env.BROWSE_PORT === undefined ? 8900 + Math.floor(Math.random() * 100) : Number(process.env.BROWSE_PORT);
const base = `http://localhost:${String(port)}`;
/** One frame at 60 Hz, in ms. */
const FRAME_MS = 1000 / 60;

const server = Bun.spawn(["bun", "run", "src/cli.ts", "demo"], { env: { ...process.env, PORT: String(port) }, stdout: "pipe", stderr: "inherit" });

async function ready(): Promise<void> {
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`${base}/api/devices`)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(200);
  }
  throw new Error("the server didn't start");
}

const DEEP = `
globalThis.deepAll = (sel) => {
  const out = [];
  const walk = (root) => {
    out.push(...root.querySelectorAll(sel));
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
  };
  walk(document);
  return out;
};
`;
declare global {
  function deepAll(sel: string): HTMLElement[];
}

interface TraceEvent {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  pid: number;
  tid: number;
  args?: { name?: string };
}

interface Result {
  name: string;
  frames: number;
  longTasks: number[];
  gaps: number[];
}

const results: Result[] = [];
const problems: string[] = [];

/** Clicks the first drawn `sel` in any root at its middle, as a pointer would. */
let pressedAt: { x: number; y: number } | null = null;

async function press(page: Page, sel: string): Promise<void> {
  const box = await page.evaluate((s) => {
    const el = deepAll(s).find((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden");
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (box === null) throw new Error(`nothing drawn matches ${sel}`);
  pressedAt = box;
  await page.mouse.click(box.x, box.y);
}

/** Runs `act`, recording frames and a trace for `ms` from its start, and judges what it saw. */
async function record(page: Page, cdp: CDPSession, name: string, act: () => Promise<void>, ms = 1000): Promise<void> {
  const dir = `${out}/${name}`;
  await mkdir(dir, { recursive: true });
  pressedAt = null;
  const frames: { data: string; at: number }[] = [];
  const onFrame = (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
    frames.push({ data: f.data, at: f.metadata.timestamp ?? 0 });
    void cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId });
  };
  cdp.on("Page.screencastFrame", onFrame);
  await page.tracing.start({ categories: ["devtools.timeline", "disabled-by-default-devtools.timeline.frame", "toplevel"] });
  await cdp.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  await Bun.sleep(150);
  const start = performance.now();
  await act();
  await Bun.sleep(Math.max(0, ms - (performance.now() - start)));
  await cdp.send("Page.stopScreencast");
  cdp.off("Page.screencastFrame", onFrame);
  const trace = await page.tracing.stop();
  await Promise.all(frames.map((f, i) => writeFile(`${dir}/${String(i).padStart(3, "0")}.png`, Buffer.from(f.data, "base64"))));
  const events = trace === undefined ? [] : (JSON.parse(Buffer.from(trace).toString("utf8")) as { traceEvents: TraceEvent[] }).traceEvents;
  await writeFile(`${dir}/trace.json`, JSON.stringify({ traceEvents: events }));
  await writeFile(`${dir}/pressed.json`, JSON.stringify(pressedAt));
  const main = events.find((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain");
  const tasks = main === undefined ? [] : events.filter((e) => e.pid === main.pid && e.tid === main.tid && e.ph === "X" && (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask") && (e.dur ?? 0) > FRAME_MS * 1000);
  // Headless draws a frame only when something changed, so a gap is a drop only while something animates; they're reported, not judged.
  const draws = events.filter((e) => e.name === "DrawFrame").map((e) => e.ts / 1000).sort((a, b) => a - b);
  const gaps: number[] = [];
  draws.forEach((at, i) => {
    const before = draws[i - 1];
    if (before !== undefined && at - before > FRAME_MS * 2.5) gaps.push(Math.round(at - before));
  });
  const result: Result = { name, frames: frames.length, longTasks: tasks.map((t) => Math.round((t.dur ?? 0) / 100) / 10), gaps };
  results.push(result);
  if (result.longTasks.length > 0) problems.push(`${name}: main-thread tasks over a frame: ${result.longTasks.join(", ")} ms`);
}

async function main(): Promise<void> {
  await ready();
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  await page.evaluateOnNewDocument(DEEP);
  page.on("pageerror", (e) => problems.push(`page error: ${e instanceof Error ? e.message : String(e)}`));
  const cdp = await page.createCDPSession();
  await page.goto(base);
  await page.waitForFunction(() => deepAll(".item").length > 2, { timeout: 15000 });
  await Bun.sleep(1500);

  await record(page, cdp, "like", () => press(page, ".reaction[data-prop=like][aria-pressed=false]"));
  await record(page, cdp, "avatar-to-profile", () => press(page, ".byline-avatar .avatar"));
  await record(page, cdp, "back", () => page.click(".nav-btn[title^='Back']"));
  await page.waitForFunction(() => deepAll(".byline-time").length > 2, { timeout: 8000 });
  await Bun.sleep(600);
  await record(page, cdp, "post-to-detail", () => press(page, ".byline-time"));

  const tabs = await page.$$("[data-tab]");
  await tabs[1]?.click();
  await page.waitForFunction(() => deepAll(".spaces-item:not([data-home])").length > 0, { timeout: 8000 });
  await Bun.sleep(600);
  await record(page, cdp, "server-switch", () => press(page, ".spaces-item:not([data-home])"));
  await page.waitForFunction(() => deepAll(".space-trail .composer .cm-content").length > 0, { timeout: 8000 });
  await Bun.sleep(800);
  await record(page, cdp, "channel-switch", () => press(page, ".channel:not([aria-current])"));
  await Bun.sleep(600);
  await press(page, ".space-trail .composer .cm-content");
  await page.keyboard.type("a message that should rise in");
  await record(page, cdp, "message-enters", () => page.keyboard.press("Enter"));
  await record(page, cdp, "picker-open", async () => {
    await page.evaluate(() => { deepAll(".items li:last-child .item")[0]?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
    await press(page, ".items-scroll li:last-child .reaction-open");
  }, 700);
  await record(page, cdp, "picker-close", () => press(page, ".items-scroll li:last-child .reaction-open"), 600);

  await page.click(".omni-input");
  await page.keyboard.down("Control");
  await page.keyboard.press("a");
  await page.keyboard.up("Control");
  await page.keyboard.type("threadhouse.forum");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => deepAll(".sort-choice").length > 1 && deepAll(".item").length > 2, { timeout: 8000 });
  await Bun.sleep(800);
  await record(page, cdp, "sort-reorder", () => press(page, ".sort-choice:nth-child(3)"));

  await browser.close();
  await writeFile(`${out}/results.json`, JSON.stringify(results, null, 1));
  for (const r of results) console.log(`${r.name}: ${String(r.frames)} frames, long tasks [${r.longTasks.join(", ")}] ms, frame gaps [${r.gaps.join(", ")}] ms`);
  for (const p of problems) console.log(`PROBLEM ${p}`);
}

try {
  await main();
} catch (e) {
  problems.push(`stopped: ${e instanceof Error ? e.message : String(e)}`);
  for (const p of problems) console.log(`PROBLEM ${p}`);
} finally {
  server.kill();
}
process.exit(problems.length === 0 ? 0 : 1);
