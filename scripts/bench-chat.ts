/**
 * Times Roomful in a real browser, the same way for the app on the old server and for the one on the
 * new: opening a channel, sending, somebody else seeing it, moving between channels, and memory after
 * a while of that.
 *
 *   BROWSER_PATH=… bun run scripts/bench-chat.ts --old http://127.0.0.1:8792
 *   BROWSER_PATH=… bun run scripts/bench-chat.ts --new http://127.0.0.1:8791 --demo <what ui/demo.ts --out wrote>
 */
import { parseArgs } from "node:util";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import type { Demo } from "../ui/demo.ts";

const { values: o } = parseArgs({ options: { old: { type: "string" }, new: { type: "string" }, demo: { type: "string" }, times: { type: "string", default: "20" }, moves: { type: "string", default: "200" } } });
const base = o.old ?? o.new;
if (base === undefined) throw new Error("say --old or --new, and where it is");
const demo = o.demo === undefined ? null : ((await Bun.file(o.demo).json()) as Demo);
const times = Number(o.times);

/** What pages are asked: run in them, so nothing of the way there is counted. */
const inPage = `
  window.space = () => document.querySelector(".space-host")?.shadowRoot;
  // On screen, not only in the document: asked at each frame.
  window.once = (test) => new Promise((yes, no) => {
    const until = performance.now() + 15000;
    const look = () => { const v = test(); if (v) yes(performance.now()); else if (performance.now() > until) no(new Error("it never came: " + test)); else requestAnimationFrame(look); };
    look();
  });
  window.items = () => [...(space()?.querySelectorAll(".items-scroll article.item") ?? [])];
  window.has = (text) => items().some((i) => i.textContent.includes(text));
  window.channel = (name) => [...(space()?.querySelectorAll(".channels a") ?? [])].find((a) => a.textContent.includes(name));
`;

const middle = (n: number[]): number => n.toSorted((a, b) => a - b)[Math.floor(n.length / 2)] ?? NaN;
const worst = (n: number[]): number => n.toSorted((a, b) => a - b)[Math.floor(n.length * 0.95)] ?? NaN;
const say = (what: string, n: number[], unit = "ms") => { console.log(`${what.padEnd(48)} ${middle(n).toFixed(1).padStart(8)} ${unit}   95%: ${worst(n).toFixed(1)}`); };

async function open(browser: Browser, who: "priya" | "tomek"): Promise<Page> {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width: 1400, height: 850 });
  await page.evaluateOnNewDocument(inPage);
  await page.goto(`${base ?? ""}/`, { waitUntil: "networkidle2" });
  if (demo !== null) {
    const { account } = demo.accounts[who === "priya" ? 0 : 1] ?? {};
    await page.evaluate((a) => fetch("/sign-in/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: a }) }).then(() => undefined), account);
    await page.goto(`${base ?? ""}/https/roomful.chat/channels/${demo.places.pond ?? ""}/${demo.places.general ?? ""}`, { waitUntil: "networkidle2" });
  } else {
    await page.goto(`${base ?? ""}/https/roomful.chat/channels/@me`, { waitUntil: "networkidle2" });
    if (who !== "priya") {
      await page.click(".profile-btn");
      await page.evaluate(`once(() => document.querySelector("[data-device^=${who}]"))`);
      await page.evaluate(`document.querySelector("[data-device^=${who}]").click()`);
      await Bun.sleep(1500);
      await page.goto(`${base ?? ""}/https/roomful.chat/channels/@me`, { waitUntil: "networkidle2" });
      await Bun.sleep(1500);
    }
    await page.evaluate(`once(() => [...space().querySelectorAll(".spaces-item")].some((a) => a.title.includes("pond")))`);
    await page.evaluate(`[...space().querySelectorAll(".spaces-item")].find((a) => a.title.includes("pond")).click()`);
    await page.evaluate(`once(() => channel("general") && items().length > 0)`);
  }
  await page.evaluate(`once(() => items().length > 0)`);
  return page;
}

const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox", "--js-flags=--expose-gc"] });
try {
  const a = await open(browser, "priya");
  const b = await open(browser, "tomek");
  await Bun.sleep(1000);
  const address = a.url();

  /** From the navigation's start until messages are drawn, with their words. */
  const opening = async (page: Page): Promise<number> => {
    await page.goto(address, { waitUntil: "domcontentloaded" });
    return (await page.evaluate(`once(() => items().some((i) => i.textContent.trim() !== ""))`)) as number;
  };
  const again: number[] = [];
  for (let i = 0; i < times; i++) {
    again.push(await opening(a));
    await Bun.sleep(300);
  }
  say("opening a channel, been there before", again);
  // The same with nothing kept: the browser's cache and what the app keeps are emptied, who they are isn't.
  const cdp = await a.createCDPSession();
  const cold: number[] = [];
  for (let i = 0; i < times; i++) {
    await a.goto("about:blank");
    await cdp.send("Network.clearBrowserCache");
    await cdp.send("Storage.clearDataForOrigin", { origin: new URL(base).origin, storageTypes: o.old === undefined ? "indexeddb,service_workers,cache_storage" : "service_workers,cache_storage" });
    cold.push(await opening(a));
    await Bun.sleep(300);
  }
  say("opening a channel, nothing kept", cold);
  await a.evaluate(`once(() => space().querySelector(".composer .cm-content"))`);
  await b.evaluate(`once(() => space().querySelector(".composer .cm-content"))`);

  // Whoever has unread messages starts at the first of them; both go to the newest, where what comes is seen.
  const toEnd = `(() => { const s = space().querySelector(".items-scroll"); s.scrollTop = s.scrollHeight; })()`;
  for (const p of [a, b]) for (let i = 0; i < 5; i++) { await p.evaluate(toEnd); await Bun.sleep(300); }
  const own: number[] = [];
  const other: number[] = [];
  for (let i = 0; i < times; i++) {
    const text = `measured ${String(i)} ${crypto.randomUUID().slice(0, 8)}`;
    await a.evaluate(`space().querySelector(".composer .cm-content").focus()`);
    await a.keyboard.type(text);
    await a.evaluate(`window.sent = new Promise((yes) => addEventListener("keydown", (e) => { if (e.key === "Enter") { const t = e.timeStamp; requestAnimationFrame(() => once(() => has(${JSON.stringify(text)})).then((seen) => yes({ at: performance.timeOrigin + t, took: seen - t }))); } }, { capture: true, once: true })); undefined`);
    const there = b.evaluate(`once(() => has(${JSON.stringify(text)})).then((t) => performance.timeOrigin + t)`) as Promise<number>;
    await a.keyboard.press("Enter");
    const sent = (await a.evaluate("window.sent")) as { at: number; took: number };
    own.push(sent.took);
    other.push((await there) - sent.at);
    await Bun.sleep(200);
  }
  say("sending, until the sender sees it", own);
  say("sending, until somebody else sees it", other);

  /** Clicks a channel and waits until what's in it is drawn and nothing else is. */
  const move = (name: string, text: string, not: string) => a.evaluate(`(async () => { const t = performance.now(); channel(${JSON.stringify(name)}).click(); return (await once(() => has(${JSON.stringify(text)}) && !has(${JSON.stringify(not)}))) - t; })()`) as Promise<number>;
  const first = [await move("games", "loser draws a heron", "roadtrip playlist")];
  await Bun.sleep(300);
  first.push(await move("music", "roadtrip playlist", "loser draws a heron"));
  say("going to a channel for the first time", first);
  const moves: number[] = [];
  const heap = async () => {
    await a.evaluate("gc()");
    const m = await a.metrics();
    return { js: (m.JSHeapUsedSize ?? 0) / 1e6, nodes: m.Nodes ?? 0, listeners: m.JSEventListeners ?? 0 };
  };
  await Bun.sleep(1000);
  const before = await heap();
  for (let i = 0; i < Number(o.moves) / 2; i++) {
    moves.push(await move("games", "loser draws a heron", "roadtrip playlist"));
    await Bun.sleep(50);
    moves.push(await move("music", "roadtrip playlist", "loser draws a heron"));
    await Bun.sleep(50);
  }
  say("going to a channel, been there before", moves);
  await Bun.sleep(8000);
  const after = await heap();
  console.log(`memory in the page: ${before.js.toFixed(1)} MB at first, ${after.js.toFixed(1)} MB after ${String(moves.length)} moves; nodes ${String(before.nodes)} then ${String(after.nodes)}; listeners ${String(before.listeners)} then ${String(after.listeners)}`);
} finally {
  await browser.close();
}
