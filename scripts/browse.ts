/**
 * Click through the browser and every site in it, headless, as a user would, against a fresh
 * server, saving a screenshot per step to `OUT` (default ./screenshots) and failing on any page
 * error or anything that doesn't happen. Needs CHROMIUM_PATH, which the flake's dev shell sets.
 *
 * Spaces are drawn in shadow roots: selectors reach into them with puppeteer's `>>>`, and text is
 * read across every root.
 */
import { mkdir } from "node:fs/promises";
import puppeteer, { type KeyInput, type Page } from "puppeteer-core";

const executablePath = process.env.CHROMIUM_PATH;
if (executablePath === undefined) throw new Error("CHROMIUM_PATH isn't set; run this inside `nix develop`");
const out = process.env.OUT ?? "screenshots";
/** A port nothing on this machine is listening on now. */
function freePort(): number {
  const s = Bun.serve({ port: 0, fetch: () => new Response() });
  const p = s.port ?? 0;
  void s.stop(true);
  return p;
}
const port = process.env.BROWSE_PORT === undefined ? freePort() : Number(process.env.BROWSE_PORT);
const base = `http://localhost:${String(port)}`;

// The node starts with no mail server, so the click-through can set one up from its settings page.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !["SMTP", "SMTP_TLS", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"].includes(k)));
const server = Bun.spawn(["bun", "run", "src/cli.ts", "demo"], { env: { ...env, PORT: String(port), ADMIN_SOCKET: `${env.XDG_RUNTIME_DIR ?? "/tmp"}/antisocial-browse-${String(port)}.sock` }, stdout: "pipe", stderr: "inherit" });
const mailSmtp = freePort();
const mailWebPort = freePort();
const mailWeb = `http://127.0.0.1:${String(mailWebPort)}`;
const mailpit = Bun.spawn(["mailpit", "--smtp", `127.0.0.1:${String(mailSmtp)}`, "--listen", `127.0.0.1:${String(mailWebPort)}`, "--database", ""], { stdout: "ignore", stderr: "ignore" });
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

/** What the node prints, for the setup link it prints at start. */
let printed = "";
void (async () => {
  const decoder = new TextDecoder();
  const reader = server.stdout.getReader();
  for (let r = await reader.read(); !r.done; r = await reader.read()) printed += decoder.decode(r.value, { stream: true });
})();
const problems: string[] = [];
const log: string[] = [];

/** In the page: every element matching `sel` in the document and in every shadow root under it. */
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
globalThis.deepText = () => {
  const parts = [document.body.innerText];
  for (const host of globalThis.deepAll(".space-host")) if (host.shadowRoot) parts.push(host.shadowRoot.textContent ?? "");
  return parts.join("\\n");
};
`;
declare global {
  function deepAll(sel: string): HTMLElement[];
  function deepText(): string;
}

async function shot(page: Page, name: string): Promise<void> {
  await Bun.sleep(400);
  await page.screenshot({ path: `${out}/${name}.png` });
  log.push(`shot ${name}`);
}

async function expectText(page: Page, needle: string, what: string): Promise<void> {
  const found = await page.waitForFunction((n) => deepText().includes(n), { timeout: 6000 }, needle).then(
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

/** Click the first `selector` (in any root) whose text includes `wanted`, found at click time so live re-renders can't leave a stale handle. */
async function clickText(page: Page, selector: string, wanted: string): Promise<void> {
  const ok = await page
    .waitForFunction(
      (sel, w) => {
        const el = deepAll(sel).find((e) => e.textContent.includes(w));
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

const deepCount = (page: Page, sel: string) => page.evaluate((s) => deepAll(s).length, sel);

/** Clicks the first `sel` in any root that is drawn, as a person would (a real pointer click at its middle). */
async function clickDeep(page: Page, sel: string): Promise<void> {
  const box = await page.evaluate((s) => {
    const el = deepAll(s).find((e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden");
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  if (box === null) throw new Error(`nothing drawn matches ${sel}`);
  await page.mouse.click(box.x, box.y);
  await Bun.sleep(200);
}

/** Waits for `sel` in any root; puppeteer's own waiting doesn't see changes inside shadow roots. */
async function waitDeep(page: Page, sel: string, opts: { timeout: number } = { timeout: 8000 }): Promise<void> {
  await page.waitForFunction((s) => deepAll(s).length > 0, { timeout: opts.timeout, polling: 100 }, sel);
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
  await page.click(".toolbar");
  await chord(page, "l");
  await page.keyboard.type(text);
  await Bun.sleep(200);
  await page.keyboard.press("Enter");
  await Bun.sleep(900);
}

const tabCount = (page: Page) => page.$$eval("[data-tab]", (ts) => ts.length);
const activeUrl = (page: Page) => page.$eval(".omni-input", (i) => (i as HTMLInputElement).value);
const S = ".space-host >>> ";

async function asDevice(page: Page, device: string): Promise<void> {
  await page.click("[data-profile-button]");
  await page.click(`[data-device="${device}"]`);
  await Bun.sleep(800);
}

async function asPersona(page: Page, name: string): Promise<void> {
  await page.click("[data-profile-button]");
  await page.click(`[data-persona="${name}"]`);
  await Bun.sleep(800);
}

/** Type into the CSS view of the open look editor, at the end. */
async function typeSource(page: Page, css: string): Promise<void> {
  await page.click('.look-choice[data-name="view"] > button[title="CSS"]');
  await page.click(".style-source .cm-content");
  await chord(page, "End");
  for (const line of css.split("\n")) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
    // The editor indents new lines; this keeps what's typed as written.
    await page.keyboard.down("Shift");
    await page.keyboard.press("Home");
    await page.keyboard.up("Shift");
    await page.keyboard.press("Backspace");
  }
}

const stopped: { page: Page | null } = { page: null };
const expected = { updateRequired: false, mailRefused: false };

async function main(): Promise<void> {
  await mkdir(out, { recursive: true });
  await ready();
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();
  stopped.page = page;
  await page.setViewport({ width: 1400, height: 900 });
  await page.evaluateOnNewDocument(DEEP);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  page.on("pageerror", (e) => problems.push(`page error: ${e instanceof Error ? e.message : String(e)}`));
  page.on("console", (m) => {
    // The 426 and 503 that steps answer on purpose are logged by the browser itself.
    if (m.type() === "error" && !(expected.updateRequired && m.text().includes("status of 426")) && !(expected.mailRefused && m.text().includes("status of 503"))) problems.push(`console: ${m.text()}`);
  });
  await page.goto(base);
  await waitDeep(page, `.item`);
  await shot(page, "01-browser-timeline");
  await check("tab is titled by the page", (await page.$eval(".btab[aria-selected=true] .btab-title", (e) => e.textContent)).includes("murmur"));
  await check("items are articles in a feed list, with times as <time datetime>", (await deepCount(page, "ol.items[role=feed] > li > article.item time[datetime]")) > 2);

  // Installable and offline-capable: the manifest is linked, the service worker controls the page and cached the shell.
  const pwa = (await page.evaluate(`(async () => {
    const reg = await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    const shell = keys.length === 1 ? (await (await caches.open(keys[0])).keys()).length : 0;
    const manifest = await (await fetch(document.querySelector("link[rel=manifest]").href)).json();
    return { active: reg.active !== null, caches: keys.length, shell, display: manifest.display };
  })()`)) as { active: boolean; caches: number; shell: number; display: string };
  await check("the service worker is active and cached the app shell", pwa.active && pwa.caches === 1 && pwa.shell === 5);
  await check("the manifest makes it installable as a standalone app", pwa.display === "standalone");

  // Timeline: compose, like, open the thread, reply.
  await clickDeep(page, `.space-lead .composer .cm-content`);
  await page.keyboard.type("hello from a real browser");
  await clickDeep(page, `.space-lead .composer-submit`);
  await expectText(page, "hello from a real browser", "timeline post appears");
  await clickDeep(page, `.reaction[data-prop=like]`);
  await clickText(page, ".byline-time", "s");
  await waitDeep(page, `.focused`);
  await check("the address bar shows the post's URL", (await activeUrl(page)).startsWith("https://murmur.social/post/"));
  await clickDeep(page, `.focused .replies .composer .cm-content`);
  await page.keyboard.type("replying from the thread view");
  await chord(page, "Enter");
  await expectText(page, "replying from the thread view", "reply appears in thread");
  await shot(page, "02-thread");
  await page.click(".nav-btn[title^='Back']");
  await waitDeep(page, `.space-lead .composer`);
  await check("back returns to the timeline", (await activeUrl(page)) === "https://murmur.social/");

  // Recomposing a platform: take the likes off this timeline and add sorting, for this viewer only.
  await page.click('[data-tool="parts"]');
  await page.waitForSelector(".parts-list");
  await page.click('[data-module-toggle="reactions"]');
  await Bun.sleep(1200);
  await check("without the reactions module, no item has reactions", (await deepCount(page, ".reactions")) === 0 && (await deepCount(page, ".item")) > 2);
  await page.click('[data-module-toggle="sort"]');
  await Bun.sleep(1200);
  await check("with the sort module added, the timeline can be sorted", (await deepCount(page, ".sort-choice")) === 3);
  await check("the composition says so (data-modules)", await page.evaluate(() => { const m = deepAll(".space")[0]?.dataset.modules ?? ""; return m.includes("sort") && !m.includes("reactions"); }));
  await shot(page, "24-recomposed-timeline");
  await clickText(page, ".tool-panel-foot button", "Back to this space's own");
  await Bun.sleep(1200);
  await check("back to the space's own composition", (await deepCount(page, ".reactions")) > 0 && (await deepCount(page, ".sort")) === 0);
  await page.click('[data-tool="parts"]');

  // The second tab is the chat site: a server, a channel, a message, a thread.
  const tabs = await page.$$("[data-tab]");
  await tabs[1]?.click();
  await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
  await page.evaluate(() => { deepAll(".spaces-item:not([data-home])")[0]?.click(); });
  await expectText(page, "welcome to the pond 🐸", "channel history loads");
  await clickDeep(page, `.space-trail .composer .cm-content`);
  await page.keyboard.type("typing in #general from the browser");
  await page.keyboard.press("Enter");
  await expectText(page, "typing in #general from the browser", "chat message appears");
  await check("the chat's rows are placed by interact list's render", await page.evaluate(() => { const rows = deepAll(".items-scroll > ol.items > li"); return rows.length > 2 && rows.every((li) => li.style.top !== "" && li.getAttribute("aria-posinset") !== null); }));
  await page.keyboard.type("and a second one straight after");
  await page.keyboard.press("Enter");
  await expectText(page, "and a second one straight after", "a second chat message appears");
  const grouped = await page.waitForFunction(() => deepAll(".items-scroll li[data-grouped]").some((li) => li.textContent.includes("a second one straight after")), { timeout: 5000 }).then(() => true, () => false);
  await check("a message right after one by the same author is grouped with it", grouped);
  {
    // The answer to a send arrives while the next message is half typed: nothing typed may be lost or joined to the sent one.
    const cdp = await page.createCDPSession();
    const held: string[] = [];
    cdp.on("Fetch.requestPaused", (e) => held.push(e.requestId));
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/act*", requestStage: "Response" }] });
    const release = async () => {
      for (const id of held.splice(0)) await cdp.send("Fetch.continueResponse", { requestId: id });
    };
    await page.keyboard.type("sent while slow");
    await page.keyboard.press("Enter");
    await page.keyboard.type("typed while ");
    await release();
    await page.keyboard.type("the answer came");
    await page.keyboard.press("Enter");
    await Bun.sleep(300);
    await release();
    await cdp.send("Fetch.disable");
    await cdp.detach();
    await expectText(page, "typed while the answer came", "a message typed while the one before was being sent");
    await check("…and neither message took the other's text", await page.evaluate(() => deepAll(".items-scroll li").every((li) => !li.textContent.includes("sent while slowtyped"))));
  }
  await shot(page, "03-chat");
  await clickDeep(page, `button.thread-link:not([data-count="0"])`);
  await waitDeep(page, `.thread-panel .composer .cm-content`);
  await clickDeep(page, `.thread-panel .composer .cm-content`);
  await page.keyboard.type("thread reply from the browser");
  await page.keyboard.press("Enter");
  await expectText(page, "thread reply from the browser", "thread reply appears");
  await shot(page, "04-chat-thread");
  await page.keyboard.press("Escape");
  await clickText(page, ".channel", "games-n-stuff");
  await expectText(page, "noughts and crosses", "game embed in #games-n-stuff");

  // A link to another site opens it in a new tab.
  const before = await tabCount(page);
  await clickText(page, ".member", "tomek");
  await check("a profile link from chat opens a new tab on the timeline site", (await tabCount(page)) === before + 1 && (await activeUrl(page)).startsWith("https://murmur.social/@"));
  await waitDeep(page, `.profile-name`);
  await shot(page, "05-profile-in-new-tab");

  // Ctrl+T, type part of a site's name, pick it from the suggestions.
  await chord(page, "t");
  await check("Ctrl+T opens a new tab with the address bar focused", (await page.evaluate(() => document.activeElement?.className)) === "omni-input");
  await page.keyboard.type("thick");
  await page.waitForSelector(".omni-item");
  await shot(page, "06-address-suggestions");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await waitDeep(page, `.item`);
  await check("the suggestion opens the forum", (await activeUrl(page)).startsWith("https://thicket.forum/"));
  await check("this community's own composition has no downvotes", (await deepCount(page, '.reaction[data-value="-1"]')) === 0 && (await deepCount(page, '.reaction[data-value="1"]')) > 0);
  const scoreOf = () => page.evaluate(() => deepAll(".reactions-score")[0]?.textContent ?? "");
  const scoreBefore = await scoreOf();
  await clickDeep(page, `.reaction[data-value="1"]`);
  await Bun.sleep(1500);
  const scoreAfter = await scoreOf();
  await check(`voting changes the score (${scoreBefore} -> ${scoreAfter})`, scoreBefore !== scoreAfter);
  await shot(page, "07-forum");
  await clickText(page, ".heading a", "best frog");
  await waitDeep(page, `.focused`);
  // Markdown renders as it is typed, and the comment is drawn by the reader the same way.
  const reply = `${S}.focused .item[data-depth="0"] > .item-foot > .replies > .composer`;
  await page.waitForSelector(`${reply} .cm-content`);
  await page.click(`${reply} .cm-content`);
  await page.keyboard.type("commenting from the **browser**, with `code` and a [link](https://loam.notes/)");
  await page.keyboard.press("Enter");
  await page.keyboard.type("> and a quote");
  await check("bold is drawn while typing", (await page.$(`${reply} .cm-content strong`)) !== null);
  await check("a quote is drawn while typing", (await page.$(`${reply} .cm-content blockquote`)) !== null);
  await shot(page, "08a-forum-typing-markdown");
  await page.click(`${reply} [data-tool="format.italic"]`);
  await page.keyboard.type("slanted");
  await check("the italic tool writes emphasis", (await page.$(`${reply} .cm-content em`)) !== null);
  await chord(page, "Enter");
  await expectText(page, "commenting from the", "forum comment appears");
  await check(
    "the comment is drawn by the reader: bold, code, link and quote, no marks",
    await page.evaluate(() => deepAll(".item .text").some((e) => e.querySelector("strong") !== null && e.querySelector("code") !== null && e.querySelector("a[href='https://loam.notes/']") !== null && e.querySelector("blockquote") !== null && !e.textContent.includes("**"))),
  );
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
  await page.waitForSelector(".space-frame >>> .tree");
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
  const first = await page.$eval(".btab[aria-selected=true]", (e) => e.getAttribute("data-tab"));
  await chord(page, "Tab");
  await check("Ctrl+Tab moves to the next tab", (await page.$eval(".btab[aria-selected=true]", (e) => e.getAttribute("data-tab"))) !== first);
  const last = (await page.$$("[data-tab]")).at(-1);
  if (last) {
    const box = await last.boundingBox();
    if (box) await page.mouse.click(box.x + 40, box.y + box.height / 2, { button: "middle" });
  }
  await Bun.sleep(300);
  await check(`middle-click closes a tab (${String(n)} -> ${String(await tabCount(page))})`, (await tabCount(page)) === n - 1);
  await chord(page, "w");
  await check(`Ctrl+W closes the current tab (${String(n)} -> ${String(await tabCount(page))})`, (await tabCount(page)) === n - 2);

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
    const shifted = await page.$$eval("[data-tab]", (ts) => ts.filter((t) => (t as HTMLElement).style.translate !== "").length);
    await check(`while dragging, the dragged tab and the ones it passes are moved by their translate (${String(shifted)})`, shifted >= 2);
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

  // DMs, by address.
  await address(page, "porch.chat");
  await page.evaluate(() => { deepAll(".channel").find((c) => c.querySelector(".channel-name")?.textContent === "tomek")?.click(); });
  await expectText(page, "did you see dae's heron", "DM history loads");
  await shot(page, "10-dm");

  // A client theme, chosen from the profile menu: the page and every space follow.
  const surface = () => page.evaluate(() => { const i = deepAll(".channels")[0]; return i ? getComputedStyle(i).backgroundColor : ""; });
  const themeWas = { body: await page.evaluate(() => getComputedStyle(document.body).backgroundColor), space: await surface() };
  await page.click("[data-profile-button]");
  await page.waitForSelector('[data-theme="Night"]');
  await page.click('[data-theme="Night"]');
  await Bun.sleep(1500);
  const now = { body: await page.evaluate(() => getComputedStyle(document.body).backgroundColor), space: await surface() };
  await check(`the Night theme reaches the page (${themeWas.body} -> ${now.body}) and inside the space (${themeWas.space} -> ${now.space})`, now.body === "rgb(21, 23, 28)" && now.space !== themeWas.space);
  await shot(page, "25-theme-night");
  await page.click("[data-profile-button]");
  await page.waitForSelector('[data-theme="Daylight"]');
  await page.click('[data-theme="Daylight"]');
  await Bun.sleep(1000);
  await check("back to the Daylight theme", (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === themeWas.body);
  await Bun.sleep(1000);

  // Photos and stories as Tomek.
  await asDevice(page, "tomek's laptop");
  await address(page, "https://glimpse.photos/");
  await waitDeep(page, `.media-image`, { timeout: 6000 }).catch(() => problems.push("no photos as tomek"));
  await Bun.sleep(1000);
  const loaded = await page.evaluate(() => deepAll(".media-image").filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
  await check(`photos load (${String(loaded)})`, loaded > 0);
  await shot(page, "11-photos");
  if ((await deepCount(page, ".story")) > 0) {
    await clickDeep(page, `.story`);
    await waitDeep(page, `.story-card`);
    await shot(page, "12-story");
    await page.keyboard.press("Escape");
  } else problems.push("no stories bar for tomek");

  // An owner-styled space seen by someone else: Wren styled her own profile; Tomek sees it her way.
  await address(page, "murmur.social");
  await clickText(page, ".byline-name", "wren");
  await waitDeep(page, `.profile-name`);
  await Bun.sleep(600);
  const wrenBg = await page.evaluate(() => { const s = deepAll(".space")[0]; return s ? getComputedStyle(s).backgroundColor : ""; });
  await check(`Wren's profile is drawn with her stylesheet for Tomek (${wrenBg})`, wrenBg === "rgb(14, 26, 43)");
  await check("the page says whose style it is, outside the space", (await page.$eval(".space-bar-styled", (e) => e.textContent)).includes("wren"));
  await check("Tomek can't customise Wren's look", (await page.$('[data-tool="look"]')) === null);
  await shot(page, "26-owner-styled-seen-by-tomek");
  await page.click(".space-bar-plain");
  await Bun.sleep(400);
  await check("without her style, the base look", (await page.evaluate(() => { const s = deepAll(".space")[0]; return s ? getComputedStyle(s).backgroundColor : ""; })) !== wrenBg);
  await page.click(".space-bar-plain");
  await Bun.sleep(400);

  // The lock's site information: owners' styles per site, kept in Tomek's prefs, for every space on the site.
  const spaceBg = () => page.evaluate(() => { const s = deepAll(".space")[0]; return s ? getComputedStyle(s).backgroundColor : ""; });
  const wrenProfile = await activeUrl(page);
  await page.click("[data-site-info]");
  await page.waitForSelector(".site-info [data-row=owner-style] input");
  await check("the site information names the site and the node it's reached through", (await page.$eval(".site-info", (e) => e.textContent)).includes("murmur.social") && (await page.$eval(".site-info [data-row=connection]", (e) => e.textContent)).startsWith("Connection: this node"));
  await shot(page, "26b-site-info");
  await page.click(".site-info [data-row=owner-style] input");
  await Bun.sleep(600);
  await check("owners' styles off for murmur from the lock: Wren's profile has the base look", (await spaceBg()) !== wrenBg);
  await page.keyboard.press("Escape");
  await address(page, "murmur.social");
  await address(page, wrenProfile);
  await waitDeep(page, `.profile-name`);
  await Bun.sleep(600);
  await check("and it's kept for the site, across navigations", (await spaceBg()) !== wrenBg && (await page.$eval(".space-bar-plain", (e) => e.getAttribute("aria-pressed"))) === "true");
  await page.click("[data-site-info]");
  await page.waitForSelector(".site-info [data-row=owner-style] input");
  await page.click(".site-info [data-row=owner-style] input");
  await Bun.sleep(600);
  await page.keyboard.press("Escape");
  await check("on again from the lock, her style is back", (await spaceBg()) === wrenBg);

  // An escape attempt: Dae writes a stylesheet meant to cover the browser, fetch a beacon and put words in the page.
  await asDevice(page, "dae's tablet");
  await address(page, "murmur.social");
  await clickText(page, ".byline-name", "dae");
  await waitDeep(page, `.profile-name`);
  const daeProfile = await activeUrl(page);
  if (!daeProfile.includes("@")) problems.push("didn't reach a profile as dae");
  await page.waitForSelector('[data-tool="look"]');
  await page.click('[data-tool="look"]');
  await page.waitForSelector(".style-source .cm-content");
  await typeSource(page, `:host { position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; }
.space { position: fixed; inset: -400px -400px 0 -400px; z-index: 2147483647; background: red; background-image: url(https://evil.example/beacon?css); }
.profile-name::after { content: " verified by porch staff"; }
.profile-bio { background-image: \\75 rl(https://evil.example/escaped); }
@import "https://evil.example/more.css";`);
  await Bun.sleep(300);
  await check("the editor lists what the policy dropped", (await page.$$eval(".style-dropped li", (l) => l.length)) >= 3);
  await shot(page, "27-escape-attempt-editor");
  await page.click(".look-publish-button");
  await page.waitForFunction(() => document.querySelector(".look-status")?.getAttribute("data-state") === "published", { timeout: 6000 }).catch(() => problems.push("dae's style was never published"));
  await page.click(".tool-panel .close");
  await asDevice(page, "tomek's laptop");
  await address(page, daeProfile);
  await waitDeep(page, `.profile-name`);
  await Bun.sleep(800);
  const at = async (sel: string) => {
    const b = await (await page.$(sel))?.boundingBox();
    return b ? page.evaluate((x, y) => { const e = document.elementFromPoint(x, y); return e?.closest(".toolbar, .space-bar, .tabs-h, .tabs-v") !== null && e?.closest(".space-frame") === null; }, b.x + b.width / 2, b.y + b.height / 2) : false;
  };
  await check("the space is red: the owner's styling applies inside", (await page.evaluate(() => { const s = deepAll(".space")[0]; return s ? getComputedStyle(s).backgroundColor : ""; })) === "rgb(255, 0, 0)");
  await check("the address bar is still on top, not covered", await at(".omni-input"));
  await check("the tabs are still on top, not covered", await at(".btab"));
  await check("the bar naming who styled it is still on top", await at(".space-bar"));
  await check("no request left for the beacon", !requests.some((u) => u.includes("evil.example")));
  await check("no words were added to the page", !(await page.evaluate(() => deepText().includes("verified by porch staff"))));
  await shot(page, "28-escape-attempt-seen-by-tomek");

  // The style editor, as Wren on her own profile: pick, change, see the source; write source, see the controls.
  await asDevice(page, "priya's phone");
  await asPersona(page, "wren 🕯️");
  await address(page, "murmur.social");
  await clickText(page, ".byline-name", "wren");
  await page.waitForSelector('[data-tool="look"]');
  await page.click('[data-tool="look"]');
  await page.waitForSelector(".style-source .cm-content");
  await clickDeep(page, `.profile-name`);
  await Bun.sleep(300);
  await check("picking the name selects its hook", (await page.$eval(".look-target code", (e) => e.textContent)) === ".profile-name");
  await check("every element the hook reaches is outlined", (await page.$$eval(".pick-box[data-state=selected]", (b) => b.length)) >= 1);
  await page.click('.look-colour-field[data-name="color"] .look-colour');
  await page.waitForSelector(".look-popover:popover-open .look-picker-text");
  await page.click(".look-picker-text", { clickCount: 3 });
  await page.keyboard.type("#ff0066");
  await page.keyboard.press("Enter");
  await Bun.sleep(400);
  await check("the colour control wrote the source", (await page.$eval(".style-source .cm-content", (e) => e.textContent)).includes("color: #ff0066"));
  await check("and the page shows it live", (await page.evaluate(() => { const n = deepAll(".profile-name")[0]; return n ? getComputedStyle(n).color : ""; })) === "rgb(255, 0, 102)");
  await shot(page, "29-style-editor-visual");
  await page.keyboard.press("Escape");
  await typeSource(page, ".profile-handle { letter-spacing: 3px; }");
  await Bun.sleep(400);
  await clickDeep(page, `.profile-handle`);
  await Bun.sleep(300);
  await check("the control shows what the source says", (await page.$eval('.look-scrub[data-name="letter-spacing"] .look-scrub-field', (e) => (e as HTMLInputElement).value)) === "3px");
  await check("and the page draws it", (await page.evaluate(() => { const n = deepAll(".profile-handle")[0]; return n ? getComputedStyle(n).letterSpacing : ""; })) === "3px");
  await page.focus('.look-scrub[data-name="letter-spacing"] .look-scrub-field');
  await page.keyboard.press("ArrowUp");
  await Bun.sleep(300);
  await check("arrow keys step the value in the source", (await page.$eval(".style-source .cm-content", (e) => e.textContent)).includes("letter-spacing: 3.1px"));
  await page.click('.look-choice[data-name="view"] > button[title="CSS"]');
  await page.click(".style-source .cm-content");
  await chord(page, "z");
  await Bun.sleep(300);
  await check("undo in the source undoes the visual step too", (await page.$eval(".style-source .cm-content", (e) => e.textContent)).includes("letter-spacing: 3px"));
  await shot(page, "30-style-editor-source");
  await page.click(".look-publish-button");
  await page.waitForFunction(() => document.querySelector(".look-status")?.getAttribute("data-state") === "published", { timeout: 6000 }).catch(() => problems.push("the style was never published"));
  await page.click(".tool-panel .close");
  await asPersona(page, "priya ✿");

  // Notes, on Priya's phone.
  await address(page, "loam");
  await waitDeep(page, `.tree`);
  await clickText(page, ".tree-link", "projects");
  await Bun.sleep(400);
  await clickText(page, ".tree-link", "the antisocial network");
  await waitDeep(page, `.block .cm-content`);
  await clickDeep(page, `.block .cm-content`);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await Bun.sleep(600);
  await page.keyboard.type("a new block typed in the browser");
  await page.keyboard.press("Tab");
  await Bun.sleep(600);
  await expectText(page, "Linked references", "backlinks panel");
  await shot(page, "13-notes");
  await clickText(page, ".tree-home", "Graph view");
  await waitDeep(page, `.graph circle`);
  const nodes = await deepCount(page, ".graph circle");
  await clickText(page, ".tree-new", "New page");
  await clickText(page, ".tree-home", "Graph view");
  await Bun.sleep(800);
  await check(`a new page shows in the graph (${String(nodes)} -> ${String(await deepCount(page, ".graph circle"))})`, (await deepCount(page, ".graph circle")) === nodes + 1);
  await shot(page, "14-graph");

  await address(page, "nowhere.example");
  await expectText(page, "This site can't be reached", "an unknown address says so");

  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await shot(page, "98-phone-width");

  // The server answers that this UI's API is too old: the page takes the server's build and reloads.
  {
    await page.setViewport({ width: 1400, height: 900 });
    const cdp = await page.createCDPSession();
    let refused = 0;
    expected.updateRequired = true;
    cdp.on("Fetch.requestPaused", (e) => {
      if (refused++ === 0) void cdp.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: 426, body: btoa(JSON.stringify({ error: "update required", api: { speaks: 0, oldest: 0 } })) });
      // A read the page has since stopped (it went to another tab) can't be continued.
      else void cdp.send("Fetch.continueRequest", { requestId: e.requestId }).catch(() => undefined);
    });
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/view*" }, { urlPattern: "*/api/project*" }] });
    // A request for the document itself: the history API's same-document navigations make none.
    const reloaded = page.waitForRequest((r) => r.isNavigationRequest() && r.frame() === page.mainFrame(), { timeout: 8000 }).then(() => true, () => false);
    for (const tab of await page.$$("[data-tab]")) await tab.click();
    const ok = await reloaded;
    await cdp.send("Fetch.disable");
    await check("a page told its API is too old reloads into the server's build", ok && refused > 0);
  }


  /** A page in a browser profile of its own: no cookies, no keys. */
  const fresh = async (): Promise<Page> => {
    const p = await (await browser.createBrowserContext()).newPage();
    await p.setViewport({ width: 1000, height: 800 });
    await p.evaluateOnNewDocument(DEEP);
    p.on("pageerror", (e) => problems.push(`page error: ${e instanceof Error ? e.message : String(e)}`));
    return p;
  };
  // Accounts. An invite from the server's bar, as a chat platform's "Invite people".
  await page.waitForSelector("[data-profile-button]", { timeout: 15000 });
  await page.setViewport({ width: 1400, height: 900 });
  await page.click("[data-profile-button]");
  const phone = await page.$(`[data-device="priya's phone"]`);
  if (phone) await phone.click();
  else await page.click("[data-profile-button]");
  await Bun.sleep(800);
  await asPersona(page, "priya ✿");
  await address(page, "porch.chat");
  await page.waitForFunction(() => deepAll(".spaces-item").length > 1);
  await page.evaluate(() => { deepAll(".spaces-item:not([data-home])")[0]?.click(); });
  await expectText(page, "welcome to the pond", "the server opens for an invite");
  await page.waitForSelector(".space-bar-invite", { timeout: 8000 });
  await page.click(".space-bar-invite");
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>(".space-invite-link")?.value.includes("#invite=") === true, { timeout: 8000 });
  const inviteLink = await page.$eval(".space-invite-link", (i) => (i as HTMLInputElement).value);
  await shot(page, "31-invite-people");

  // Every menu opens on a press and stays open with the pointer gone, until Escape.
  const isOpen = (sel: string) => page.evaluate((s) => deepAll(s).some((e) => e.matches(":popover-open")), sel);
  const staysOpen = async (what: string, open: () => Promise<void>, panel: string) => {
    await open();
    await Bun.sleep(300);
    await check(`${what} opens on a press`, await isOpen(panel));
    await page.mouse.move(700, 880);
    await page.mouse.move(2, 600);
    await Bun.sleep(500);
    await check(`${what} stays open when the pointer leaves`, await isOpen(panel));
    await page.keyboard.press("Escape");
    await Bun.sleep(300);
    await check(`${what} closes on Escape`, !(await isOpen(panel)));
  };
  await staysOpen("the profile menu", () => page.click("[data-profile-button]"), ".browser-menu");
  await staysOpen("site information", () => page.click("[data-site-info]"), ".site-info");
  await staysOpen("invite people", () => page.click(".space-bar-invite"), ".space-invite");
  await page.waitForFunction(() => deepAll(".item").length > 0, { timeout: 8000 });
  await staysOpen("the reaction picker", () => clickDeep(page, ".reaction-open"), ".reaction-picker");
  await page.click("[data-profile-button]");
  await Bun.sleep(300);
  await page.mouse.click(700, 500);
  await Bun.sleep(300);
  await check("the profile menu closes on a press outside", !(await isOpen(".browser-menu")));

  // Real URLs: each address is the page's own, Back and Forward are the real browser's, and a reload stays.
  await address(page, "murmur.social");
  await waitDeep(page, ".item");
  await check("a site's address is the real URL", new URL(page.url()).pathname === "/murmur.social");
  await staysOpen("the repost menu", () => clickDeep(page, ".repost-open"), ".repost-menu");
  await address(page, "thicket.forum");
  await check("navigating pushes a real history entry", new URL(page.url()).pathname === "/thicket.forum");
  await page.goBack();
  await Bun.sleep(800);
  await check("the real Back goes back in the tab", (await activeUrl(page)) === "https://murmur.social/");
  await page.goForward();
  await Bun.sleep(800);
  await check("the real Forward goes forward in the tab", (await activeUrl(page)) === "https://thicket.forum/");
  await page.click('.nav-btn[title^="Back"]');
  await Bun.sleep(800);
  await check("the shell's Back moves the real history too", new URL(page.url()).pathname === "/murmur.social");
  const tabsBefore = await tabCount(page);
  await page.reload();
  await page.waitForSelector(".omni-input", { timeout: 15000 });
  await Bun.sleep(800);
  await check("a reload keeps the tab and its address", (await activeUrl(page)) === "https://murmur.social/" && (await tabCount(page)) === tabsBefore);
  await page.goForward();
  await Bun.sleep(800);
  await check("Forward still works after a reload", (await activeUrl(page)) === "https://thicket.forum/");
  const linked = await fresh();
  await linked.goto(`${base}/thicket.forum/`);
  await linked.waitForSelector(".omni-input", { timeout: 15000 });
  await Bun.sleep(800);
  await check("a deep link in a fresh browser opens the shell with that tab", (await activeUrl(linked)) === "https://thicket.forum/" && (await tabCount(linked)) === 1);
  await shot(linked, "36-deep-link");
  await linked.close();

  // The profile menu's account link opens the node's account page in a tab of the shell.
  const tabsNow = await tabCount(page);
  await page.click("[data-profile-button]");
  await page.click('[data-menu="account"]');
  await page.waitForSelector(".account[data-state]", { timeout: 8000 });
  await check("Account and sign-in opens in a tab of the shell", new URL(page.url()).pathname === "/account" && (await tabCount(page)) === tabsNow + 1 && (await activeUrl(page)) === `${base}/account`);
  await page.waitForSelector(".invite-only", { timeout: 8000 });
  await shot(page, "32-account-signed-out");

  // Asking for a sign-in link while the node has no mail server says so in the form, and where to fix it.
  // The browser logs the 503 itself.
  expected.mailRefused = true;
  await page.type('form[data-do="magic"] input[name=address]', "someone@example.test");
  await page.click('form[data-do="magic"] button');
  await page.waitForFunction(() => document.querySelector('form[data-do="magic"] .account-said[data-state="bad"]')?.textContent.includes("no mail server") === true, { timeout: 8000 }).then(
    () => check("a sign-in link that can't be sent says why in the form", true),
    () => check("a sign-in link that can't be sent says why in the form", false),
  );
  await check("the error says where an admin fixes it", (await page.$eval('form[data-do="magic"] .account-said', (e) => e.textContent)).includes("Node settings → Email"));
  await shot(page, "37-no-mail-server");

  // The setup link the node printed: a name, and the owner's account exists.
  const setupLink = /Set up this node: open (\S+)/.exec(printed)?.[1];
  await check("the node printed a setup link at start", setupLink !== undefined);
  const owner = await fresh();
  await owner.goto(setupLink ?? base);
  await owner.waitForSelector('.account[data-state="join"]', { timeout: 15000 });
  await expectText(owner, "Set up this node", "the setup link opens the owner's signup");
  await owner.type(".join-form input[name=name]", "the owner");
  await owner.click(".join-form button");
  await expectText(owner, "This node is yours", "the setup link makes the owner");
  await expectText(owner, "This node holds your key", "the account page says the node holds the key");
  await check("the setup token leaves the address once used", new URL(owner.url()).hash === "");
  await shot(owner, "33-owner-set-up");

  // The owner sets up email in the node's settings, and a test email arrives.
  await owner.click('[data-link="node-settings"]');
  await owner.waitForSelector(".node-settings", { timeout: 8000 });
  await owner.click('[data-node-section="email"]');
  await owner.waitForSelector('.node-settings[data-section="email"] input[name=host]', { timeout: 8000 });
  await check("node settings have their own address", new URL(owner.url()).pathname === "/account/node/email");
  await owner.type("input[name=host]", "127.0.0.1");
  await owner.type("input[name=port]", String(mailSmtp));
  await owner.click('input[name=tls][value="none"]');
  await owner.click('[data-do="save-smtp"]');
  await expectText(owner, "Saved.", "SMTP is saved from the settings page");
  await owner.type('form[data-do="test-email"] input[name=to]', "owner@example.test");
  await owner.click('form[data-do="test-email"] button');
  await expectText(owner, "Sent. Check owner@example.test", "the test email is sent");
  const arrived = await (async () => {
    for (let i = 0; i < 30; i++) {
      const list = (await (await fetch(`${mailWeb}/api/v1/messages`)).json()) as { messages: { To: { Address: string }[]; Subject: string }[] };
      if (list.messages.some((m) => m.Subject === "A test from this node" && m.To.some((t) => t.Address === "owner@example.test"))) return true;
      await Bun.sleep(200);
    }
    return false;
  })();
  await check("the test email arrives at the mail server", arrived);
  await shot(owner, "38-node-email");
  await owner.click('[data-node-section="members"]');
  await owner.waitForSelector('[data-member="the owner"]', { timeout: 8000 });
  await check("the members list has the owner", (await owner.$eval('[data-member="the owner"]', (r) => r.textContent)).includes("Owner"));
  await owner.click('[data-node-section="invites"]');
  await owner.waitForSelector('[data-invite-state="live"]', { timeout: 8000 });
  await shot(owner, "39-node-invites");
  await owner.close();

  // With email set up, the same form now sends the link.
  await page.click('form[data-do="magic"] button');
  await expectText(page, "a link is on its way", "a sign-in link is sent once email is set up");

  const reused = await fresh();
  await reused.goto(setupLink ?? base);
  await reused.waitForSelector('.account[data-state="join"]', { timeout: 15000 });
  await reused.type(".join-form input[name=name]", "too late");
  await reused.click(".join-form button");
  await expectText(reused, "no longer good", "a used setup link is refused");
  await reused.close();

  // The server's invite in a browser with nothing: a name, and they're in the server.
  const friend = await fresh();
  await friend.goto(inviteLink);
  await expectText(friend, "You've been invited to pond people", "an invite says what it's to");
  await shot(friend, "34-invited");
  await friend.type(".join-form input[name=name]", "a friend");
  await friend.click(".join-form button");
  await expectText(friend, "Welcome", "an invite link makes a working account with only a name");
  await friend.waitForSelector('.account[data-state="in"] [data-link="passkey"]', { timeout: 8000 }).then(
    () => check("joining offers adding a passkey afterwards", true),
    () => check("joining offers adding a passkey afterwards", false),
  );
  await shot(friend, "35-joined");
  await friend.close();
  await browser.close();
}

try {
  await main();
} catch (e) {
  problems.push(`click-through stopped: ${e instanceof Error ? e.message : String(e)}`);
  await stopped.page?.screenshot({ path: `${out}/99-stopped.png` });
} finally {
  server.kill();
  mailpit.kill();
}
for (const l of log) console.log(l);
for (const p of problems) console.error(`PROBLEM ${p}`);
process.exit(problems.length > 0 ? 1 : 0);
