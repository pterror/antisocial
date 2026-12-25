/**
 * Times Photoloop in a real browser, the same way for the app on the old server and for the one on
 * the new: opening the feed, a profile, a picture and stories, posting a picture, a follower seeing
 * it, liking, going down a long feed, and memory after a while of moving around.
 *
 *   BROWSER_PATH=… bun run scripts/bench-photos.ts --old http://127.0.0.1:8792
 *   BROWSER_PATH=… bun run scripts/bench-photos.ts --new http://127.0.0.1:8791 --demo <what ui/demo.ts --out wrote>
 *
 * It first posts `--fill` photos, twelve pictures over and over, as one the feed's owner follows,
 * going on from where it was before, so give both servers a world nothing else is done in. `--texts` then writes
 * so many posts without a picture on that person's page (new server only: the old one kept a page for
 * each site), so that few of the posts there are photos.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import puppeteer, { type Browser, type ElementHandle, type Page } from "puppeteer-core";
import type { Demo } from "../ui/demo.ts";

const { values: o } = parseArgs({ options: { old: { type: "string" }, new: { type: "string" }, demo: { type: "string" }, times: { type: "string", default: "15" }, moves: { type: "string", default: "60" }, fill: { type: "string", default: "200" }, texts: { type: "string", default: "0" }, only: { type: "string" } } });
const base = o.old ?? o.new;
if (base === undefined) throw new Error("say --old or --new, and where it is");
const demo = o.demo === undefined ? null : ((await Bun.file(o.demo).json()) as Demo);
if (o.new !== undefined && demo === null) throw new Error("say --demo, for whom to sign in as");
const times = Number(o.times);
const fill = Number(o.fill);
const does = (what: string) => o.only === undefined || o.only.split(",").includes(what);
const home = `${base}/https/photoloop.pics/`;

/** What pages are asked: run in them, so nothing of the way there is counted. */
const inPage = `
  window.space = () => document.querySelector(".space-host")?.shadowRoot;
  window.all = (what) => [...(space()?.querySelectorAll(what) ?? [])];
  window.once = (test, most = 60000) => new Promise((yes, no) => {
    const until = performance.now() + most;
    const look = () => { const v = test(); if (v) yes(performance.now()); else if (performance.now() > until) no(new Error("it never came: " + test)); else requestAnimationFrame(look); };
    look();
  });
  window.items = () => all(".space-items article.item[data-depth='0']");
  window.item = (text) => items().find((i) => i.textContent.includes(text));
  window.loaded = (img) => img != null && img.complete && img.naturalWidth > 0;
  window.photo = (e) => loaded(e?.querySelector(".item-photo img"));
  window.tiles = () => all(".gallery-open");
  window.nav = (name) => all(".site-nav a, .site-nav button").find((a) => (a.textContent + a.getAttribute("aria-label")).includes(name));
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
const pressure = async () => {
  for (const what of ["cpu", "io"]) console.log(`pressure ${what}: ${(await Bun.file(`/proc/pressure/${what}`).text()).split("\n")[0] ?? ""}`);
};

const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox", "--js-flags=--expose-gc"], protocolTimeout: 300_000 });
const files = mkdtempSync(join(tmpdir(), "photos-"));

/** A picture as big as a phone's, once scaled for the web: no two alike. */
async function picture(page: Page, name: string, hue: number): Promise<string> {
  const data = (await page.evaluate(`(async () => {
    const c = new OffscreenCanvas(1080, 1080);
    const g = c.getContext("2d");
    for (let i = 0; i < 1500; i++) { g.fillStyle = "hsl(" + (${String(hue)} + Math.random() * 60) + " 60% " + (20 + Math.random() * 60) + "%)"; g.beginPath(); g.arc(Math.random() * 1080, Math.random() * 1080, 5 + Math.random() * 60, 0, 7); g.fill(); }
    return btoa(Array.from(new Uint8Array(await (await c.convertToBlob({ type: "image/jpeg", quality: 0.8 })).arrayBuffer()), (x) => String.fromCharCode(x)).join(""));
  })()`)) as string;
  const path = join(files, `${name}.jpg`);
  await Bun.write(path, Buffer.from(data, "base64"));
  return path;
}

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
  await page.goto(home, { waitUntil: "networkidle2" });
  await page.evaluate(`once(() => items().length > 0)`);
  return page;
}

/** Shares a picture as the page's person does, and answers when, by the page's clock and everyone's, and how long until they see it there. */
async function share(page: Page, text: string, path: string): Promise<{ at: number; took: number }> {
  await page.evaluate(`nav("Create").click()`);
  await page.evaluate(`once(() => space().querySelector(".composer-dialog .cm-content"))`);
  await page.evaluate(`space().querySelector(".composer-dialog .cm-content").focus()`);
  await page.keyboard.type(text);
  const input = (await page.evaluateHandle(`space().querySelector(".composer-dialog input[type=file]")`)) as ElementHandle<HTMLInputElement>;
  await input.uploadFile(path);
  return (await page.evaluate(`(async () => {
    const t = performance.now();
    await once(() => { const b = space().querySelector(".composer-dialog .composer-submit"); return b !== null && !b.disabled; });
    space().querySelector(".composer-dialog .composer-submit").click();
    return { at: performance.timeOrigin + t, took: (await once(() => photo(item(${JSON.stringify(text)})))) - t };
  })()`)) as { at: number; took: number };
}

const FILLER = ", posted so that there is a long way down past these few photos of ponds";
/** Many photos, the way the app itself sends one: the old one's requests are taken down and sent again with other words, each with the picture, which there belongs to one post. */
async function filled(page: Page): Promise<void> {
  const from = (await page.evaluate(`1 + Math.max(-1, ...items().map((i) => Number(/filler (\\d+),/.exec(i.textContent)?.[1] ?? -1)))`)) as number;
  if (from >= fill) return;
  const bodies: string[] = [];
  let url = "";
  let attach = "";
  const bytes: string[] = [];
  const things: string[] = [];
  page.on("request", (r) => { if ((r.postData() ?? "").includes("filler first") && r.url().includes("/api/act")) { url = r.url(); bodies.push(r.postData() ?? ""); } if (r.url().includes("/api/attach")) attach = r.url(); });
  for (let i = 0; i < 12; i++) {
    const text = `filler first ${String(i)}.`;
    const path = await picture(page, `fill${String(i)}`, i * 30);
    bytes.push(Buffer.from(await Bun.file(path).arrayBuffer()).toString("base64"));
    await share(page, text, path);
    if (demo !== null) things.push(((await page.evaluate(`item(${JSON.stringify(text)}).querySelector(".item-photo img").src`)) as string).split("/").at(-1) ?? "");
    await Bun.sleep(300);
  }
  if (demo !== null) {
    await page.evaluate(`(async () => { const w = ${JSON.stringify(things)}; for (let i = ${String(from)}; i < ${String(fill)}; i++) { const o = await world.act("say", { place: world.person, text: "filler " + i + ${JSON.stringify(FILLER)}, with: [w[i % 12]] }).done; if (!o.ok) throw new Error(o.why); } })()`);
    return;
  }
  if (bodies.length !== 12) throw new Error(`took down ${String(bodies.length)} requests, not 12`);
  await page.evaluate(`window.fill = async (i) => {
    const r = await fetch(${JSON.stringify(url)}, { method: "POST", body: ${JSON.stringify(bodies)}[i % 12].replace(/filler first \\d+\\./, "filler " + i + ${JSON.stringify(FILLER)}) });
    if (!r.ok) throw new Error(String(r.status));
    const to = new URL(${JSON.stringify(attach)});
    to.searchParams.set("scope", (await r.json()).made);
    const up = await fetch(to, { method: "POST", body: Uint8Array.from(atob(${JSON.stringify(bytes)}[i % 12]), (c) => c.charCodeAt(0)) });
    if (!up.ok) throw new Error(String(up.status));
  }; undefined`);
  // One at a time: the old server is slow enough at them for one call to run out of its time.
  for (let i = from; i < fill; i++) await page.evaluate(`fill(${String(i)})`);
}

try {
  await pressure();
  const a = await open(browser, "priya");
  const b = await open(browser, "tomek");
  await filled(b);
  if (Number(o.texts) > 0 && demo !== null) await b.evaluate(`(async () => { for (let i = 0; i < ${o.texts}; i++) { const r = await world.act("say", { place: world.person, text: "only words " + i }).done; if (!r.ok) throw new Error(r.why); } })()`);
  await Bun.sleep(1500);
  // The profile's address, as the feed itself links to it.
  await a.goto(home, { waitUntil: "networkidle2" });
  await a.evaluate(`once(() => items().some((i) => i.textContent.includes("tomek")))`);
  await a.evaluate(`items().find((i) => i.querySelector(".byline-name")?.textContent.includes("tomek")).querySelector(".byline-name").click()`);
  await a.evaluate(`once(() => tiles().length > 0)`);
  const theirs = `${base}/https/${((await a.evaluate(`document.querySelector(".omni-input").value`)) as string).replace(/^.*https:\/\//, "")}`;

  /** From the navigation's start until the first picture is there. */
  const FEED = `items().length > 0 && photo(items()[0])`;
  const GRID = `tiles().length > 0 && loaded(tiles()[0].querySelector("img"))`;
  const opening = async (page: Page, address: string, there: string): Promise<number> => {
    await page.goto(address, { waitUntil: "domcontentloaded" });
    return (await page.evaluate(`once(() => ${there})`)) as number;
  };
  const cdp = await a.createCDPSession();
  const measured = async (what: string, address: string, there: string) => {
    const again: number[] = [];
    await opening(a, address, there);
    for (let i = 0; i < times; i++) { await Bun.sleep(300); again.push(await opening(a, address, there)); }
    say(`opening ${what}, been there before`, again);
    const cold: number[] = [];
    for (let i = 0; i < times; i++) {
      await a.goto("about:blank");
      await cdp.send("Network.clearBrowserCache");
      await cdp.send("Storage.clearDataForOrigin", { origin: new URL(base).origin, storageTypes: o.old === undefined ? "indexeddb,service_workers,cache_storage" : "service_workers,cache_storage" });
      cold.push(await opening(a, address, there));
      await Bun.sleep(300);
    }
    say(`opening ${what}, nothing kept`, cold);
  };
  if (does("open")) {
    await measured("the feed", home, FEED);
    await measured("a profile", theirs, GRID);
  }

  if (does("look")) {
    await opening(a, theirs, GRID);
    const looked: number[] = [];
    for (let i = 0; i < times; i++) {
      looked.push((await a.evaluate(`(async () => { const t = performance.now(); tiles()[${String(i)}].click(); return (await once(() => loaded(space().querySelector(".post-modal .item-photo img")))) - t; })()`)) as number);
      await Bun.sleep(150);
      await a.evaluate(`(async () => { space().querySelector(".post-modal-close").click(); await once(() => space().querySelector(".post-modal") === null); })()`);
    }
    say("opening a picture from the grid", looked);
    const told: number[] = [];
    for (let i = 0; i < times; i++) {
      await opening(a, home, `all(".story[data-story]").length > 0`);
      await Bun.sleep(300);
      told.push((await a.evaluate(`(async () => { const t = performance.now(); all(".story[data-story]")[0].click(); return (await once(() => loaded(space().querySelector(".story-image")))) - t; })()`)) as number);
    }
    say("opening stories", told);
  }

  if (does("post")) {
    await a.goto(home, { waitUntil: "networkidle2" });
    await b.goto(home, { waitUntil: "networkidle2" });
    const own: number[] = [];
    const other: number[] = [];
    const liked: number[] = [];
    const counted: number[] = [];
    for (let i = 0; i < times; i++) {
      const text = `measured ${String(i)} ${crypto.randomUUID().slice(0, 8)}`;
      const path = await picture(b, `m${String(i)}`, i * 20);
      const there = a.evaluate(`once(() => photo(item(${JSON.stringify(text)}))).then((t) => performance.timeOrigin + t)`) as Promise<number>;
      const sent = await share(b, text, path);
      own.push(sent.took);
      other.push((await there) - sent.at);
      await Bun.sleep(200);
      const told = b.evaluate(`once(() => item(${JSON.stringify(text)})?.querySelector(".reaction-count")?.textContent.trim() === "1").then((t) => performance.timeOrigin + t)`) as Promise<number>;
      const like = (await a.evaluate(`(async () => { const press = item(${JSON.stringify(text)}).querySelector(".reaction"); const t = performance.now(); press.click(); return { at: performance.timeOrigin + t, took: (await once(() => item(${JSON.stringify(text)})?.querySelector(".reaction")?.getAttribute("aria-pressed") === "true")) - t }; })()`)) as { at: number; took: number };
      liked.push(like.took);
      counted.push((await told) - like.at);
      await Bun.sleep(100);
    }
    say("posting a picture, until the writer sees it", own);
    say("posting a picture, until a follower sees it", other);
    say("liking, until it's marked", liked);
    say("liking, until the writer sees it counted", counted);
  }

  if (does("scroll") && fill > 0) {
    await a.goto(home, { waitUntil: "networkidle2" });
    /** Down the feed some way each frame, waiting where more has to come, until the first of the filling is there. */
    const down = (await a.evaluate(`(async () => {
      const s = scroller();
      const frames = [];
      const t = performance.now();
      let last = t;
      while (item("filler 0,") === undefined) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now();
        frames.push(now - last);
        last = now;
        s.scrollTop += 300;
        if (now - t > 60000) break;
      }
      return { took: last - t, frames, drawn: items().length, whole: item("filler 0,") !== undefined };
    })()`)) as { took: number; frames: number[]; drawn: number; whole: boolean };
    if (!down.whole) console.log("it stopped before the oldest of them, with nothing more coming");
    console.log(`${`down ${String(fill)} photos, 300 px a frame`.padEnd(52)} ${down.took.toFixed(0).padStart(8)} ms   frames: middle ${middle(down.frames).toFixed(1)}, 95% ${worst(down.frames).toFixed(1)}, longest ${Math.max(...down.frames).toFixed(0)}; ${String(down.frames.filter((f) => f > 50).length)} over 50 ms; ${String(down.drawn)} photos in the document`);
  }

  if (does("move")) {
    // Somebody to go to from the top of the feed.
    await share(b, `here ${crypto.randomUUID().slice(0, 8)}`, await picture(b, "here", 90));
    await a.goto(home, { waitUntil: "networkidle2" });
    await a.evaluate(`once(() => items()[0]?.querySelector(".byline-name")?.textContent.includes("tomek"))`);
    const heap = async () => {
      await a.evaluate("gc()");
      const m = await a.metrics();
      return { js: (m.JSHeapUsedSize ?? 0) / 1e6, nodes: m.Nodes ?? 0, listeners: m.JSEventListeners ?? 0 };
    };
    const toProfile = () => a.evaluate(`(async () => { const t = performance.now(); items().find((i) => i.querySelector(".byline-name")?.textContent.includes("tomek")).querySelector(".byline-name").click(); return (await once(() => ${GRID})) - t; })()`) as Promise<number>;
    const toHome = () => a.evaluate(`(async () => { const t = performance.now(); nav("Home").click(); return (await once(() => tiles().length === 0 && ${FEED})) - t; })()`) as Promise<number>;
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
    say("going back to the feed", homes);
    await Bun.sleep(8000);
    const after = await heap();
    console.log(`memory in the page: ${before.js.toFixed(1)} MB at first, ${after.js.toFixed(1)} MB after ${String(profiles.length + homes.length)} moves; nodes ${String(before.nodes)} then ${String(after.nodes)}; listeners ${String(before.listeners)} then ${String(after.listeners)}`);
  }
  await pressure();
} finally {
  rmSync(files, { recursive: true, force: true });
  await browser.close();
}
