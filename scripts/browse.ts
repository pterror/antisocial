/**
 * Click through the browser and every site in it, headless, as a user would, against a fresh
 * server, saving a screenshot per step to `OUT` (default ./screenshots) and failing on any page
 * error or anything that doesn't happen. Needs CHROMIUM_PATH, which the flake's dev shell sets.
 */
import { mkdir } from "node:fs/promises";
import puppeteer, { type KeyInput, type Page } from "puppeteer-core";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const out = process.env.OUT ?? "screenshots";
const port = 8800 + Math.floor(Math.random() * 100);
const base = `http://localhost:${String(port)}`;

const server = Bun.spawn(["bun", "run", "src/main.ts"], { env: { ...process.env, PORT: String(port) }, stdout: "pipe", stderr: "inherit" });
const ready = async () => {
  for (let i = 0; i < 150; i++) {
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

async function expectText(page: Page, needle: string, what: string): Promise<void> {
  const found = await page.waitForFunction((n) => document.body.innerText.includes(n), { timeout: 6000 }, needle).then(
    () => true,
    () => false,
  );
  if (!found) problems.push(`${what}: "${needle}" never appeared`);
  else log.push(`ok ${what}`);
}

async function check(what: string, ok: boolean): Promise<void> {
  if (ok) log.push(`ok ${what}`);
  else problems.push(what);
  await Promise.resolve();
}

/** Click the first `selector` whose text includes `wanted`, found at click time so live re-renders can't leave a stale handle. */
async function clickText(page: Page, selector: string, wanted: string): Promise<void> {
  const ok = await page
    .waitForFunction(
      (sel, w) => {
        const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.innerText.includes(w));
        el?.click();
        return el !== undefined;
      },
      { timeout: 6000 },
      selector,
      wanted,
    )
    .then(
      () => true,
      () => false,
    );
  if (!ok) throw new Error(`no ${selector} with text ${wanted}`);
  await Bun.sleep(400);
}

const mod = process.platform === "darwin" ? "Meta" : "Control";

async function chord(page: Page, key: KeyInput, shift = false): Promise<void> {
  await page.keyboard.down(mod);
  if (shift) await page.keyboard.down("Shift");
  await page.keyboard.press(key);
  if (shift) await page.keyboard.up("Shift");
  await page.keyboard.up(mod);
  await Bun.sleep(300);
}

/** Type into the address bar the way a person does: Ctrl+L, type, Enter. */
async function address(page: Page, text: string): Promise<void> {
  await page.click(".viewport");
  await chord(page, "l");
  await page.keyboard.type(text);
  await Bun.sleep(200);
  await page.keyboard.press("Enter");
  await Bun.sleep(700);
}

const tabCount = (page: Page) => page.$$eval("[data-tab]", (ts) => ts.length);
const activeUrl = (page: Page) => page.$eval(".omni-input", (i) => (i as HTMLInputElement).value);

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
  await page.goto(base);
  await page.waitForSelector(".post");
  await shot(page, "01-browser-timeline");
  await check("tab is titled by the page", (await page.$eval(".btab.on .btab-title", (e) => e.textContent)).includes("murmur"));

  // Timeline: compose, like, open the thread, reply.
  await page.click("[data-editor=\"compose\"] .cm-content");
  await page.keyboard.type("hello from a real browser");
  await page.click(".compose .primary");
  await expectText(page, "hello from a real browser", "timeline post appears");
  await (await page.$("[data-like]"))?.click();
  await clickText(page, ".post-text", "hello from a real browser");
  await page.waitForSelector(".post.big");
  await check("the address bar shows the post's URL", (await activeUrl(page)).startsWith("https://murmur.social/post/"));
  await page.click(".compose .cm-content");
  await page.keyboard.type("replying from the thread view");
  await chord(page, "Enter");
  await expectText(page, "replying from the thread view", "reply appears in thread");
  await shot(page, "02-thread");
  await page.click(".nav-btn[title^='Back']");
  await page.waitForSelector("[data-editor=\"compose\"] .cm-content");
  await check("back returns to the timeline", (await activeUrl(page)) === "https://murmur.social/");
  await page.click(".nav-btn[title^='Forward']");
  await page.waitForSelector(".post.big");
  await check("forward goes to the thread again", (await activeUrl(page)).startsWith("https://murmur.social/post/"));

  // The second tab is the chat site: a server, a channel, a message, a thread.
  const tabs = await page.$$("[data-tab]");
  await tabs[1]?.click();
  await page.waitForFunction(() => document.querySelectorAll(".rail-item").length > 1);
  const rail = await page.$$(".rail-item");
  await rail[1]?.click();
  await expectText(page, "welcome to the pond 🐸", "channel history loads");
  await page.click(".chat-compose .cm-content");
  await page.keyboard.type("typing in #general from the browser");
  await page.keyboard.press("Enter");
  await expectText(page, "typing in #general from the browser", "chat message appears");
  await shot(page, "03-chat");
  await (await page.$(".thread-link"))?.click();
  await page.waitForSelector(".thread-panel .chat-compose .cm-content");
  await page.click(".thread-panel .chat-compose .cm-content");
  await page.keyboard.type("thread reply from the browser");
  await page.keyboard.press("Enter");
  await expectText(page, "thread reply from the browser", "thread reply appears");
  await shot(page, "04-chat-thread");
  await page.keyboard.press("Escape");
  await clickText(page, ".chan", "games-n-stuff");
  await expectText(page, "noughts and crosses", "game embed in #games-n-stuff");

  // A link to another site opens it in a new tab.
  const before = await tabCount(page);
  await clickText(page, ".member", "tomek");
  await check("a profile link from chat opens a new tab on the timeline site", (await tabCount(page)) === before + 1 && (await activeUrl(page)).startsWith("https://murmur.social/@"));
  await page.waitForSelector(".profile-name");
  await shot(page, "05-profile-in-new-tab");

  // Ctrl+T, type part of a site's name, pick it from the suggestions.
  await chord(page, "t");
  await check("Ctrl+T opens a new tab with the address bar focused", (await page.evaluate(() => document.activeElement?.className)) === "omni-input");
  await page.keyboard.type("thick");
  await page.waitForSelector(".omni-item");
  await shot(page, "06-address-suggestions");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".forum-post");
  await check("the suggestion opens the forum", (await activeUrl(page)).startsWith("https://thicket.forum/"));
  const voted = await page.$eval(".forum-post", (el) => el.getAttribute("data-id") ?? "");
  const scoreBefore = await page.$eval(`.forum-post[data-id="${voted}"] .score`, (e) => e.textContent);
  await page.click(".forum-post .up");
  await Bun.sleep(1500);
  const scoreAfter = await page.$eval(`.forum-post[data-id="${voted}"] .score`, (e) => e.textContent);
  await check(`voting changes the score (${scoreBefore} -> ${scoreAfter})`, scoreBefore !== scoreAfter);
  await shot(page, "07-forum");
  await page.click(".forum-post-main");
  await page.waitForSelector(".post-page");
  // Markdown renders as it is typed, and the comment is drawn by the reader the same way.
  await page.waitForSelector(".forum-reply .cm-content");
  await page.click(".forum-reply .cm-content");
  await page.keyboard.type("commenting from the **browser**, with `code` and a [link](https://loam.notes/)");
  await page.keyboard.press("Enter");
  await page.keyboard.type("> and a quote");
  await check("bold is drawn while typing", (await page.$(".forum-reply .cm-content strong")) !== null);
  await check("a quote is drawn while typing", (await page.$(".forum-reply .cm-content blockquote")) !== null);
  await shot(page, "08a-forum-typing-markdown");
  await page.click('.forum-reply [data-tool="format.italic"]');
  await page.keyboard.type("slanted");
  await check("the italic tool writes emphasis", (await page.$(".forum-reply .cm-content em")) !== null);
  await chord(page, "Enter");
  await expectText(page, "commenting from the", "forum comment appears");
  await check(
    "the comment is drawn by the reader: bold, code, link and quote, no marks",
    await page.$$eval(".comment-body .md", (els) => els.some((e) => e.querySelector("strong") !== null && e.querySelector("code") !== null && e.querySelector("a[href='https://loam.notes/']") !== null && e.querySelector("blockquote") !== null && !e.textContent.includes("**"))),
  );
  await check("the reply editor is empty after posting", await page.waitForFunction(() => document.querySelector(".forum-reply .cm-placeholder") !== null, { timeout: 4000 }).then(() => true, () => false));
  await shot(page, "08-forum-post");

  // The palette: open it with its key, filter, pick with Enter.
  await chord(page, "k");
  await page.waitForSelector(".palette:popover-open");
  await shot(page, "17-palette-open");
  await page.keyboard.type("loam");
  const options = await page.$$eval(".palette-option", (els) => els.map((e) => e.textContent));
  await check(`the palette filters to the query (${options.join(" | ")})`, options.length === 1 && (options[0] ?? "").includes("Open loam"));
  await check("the field names the active option", (await page.$eval(".palette-input", (e) => e.getAttribute("aria-activedescendant"))) === "palette-app-notes");
  await shot(page, "18-palette-filtered");
  const tabsBeforePick = await tabCount(page);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".tree-row");
  await check("picking runs the command (a loam tab opens)", (await tabCount(page)) === tabsBeforePick + 1 && (await activeUrl(page)).startsWith("https://loam.notes/"));
  await check("the palette closed", (await page.$(".palette:popover-open")) === null);
  await chord(page, "w");

  // The cheatsheet opens on ? and lists the commands with their keys.
  await page.click(".browser-page");
  await page.keyboard.type("?");
  await page.waitForSelector(".cheatsheet:popover-open");
  await expectText(page, "Command palette", "the cheatsheet lists the palette");
  await shot(page, "19-cheatsheet");
  await page.keyboard.press("Escape");
  await check("Escape closes the cheatsheet", (await page.$(".cheatsheet:popover-open")) === null);

  // Rebinding: the palette onto alt+p, from the settings page; the old key stops working and the new one opens it.
  await page.click("[data-profile-button]");
  await page.click('[data-menu="keys"]');
  await page.waitForSelector(".keybind-settings [data-keybinds]");
  await shot(page, "20-keybind-settings");
  const rebound = await page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>(".keybind-settings [role=group] > *")].find((r) => r.textContent.startsWith("Command palette"));
    const chip = row?.querySelector<HTMLElement>('[data-keybinds="keys"]');
    chip?.click();
    return chip !== null && chip !== undefined;
  });
  await check("the palette's binding can be clicked to record", rebound);
  await Bun.sleep(200);
  await shot(page, "21-recording");
  await page.keyboard.down("Alt");
  await page.keyboard.press("p");
  await page.keyboard.up("Alt");
  await Bun.sleep(1300);
  await shot(page, "22-rebound");
  await check("the row shows the new key and is marked changed", await page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".keybind-settings [data-changed]")].some((r) => r.textContent.startsWith("Command palette"))));
  await chord(page, "k");
  await Bun.sleep(300);
  await check("the old key no longer opens the palette", (await page.$(".palette:popover-open")) === null);
  await page.keyboard.down("Alt");
  await page.keyboard.press("p");
  await page.keyboard.up("Alt");
  await Bun.sleep(300);
  await check("the new key opens the palette", (await page.$(".palette:popover-open")) !== null);
  await page.keyboard.press("Escape");

  // A conflict: recording Ctrl+L (Go to address) for the palette asks first.
  await page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>(".keybind-settings [role=group] > *")].find((r) => r.textContent.startsWith("Command palette"));
    row?.querySelector<HTMLElement>('[data-keybinds="add"]')?.click();
  });
  await Bun.sleep(200);
  await chord(page, "l");
  await Bun.sleep(300);
  await check("taking another command's key asks first", (await page.$('.keybind-settings [data-keybinds="conflict"]')) !== null);
  await check("recording a key does not run the command it is bound to", (await activeUrl(page)) === "about:keys" && !(await page.evaluate(() => document.activeElement?.classList.contains("omni-input") ?? false)));
  await shot(page, "23-conflict");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.keybind-settings [data-keybinds="reset-all"]')?.click();
  });
  await chord(page, "w");

  // Ctrl+Tab cycles, middle-click closes, Ctrl+W closes.
  const n = await tabCount(page);
  const first = await page.$eval(".btab.on", (e) => e.getAttribute("data-tab"));
  await chord(page, "Tab");
  await check("Ctrl+Tab moves to the next tab", (await page.$eval(".btab.on", (e) => e.getAttribute("data-tab"))) !== first);
  const last = (await page.$$("[data-tab]")).at(-1);
  if (last) {
    const box = await last.boundingBox();
    if (box) await page.mouse.click(box.x + 40, box.y + box.height / 2, { button: "middle" });
  }
  await Bun.sleep(300);
  await check("middle-click closes a tab", (await tabCount(page)) === n - 1);
  await chord(page, "w");
  await check("Ctrl+W closes the current tab", (await tabCount(page)) === n - 2);

  // Drag a tab along the strip: it follows the pointer, the others slide aside, it settles on release.
  const order = async () => page.$$eval("[data-tab]", (ts) => ts.map((t) => t.getAttribute("data-tab")).join(","));
  const was = await order();
  const handles = await page.$$("[data-tab]");
  const firstBox = await handles[0]?.boundingBox();
  const lastBox = await handles.at(-1)?.boundingBox();
  if (firstBox && lastBox) {
    const y = firstBox.y + firstBox.height / 2;
    await page.mouse.move(firstBox.x + 60, y);
    await page.mouse.down();
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(firstBox.x + 60 + ((lastBox.x + lastBox.width / 2 - firstBox.x - 60) * i) / steps, y);
      await Bun.sleep(40);
      if (i === 4 || i === 8) await shot(page, `15-tab-drag-frame-${String(i)}`);
    }
    const shifted = await page.$$eval("[data-tab]", (ts) => ts.filter((t) => (t as HTMLElement).style.transform !== "").length);
    await check(`while dragging, the dragged tab and the ones it passes are moved by transforms (${String(shifted)})`, shifted >= 2);
    await page.mouse.up();
    await Bun.sleep(60);
    await shot(page, "16-tab-drop-settling");
    await Bun.sleep(300);
  }
  await check(`dragging a tab reorders the strip (${was} -> ${await order()})`, (await order()) !== was);
  const beforeKeys = await order();
  await page.click(".viewport");
  await chord(page, "PageUp", true);
  await check(`Ctrl+Shift+PageUp moves the current tab (${beforeKeys} -> ${await order()})`, (await order()) !== beforeKeys);

  // Vertical tabs, from the profile menu's settings.
  await page.click("[data-profile-button]");
  await clickText(page, ".menu-row", "Vertical tabs");
  await page.waitForSelector(".tabs-v");
  await shot(page, "09-vertical-tabs");
  await page.click("[data-profile-button]");
  await clickText(page, ".menu-row", "Vertical tabs");

  // DMs, by address.
  await address(page, "porch.chat");
  await page.waitForSelector('.chan[title="tomek"]');
  await page.click('.chan[title="tomek"]');
  await expectText(page, "did you see dae's heron", "DM history loads");
  await shot(page, "10-dm");

  // Photos and stories as Tomek: switch device from the profile button.
  await page.click("[data-profile-button]");
  await page.click("[data-device=\"tomek's laptop\"]");
  await Bun.sleep(800);
  await address(page, "https://glimpse.photos/");
  await page.waitForSelector(".photo-img", { timeout: 6000 }).catch(() => problems.push("no photos as tomek"));
  await Bun.sleep(1000);
  const loaded = await page.$$eval(".photo-img", (imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
  await check(`photos load (${String(loaded)})`, loaded > 0);
  await shot(page, "11-photos");
  const story = await page.$(".story");
  if (story) {
    await story.click();
    await page.waitForSelector(".story-card");
    await shot(page, "12-story");
    await page.keyboard.press("Escape");
  } else problems.push("no stories bar for tomek");

  // Notes, back on Priya's phone.
  await page.click("[data-profile-button]");
  await page.click("[data-device=\"priya's phone\"]");
  await Bun.sleep(800);
  await address(page, "loam");
  await page.waitForSelector(".tree-row");
  await clickText(page, ".tree-link", "projects");
  await clickText(page, ".tree-row.on .tree-toggle", "▸");
  await clickText(page, ".tree-link", "the antisocial network");
  await page.waitForSelector(".block .cm-content");
  await page.click(".block .cm-content");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await Bun.sleep(600);
  await page.keyboard.type("a new block typed in the browser");
  await page.keyboard.press("Tab");
  await Bun.sleep(600);
  await expectText(page, "Linked references", "backlinks panel");
  await shot(page, "13-notes");
  await clickText(page, ".tree-row", "Graph view");
  await page.waitForSelector(".graph circle");
  const nodes = await page.$$eval(".graph circle", (c) => c.length);
  await clickText(page, "button.link", "New page");
  await clickText(page, ".tree-row", "Graph view");
  await Bun.sleep(800);
  await check(`a new page shows in the graph (${String(nodes)} -> ${String(await page.$$eval(".graph circle", (c) => c.length))})`, (await page.$$eval(".graph circle", (c) => c.length)) === nodes + 1);
  await shot(page, "14-graph");

  await address(page, "nowhere.example");
  await expectText(page, "This site can't be reached", "an unknown address says so");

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
