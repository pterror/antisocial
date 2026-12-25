/**
 * Times Quipline in a real browser, the same way for the app on the old server and for the one on the
 * new: opening the timeline and a profile, posting, a follower seeing it, liking, going down a long
 * timeline, and memory after a while of moving around.
 *
 *   BROWSER_PATH=… bun run scripts/bench-posts.ts --old http://127.0.0.1:8792
 *   BROWSER_PATH=… bun run scripts/bench-posts.ts --new http://127.0.0.1:8791 --demo <what ui/demo.ts --out wrote>
 *
 * It first writes `--fill` posts as one the timeline's owner follows, unless it did before, so give
 * both servers a world nothing else is done in.
 */
import { parseArgs } from "node:util";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import type { Demo } from "../ui/demo.ts";

const { values: o } = parseArgs({ options: { old: { type: "string" }, new: { type: "string" }, demo: { type: "string" }, times: { type: "string", default: "15" }, moves: { type: "string", default: "120" }, fill: { type: "string", default: "300" } } });
const base = o.old ?? o.new;
if (base === undefined) throw new Error("say --old or --new, and where it is");
const demo = o.demo === undefined ? null : ((await Bun.file(o.demo).json()) as Demo);
const times = Number(o.times);
const fill = Number(o.fill);

/** What pages are asked: run in them, so nothing of the way there is counted. */
const inPage = `
  window.space = () => document.querySelector(".space-host")?.shadowRoot;
  window.once = (test, most = 60000) => new Promise((yes, no) => {
    const until = performance.now() + most;
    const look = () => { const v = test(); if (v) yes(performance.now()); else if (performance.now() > until) no(new Error("it never came: " + test)); else requestAnimationFrame(look); };
    look();
  });
  window.items = () => [...(space()?.querySelectorAll(".space-items article.item") ?? [])];
  window.has = (text) => items().some((i) => i.textContent.includes(text));
  window.item = (text) => items().find((i) => i.textContent.includes(text));
  window.nav = (name) => [...(space()?.querySelectorAll(".site-nav a") ?? [])].find((a) => a.textContent.includes(name));
  window.profile = () => space()?.querySelector(".profile-name")?.textContent;
  window.scroller = () => {
    let e = items()[0];
    while (e) {
      if (e instanceof Element && e.scrollHeight > e.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
      e = e instanceof ShadowRoot ? e.host : (e.assignedSlot ?? e.parentNode);
    }
    return document.scrollingElement;
  };
`;

const middle = (n: number[]): number => n.toSorted((a, b) => a - b)[Math.floor(n.length / 2)] ?? NaN;
const worst = (n: number[]): number => n.toSorted((a, b) => a - b)[Math.floor(n.length * 0.95)] ?? NaN;
const say = (what: string, n: number[], unit = "ms") => { console.log(`${what.padEnd(52)} ${middle(n).toFixed(1).padStart(8)} ${unit}   95%: ${worst(n).toFixed(1)}`); };

async function open(browser: Browser, who: "priya" | "tomek"): Promise<Page> {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1400, height: 850 });
  await page.evaluateOnNewDocument(inPage);
  await page.goto(`${base ?? ""}/`, { waitUntil: "networkidle2" });
  if (demo !== null) {
    const { account } = demo.accounts[who === "priya" ? 0 : 1] ?? {};
    await page.evaluate((a) => fetch("/sign-in/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: a }) }).then(() => undefined), account);
  } else if (who !== "priya") {
    await page.click(".profile-btn");
    await page.evaluate(`once(() => document.querySelector("[data-device^=${who}]"))`);
    await page.evaluate(`document.querySelector("[data-device^=${who}]").click()`);
    await Bun.sleep(1500);
  }
  await page.goto(`${base ?? ""}/https/quipline.social/`, { waitUntil: "networkidle2" });
  await page.evaluate(`once(() => items().length > 0)`);
  return page;
}

/** Writes a post as the page's person does, and answers how long until they see it. */
async function post(page: Page, text: string): Promise<{ at: number; took: number }> {
  await page.evaluate(`once(() => space().querySelector(".space-lead .cm-content"))`);
  await page.evaluate(`space().querySelector(".space-lead .cm-content").focus()`);
  await page.keyboard.type(text);
  return (await page.evaluate(`(async () => {
    const send = space().querySelector(".space-lead .composer-submit");
    await once(() => !send.disabled);
    const t = performance.now();
    send.click();
    return { at: performance.timeOrigin + t, took: (await once(() => has(${JSON.stringify(text)}))) - t };
  })()`)) as { at: number; took: number };
}

/** Many posts, the way the app itself sends one: the old one's request is taken down and sent again with other words. */
async function filled(page: Page): Promise<void> {
  if (fill === 0 || (await page.evaluate(`has("filler")`)) === true) return;
  if (demo !== null) {
    await page.evaluate(`(async () => { for (let i = 0; i < ${String(fill)}; i++) { const o = await world.act("say", { place: world.person, text: "filler " + i + ", written so that there is a long way down past these few words about ponds" }).done; if (!o.ok) throw new Error(o.why); } })()`);
    return;
  }
  const sent = new Promise<{ url: string; body: string }>((yes) => { page.on("request", (r) => { if (r.url().includes("/api/act") && (r.postData() ?? "").includes("filler first")) yes({ url: r.url(), body: r.postData() ?? "" }); }); });
  await post(page, "filler first");
  const { url, body } = await sent;
  await page.evaluate(`(async () => { for (let i = 0; i < ${String(fill)}; i++) { const r = await fetch(${JSON.stringify(url)}, { method: "POST", body: ${JSON.stringify(body)}.replace("filler first", "filler " + i + ", written so that there is a long way down past these few words about ponds") }); if (!r.ok) throw new Error(String(r.status)); } })()`);
}

const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox", "--js-flags=--expose-gc"], protocolTimeout: 300_000 });
try {
  const a = await open(browser, "priya");
  const b = await open(browser, "tomek");
  await filled(b);
  await Bun.sleep(2000);
  const home = `${base}/https/quipline.social/`;

  /** From the navigation's start until posts are drawn, with their words. */
  const opening = async (page: Page, address: string): Promise<number> => {
    await page.goto(address, { waitUntil: "domcontentloaded" });
    return (await page.evaluate(`once(() => items().some((i) => i.textContent.trim() !== ""))`)) as number;
  };
  const cdp = await a.createCDPSession();
  const measured = async (what: string, address: string) => {
    const again: number[] = [];
    await opening(a, address);
    for (let i = 0; i < times; i++) { await Bun.sleep(300); again.push(await opening(a, address)); }
    say(`opening ${what}, been there before`, again);
    const cold: number[] = [];
    for (let i = 0; i < times; i++) {
      await a.goto("about:blank");
      await cdp.send("Network.clearBrowserCache");
      await cdp.send("Storage.clearDataForOrigin", { origin: new URL(base).origin, storageTypes: o.old === undefined ? "indexeddb,service_workers,cache_storage" : "service_workers,cache_storage" });
      cold.push(await opening(a, address));
      await Bun.sleep(300);
    }
    say(`opening ${what}, nothing kept`, cold);
  };
  await measured("the timeline", home);

  await b.goto(home, { waitUntil: "networkidle2" });
  const own: number[] = [];
  const other: number[] = [];
  const liked: number[] = [];
  const counted: number[] = [];
  for (let i = 0; i < times; i++) {
    const text = `measured ${String(i)} ${crypto.randomUUID().slice(0, 8)}`;
    const there = b.evaluate(`once(() => has(${JSON.stringify(text)})).then((t) => performance.timeOrigin + t)`) as Promise<number>;
    const sent = await post(a, text);
    own.push(sent.took);
    other.push((await there) - sent.at);
    await Bun.sleep(200);
    const told = a.evaluate(`once(() => item(${JSON.stringify(text)})?.querySelector(".reaction-count")?.textContent.trim() === "1").then((t) => performance.timeOrigin + t)`) as Promise<number>;
    const like = (await b.evaluate(`(async () => { const press = item(${JSON.stringify(text)}).querySelector(".reaction"); const t = performance.now(); press.click(); return { at: performance.timeOrigin + t, took: (await once(() => item(${JSON.stringify(text)})?.querySelector(".reaction")?.getAttribute("aria-pressed") === "true")) - t }; })()`)) as { at: number; took: number };
    liked.push(like.took);
    counted.push((await told) - like.at);
    await Bun.sleep(100);
  }
  say("posting, until the writer sees it", own);
  say("posting, until a follower sees it", other);
  say("liking, until it's marked", liked);
  say("liking, until the writer sees it counted", counted);

  if (fill > 0) {
    await a.goto(home, { waitUntil: "networkidle2" });
    /** Down the timeline a screen each few frames, waiting where more has to come, until the first of the filling is there. */
    const down = (await a.evaluate(`(async () => {
      const s = scroller();
      const frames = [];
      const t = performance.now();
      let last = t;
      while (!has("filler 0,")) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        frames.push(now - last);
        last = now;
        s.scrollTop += 300;
        if (now - t > 30000) break;
      }
      return { took: last - t, frames, drawn: items().length, whole: has("filler 0,") };
    })()`)) as { took: number; frames: number[]; drawn: number; whole: boolean };
    if (!down.whole) console.log("it stopped before the oldest of them, with nothing more coming");
    console.log(`${`down ${String(fill)} posts, 300 px a frame`.padEnd(52)} ${down.took.toFixed(0).padStart(8)} ms   frames: middle ${middle(down.frames).toFixed(1)}, 95% ${worst(down.frames).toFixed(1)}, longest ${Math.max(...down.frames).toFixed(0)}; ${String(down.frames.filter((f) => f > 50).length)} over 50 ms; ${String(down.drawn)} posts in the document`);
  }

  // Somebody to go to from the top of the timeline.
  const top = `here ${crypto.randomUUID().slice(0, 8)}`;
  await post(b, top);
  await a.goto(home, { waitUntil: "networkidle2" });
  await a.evaluate(`once(() => nav("Home") && has(${JSON.stringify(top)}))`);
  const heap = async () => {
    await a.evaluate("gc()");
    const m = await a.metrics();
    return { js: (m.JSHeapUsedSize ?? 0) / 1e6, nodes: m.Nodes ?? 0, listeners: m.JSEventListeners ?? 0 };
  };
  const toProfile = () => a.evaluate(`(async () => { const t = performance.now(); items().find((i) => i.querySelector(".byline-name")?.textContent.includes("tomek")).querySelector(".byline-name").click(); return (await once(() => profile() === "tomek" && items().length > 0)) - t; })()`) as Promise<number>;
  const toHome = () => a.evaluate(`(async () => { const t = performance.now(); nav("Home").click(); return (await once(() => profile() === undefined && space().querySelector(".space-lead .cm-content") && items().length > 0)) - t; })()`) as Promise<number>;
  say("going to a profile for the first time", [await toProfile()]);
  await Bun.sleep(300);
  await toHome();
  await Bun.sleep(1000);
  const before = await heap();
  const profiles: number[] = [];
  const homes: number[] = [];
  for (let i = 0; i < Number(o.moves) / 2; i++) {
    profiles.push(await toProfile());
    await Bun.sleep(50);
    homes.push(await toHome());
    await Bun.sleep(50);
  }
  say("going to a profile, been there before", profiles);
  say("going back to the timeline", homes);
  await Bun.sleep(8000);
  const after = await heap();
  console.log(`memory in the page: ${before.js.toFixed(1)} MB at first, ${after.js.toFixed(1)} MB after ${String(profiles.length + homes.length)} moves; nodes ${String(before.nodes)} then ${String(after.nodes)}; listeners ${String(before.listeners)} then ${String(after.listeners)}`);
} finally {
  await browser.close();
}
