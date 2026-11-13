/**
 * Click through every app in a headless browser as a user would, against a fresh server, saving a
 * screenshot per step to `OUT` (default ./screenshots) and failing on any page error. Needs
 * CHROMIUM_PATH, which the flake's dev shell sets.
 */
import { mkdir } from "node:fs/promises";
import puppeteer, { type Page } from "puppeteer-core";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const out = process.env.OUT ?? "screenshots";
const port = 8800 + Math.floor(Math.random() * 100);
const base = `http://localhost:${String(port)}`;

const server = Bun.spawn(["bun", "run", "src/main.ts"], { env: { ...process.env, PORT: String(port) }, stdout: "pipe", stderr: "inherit" });
const ready = async () => {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/api/devices`)).ok) return;
    } catch {
      // not up yet
    }
    await Bun.sleep(200);
  }
  throw new Error("the server didn't start");
};

const problems: string[] = [];
const log: string[] = [];

async function shot(page: Page, name: string): Promise<void> {
  await Bun.sleep(400);
  await page.screenshot({ path: `${out}/${name}.png` });
  log.push(`shot ${name}`);
}

async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await Bun.sleep(500);
}

async function text(page: Page, selector: string): Promise<string> {
  return page.$eval(selector, (el) => el.textContent);
}

async function expectText(page: Page, needle: string, what: string): Promise<void> {
  const found = await page.waitForFunction((n) => document.body.innerText.includes(n), { timeout: 5000 }, needle).then(
    () => true,
    () => false,
  );
  if (!found) problems.push(`${what}: "${needle}" never appeared`);
  else log.push(`ok ${what}`);
}

/** Click the first `selector` whose text is `wanted` (or includes it), found when clicking, so live re-renders can't leave a stale handle. */
async function clickText(page: Page, selector: string, wanted: string, exact = false): Promise<void> {
  const ok = await page.waitForFunction(
    (sel, w, ex) => {
      const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => (ex ? e.innerText.trim() === w : e.innerText.includes(w)));
      el?.click();
      return el !== undefined;
    },
    { timeout: 5000 },
    selector,
    wanted,
    exact,
  ).then(
    () => true,
    () => false,
  );
  if (!ok) throw new Error(`no ${selector} with text ${wanted}`);
  await Bun.sleep(400);
}

async function main(): Promise<void> {
  await mkdir(out, { recursive: true });
  await ready();
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  page.on("pageerror", (e) => problems.push(`page error: ${e instanceof Error ? e.message : String(e)}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  await page.goto(`${base}/#/home`);
  await page.waitForSelector(".post");
  await shot(page, "1-timeline");

  // Timeline: compose, like, open the thread, reply.
  await page.click("#compose");
  await page.keyboard.type("hello from a real browser");
  await page.click(".compose .primary");
  await expectText(page, "hello from a real browser", "timeline post appears");
  const firstLike = await page.$("[data-like]");
  await firstLike?.click();
  await Bun.sleep(400);
  await page.click(".post .post-text");
  await page.waitForSelector(".post.big");
  await page.click(".compose textarea");
  await page.keyboard.type("replying from the thread view");
  await page.keyboard.down("Control");
  await page.keyboard.press("Enter");
  await page.keyboard.up("Control");
  await expectText(page, "replying from the thread view", "reply appears in thread");
  await shot(page, "2-thread");

  // Profile and follow.
  await go(page, "#/home");
  await page.waitForSelector(".post .name");
  await page.click(".post .name");
  await page.waitForSelector(".profile-name");
  await shot(page, "3-profile");

  // Chat: a server, a channel, a message, a thread.
  await go(page, "#/chat");
  await page.waitForSelector(".rail-item");
  const rail = await page.$$(".rail-item");
  await rail[1]?.click();
  await page.waitForSelector(".chan");
  await expectText(page, "welcome to the hangout!", "channel history loads");
  await page.click(".chat-input");
  await page.keyboard.type("typing in #general from the browser");
  await page.keyboard.press("Enter");
  await expectText(page, "typing in #general from the browser", "chat message appears");
  await shot(page, "4-chat");
  const threadButton = await page.$(".thread-link");
  await threadButton?.click();
  await page.waitForSelector(".thread-panel .chat-input");
  await page.click(".thread-panel .chat-input");
  await page.keyboard.type("thread reply from the browser");
  await page.keyboard.press("Enter");
  await expectText(page, "thread reply from the browser", "thread reply appears");
  await shot(page, "5-chat-thread");
  await page.keyboard.press("Escape");
  const channels = await page.$$(".chan");
  await channels[1]?.click();
  await expectText(page, "noughts and crosses", "game embed in #games");
  await shot(page, "6-chat-games");

  // DMs.
  await go(page, "#/chat/dm");
  await page.waitForSelector(".chan");
  await page.waitForSelector('.chan[title="bob"]');
  await page.click('.chan[title="bob"]');
  await expectText(page, "did you see carol's heron", "DM history loads");
  await shot(page, "7-dm");

  // Forum: vote, open a post, comment.
  await go(page, "#/forum");
  await page.waitForSelector(".forum-post");
  await shot(page, "8-forum");
  const voted = await page.$eval(".forum-post", (el) => el.getAttribute("data-id") ?? "");
  const before = await text(page, `.forum-post[data-id="${voted}"] .score`);
  await page.click(".forum-post .up");
  await Bun.sleep(1500);
  const after = await text(page, `.forum-post[data-id="${voted}"] .score`);
  if (before === after) problems.push(`voting didn't change the score (${before})`);
  log.push(`vote: ${before} -> ${after}`);
  await page.click(".forum-post-main");
  await page.waitForSelector(".post-page");
  await page.click(".forum-reply textarea");
  await page.keyboard.type("commenting from the browser");
  await page.click(".forum-reply .primary");
  await expectText(page, "commenting from the browser", "forum comment appears");
  await shot(page, "9-forum-post");

  // Photos and stories, as bob (who follows carol).
  await go(page, "#/photos");
  await page.select("select[data-persona]", ...(await page.$$eval("select[data-persona] option", (os) => os.map((o) => o.value).slice(0, 1))));
  await page.select("select", "bob's laptop");
  await page.waitForSelector(".photo-img", { timeout: 5000 }).catch(() => problems.push("no photos as bob"));
  await Bun.sleep(800);
  const loaded = await page.$$eval(".photo-img", (imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
  log.push(`photos loaded: ${String(loaded)}`);
  if (loaded === 0) problems.push("no photo image loaded");
  await shot(page, "10-photos");
  const story = await page.$(".story");
  if (story) {
    await story.click();
    await page.waitForSelector(".story-card");
    await shot(page, "11-story");
    await page.keyboard.press("Escape");
  } else problems.push("no stories bar for bob");

  // Notes, as alice again.
  await page.select("select", "alice's phone");
  await Bun.sleep(500);
  await go(page, "#/notes");
  await page.waitForSelector(".tree-row");
  await clickText(page, ".tree-link", "Projects");
  await clickText(page, ".tree-row.on .tree-toggle", "▸");
  await clickText(page, ".tree-link", "Antisocial network");
  await page.waitForSelector(".block textarea");
  await page.click(".block textarea");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await Bun.sleep(600);
  await page.keyboard.type("a new block typed in the browser");
  await page.keyboard.press("Tab");
  await Bun.sleep(600);
  await expectText(page, "Linked references", "backlinks panel");
  await shot(page, "12-notes");
  await go(page, "#/notes/graph");
  await page.waitForSelector(".graph circle");
  await shot(page, "13-graph");

  await browser.close();
}

try {
  await main();
} catch (e) {
  problems.push(`click-through stopped: ${e instanceof Error ? e.message : String(e)}`);
} finally {
  server.kill();
}
for (const l of log) console.log(l);
for (const p of problems) console.error(`PROBLEM ${p}`);
process.exit(problems.length > 0 ? 1 : 0);
