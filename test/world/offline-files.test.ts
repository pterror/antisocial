/**
 * Pictures and videos sent while the server can't be reached, in a real browser on the sites that take
 * them. Pages still load then, as an installed app's do, so that they can be loaded again meanwhile.
 * Needs what `people.ts` needs; skipped without.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElementHandle, Page } from "puppeteer-core";
import { picture } from "../../ui/demoing.ts";
import { canBrowse, done, press, so, together } from "./people.ts";

setDefaultTimeout(60_000);
const [PRIYA, TOMEK] = [0, 1];
const HERE = `
  window.item = (text) => all("article.item").find((x) => x.querySelector(".text")?.textContent.includes(text));
  /** Whether a picture is drawn, going to it if it isn't, as those out of view wait. */
  window.loaded = (img) => { if (img == null) return false; if (img.complete && img.naturalWidth > 0) return true; img.scrollIntoView({ block: "center" }); return false; };
  /** The same, and from here rather than the server. */
  window.fromHere = (img) => loaded(img) && img.src.startsWith("blob:");
  window.words = () => all(".items-scroll article.item .text").sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((x) => x.textContent.trim());
  window.roomLeft = null;
  if (navigator.storage !== undefined) { const { estimate } = StorageManager.prototype; StorageManager.prototype.estimate = async function () { return window.roomLeft === null ? estimate.call(this) : { quota: window.roomLeft, usage: 0 }; }; }
  window.full = false;
  const { put } = IDBObjectStore.prototype;
  IDBObjectStore.prototype.put = function (...a) { if (window.full && a[0]?.bytes instanceof Blob) throw new DOMException("no room", "QuotaExceededError"); return put.apply(this, a); };
`;

describe.skipIf(!canBrowse)("files sent offline", () => {
  const here = together(HERE);
  let files: string;
  beforeAll(async () => {
    files = mkdtempSync(join(tmpdir(), "offline-"));
    for (let i = 0; i < 9; i++) await Bun.write(join(files, `o${String(i)}.svg`), picture(i * 40, "circle").replace("</svg>", `<!--${crypto.randomUUID()}--></svg>`));
  });
  afterAll(() => { rmSync(files, { recursive: true, force: true }); });

  const place = (name: string): string => here.demo.places[name] ?? "";
  const photoloop = (who: number, path = "") => here.as(who, `photoloop.pics/${path}`);
  const roomful = (who: number) => here.as(who, `roomful.chat/channels/${place("pond")}/${place("general")}`);
  const choose = async (page: Page, field: string, ...names: string[]) => {
    await so(page, `space()?.querySelector(${JSON.stringify(field)}) != null`);
    const input = (await page.evaluateHandle(`space().querySelector(${JSON.stringify(field)})`)) as ElementHandle<HTMLInputElement>;
    await input.uploadFile(...names.map((n) => join(files, n)));
  };
  const type = async (page: Page, field: string, text: string) => {
    await so(page, `space()?.querySelector(${JSON.stringify(field)}) != null`);
    await page.evaluate(`space().querySelector(${JSON.stringify(field)}).focus()`);
    await page.keyboard.type(text);
  };
  const SHARE = `space().querySelector(".composer-dialog .composer-submit")`;
  const share = async (page: Page, text: string, ...names: string[]) => {
    await press(page, ".site-nav button", "Create");
    await choose(page, ".composer-dialog input[type=file]", ...names);
    await type(page, ".composer-dialog .cm-content", text);
    await so(page, `${SHARE}.disabled === false`);
    await page.evaluate(`${SHARE}.click()`);
    await so(page, `space().querySelector(".composer-dialog") === null`);
  };
  /** Without the server, for as long as it takes. */
  const without = async (pages: Page[], during: () => Promise<void>) => {
    await here.server.kill();
    try {
      for (const p of pages) await so(p, `document.querySelector("[data-offline]") !== null`);
      await during();
    } finally {
      await here.server.start();
    }
    for (const p of pages) await p.evaluate(`window.dispatchEvent(new Event("online"))`);
  };
  /** Nothing waits, and no bytes are kept here any more. */
  const settled = (page: Page) => so(page, `(async () => {
    if (world.waiting > 0 || world.unstored !== null) return false;
    const db = await new Promise((yes) => { const r = indexedDB.open("world"); r.onsuccess = () => yes(r.result); });
    const n = await new Promise((yes) => { const r = db.transaction("files").objectStore("files").count(); r.onsuccess = () => yes(r.result); });
    db.close();
    return n === 0;
  })()`, 20_000);

  test("photos are in the feed at once and after a reload, from the file itself, and come to others once", async () => {
    const [priya, tomek] = await Promise.all([photoloop(PRIYA), photoloop(TOMEK)]);
    await so(priya, `all("article.item").length > 0`);
    await so(tomek, `all("article.item").length > 0`);
    await without([priya], async () => {
      await share(priya, "from the tunnel", "o0.svg", "o1.svg");
      await share(priya, "and out of it", "o2.svg");
      await so(priya, `fromHere(item("from the tunnel")?.querySelector(".attachment-image")) && fromHere(item("and out of it")?.querySelector(".attachment-image"))`);
      await so(priya, `world.unstored === null`);
      await priya.reload();
      await so(priya, `fromHere(item("from the tunnel")?.querySelector(".attachment-image")) && fromHere(item("and out of it")?.querySelector(".attachment-image"))`);
      expect(await priya.evaluate(`item("from the tunnel").querySelectorAll(".carousel-slide").length`)).toBe(2);
    });
    await so(tomek, `loaded(item("from the tunnel")?.querySelector(".attachment-image")) && loaded(item("and out of it")?.querySelector(".attachment-image"))`, 25_000);
    for (const p of [priya, tomek]) {
      expect(await p.evaluate(`all(".space-items article.item[data-depth='0'] .item-body .text").map((x) => x.textContent.trim()).filter((x) => x === "from the tunnel" || x === "and out of it")`)).toEqual(["and out of it", "from the tunnel"]);
    }
    await settled(priya);
    // From the server now, for her too.
    await priya.reload();
    await so(priya, `loaded(item("from the tunnel")?.querySelector(".attachment-image")) && !fromHere(item("from the tunnel").querySelector(".attachment-image"))`);
    await done(priya, tomek);
  });

  test("a story and a new picture of oneself are shown at once, also after a reload, and come to others whole", async () => {
    const [priya, tomek] = await Promise.all([photoloop(PRIYA), photoloop(TOMEK)]);
    await so(priya, `space()?.querySelector(".story[data-own]") != null`);
    await so(tomek, `all("article.item").length > 0`);
    const own = `space()?.querySelector(".story[data-own]")`;
    const open = async (page: Page, story: string, text: string) => {
      await page.evaluate(`${story}.click()`);
      await so(page, `space().querySelector(".story-card") !== null`);
      for (let i = 0; i < 6 && (await page.evaluate(`find(".story-card", ${JSON.stringify(text)}) !== undefined`)) !== true; i++) await press(page, ".story-step[data-step=next]");
    };
    const before = await priya.evaluate(`world.who(world.person).picture`);
    await without([priya], async () => {
      await so(priya, `${own} != null`);
      await priya.evaluate(`(space().querySelector(".story-add") ?? ${own}).click()`);
      await choose(priya, ".story-new input[type=file]", "o3.svg");
      await type(priya, ".story-new-text", "no signal here");
      await press(priya, ".story-new-share");
      await so(priya, `space().querySelector(".story-new") === null`);
      // As the profile's editor does it, which has a picture cropped first.
      await priya.evaluate(`(async () => { const hash = await world.holdFile(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="teal"/></svg>'], { type: "image/svg+xml" })); const key = crypto.randomUUID(); world.act("add_media", { file: hash, key }); world.act("set_picture", { thing: world.person, use: "avatar", picture: key }, { whole: [key] }); })()`);
      await so(priya, `all("img").some((i) => i.closest(".story[data-own], .site-nav") !== null && fromHere(i))`);
      await priya.reload();
      await so(priya, `all("img").some((i) => i.closest(".story[data-own], .site-nav") !== null && fromHere(i))`);
      await open(priya, own, "no signal here");
      await so(priya, `find(".story-card", "no signal here") !== undefined && fromHere(space().querySelector(".story-image"))`);
      await press(priya, ".story-close");
    });
    await settled(priya);
    await so(tomek, `world.who("${here.demo.people["priya" as keyof typeof here.demo.people]}")?.picture !== ${JSON.stringify(before)}`);
    await tomek.reload();
    await so(tomek, `find(".story[data-story]", "pri") !== undefined`);
    await open(tomek, `find(".story[data-story]", "pri")`, "no signal here");
    await so(tomek, `find(".story-card", "no signal here") !== undefined && loaded(space().querySelector(".story-image"))`);
    await done(priya, tomek);
  });

  test("in a chat, pictures wait in order with the words around them, and one that's taken back is never sent", async () => {
    const [priya, tomek] = await Promise.all([roomful(PRIYA), roomful(TOMEK)]);
    for (const p of [priya, tomek]) {
      await so(p, `words().length > 0`);
      await Bun.sleep(600);
      await p.evaluate(`(() => { const s = space().querySelector(".items-scroll"); s.scrollTop = s.scrollHeight; })()`);
    }
    const send = async (text: string, ...names: string[]) => {
      if (names.length > 0) {
        await choose(priya, ".composer input[type=file]", ...names);
        await so(priya, `space().querySelectorAll(".attach-file[data-state=chosen]").length === ${String(names.length)}`);
      }
      await type(priya, ".composer .cm-content", text);
      // Until it's been looked at, it can't be sent.
      await so(priya, `[...space().querySelectorAll(".attach-file[data-state=chosen] img")].every(loaded)`);
      await Bun.sleep(300);
      await priya.keyboard.press("Enter");
      await so(priya, `words().includes(${JSON.stringify(text)})`);
    };
    await without([priya], async () => {
      await send("away one");
      await send("away two", "o4.svg");
      await send("away wrong", "o5.svg");
      await send("away three");
      await so(priya, `fromHere(item("away two")?.querySelector(".attachment-image"))`);
      await priya.reload();
      await so(priya, `fromHere(item("away two")?.querySelector(".attachment-image")) && fromHere(item("away wrong")?.querySelector(".attachment-image"))`);
      await so(priya, `item("away wrong").querySelector(".item-take-back") !== null`);
      await priya.evaluate(`item("away wrong").querySelector(".item-take-back").click()`);
      await so(priya, `item("away wrong") === undefined`);
    });
    await so(tomek, `words().includes("away three") && loaded(item("away two")?.querySelector(".attachment-image"))`, 25_000);
    for (const p of [priya, tomek]) expect(await p.evaluate(`words().filter((w) => w.startsWith("away"))`)).toEqual(["away one", "away two", "away three"]);
    await settled(priya);
    await so(priya, `space().querySelector(".item-take-back") === null`);
    expect(await priya.evaluate(`document.querySelector(".unsent") === null`)).toBe(true);
    await done(priya, tomek);
  });

  test("a file that's too big to keep, or that there's no room for, is said to be only in this tab; closed before it was sent, its words are given back", async () => {
    const [priya, tomek] = await Promise.all([photoloop(PRIYA), photoloop(TOMEK)]);
    await so(priya, `all("article.item").length > 0`);
    await so(tomek, `all("article.item").length > 0`);
    const risk = `document.querySelector("[data-risk]")?.textContent ?? ""`;
    await without([priya], async () => {
      await priya.evaluate("roomLeft = 100");
      await share(priya, "much too big", "o6.svg");
      await so(priya, `(${risk}).includes("“o6.svg” is too big to keep on this device. Until it's sent, it's only in this tab: leave it open.")`);
      expect(await priya.evaluate(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`)).toBe(true);
      await so(priya, `fromHere(item("much too big")?.querySelector(".attachment-image"))`);
    });
    // Left open, it's sent.
    await so(tomek, `loaded(item("much too big")?.querySelector(".attachment-image"))`, 25_000);
    await so(priya, `(${risk}) === ""`);
    await settled(priya);

    await without([priya], async () => {
      await priya.evaluate("roomLeft = null; full = true");
      await share(priya, "no room for this", "o7.svg");
      await so(priya, `(${risk}).includes("There's no room on this device to keep “o7.svg”.")`);
      // Gone without asking.
      await priya.evaluate(`window.addEventListener("beforeunload", (e) => { e.stopImmediatePropagation(); }, true)`);
      priya.once("dialog", (d) => { void d.accept(); });
      await priya.reload();
      await so(priya, `item("no room for this") !== undefined`);
    });
    await so(priya, `document.querySelector(".unsent")?.textContent.includes("Your post wasn't added. “o7.svg” had no room on this device, and the page was closed before it was sent.")`, 25_000);
    expect(await priya.evaluate(`document.querySelector(".unsent-words").textContent`)).toBe("no room for this");
    expect(await priya.evaluate(`[...document.querySelectorAll(".unsent button")].map((b) => b.textContent)`)).toEqual(["Copy", "Discard"]);
    await so(priya, `item("no room for this") === undefined`);
    await priya.evaluate(`[...document.querySelectorAll(".unsent button")].at(-1).click()`);
    await so(priya, `document.querySelector(".unsent") === null`);
    expect(await tomek.evaluate(`item("no room for this") === undefined`)).toBe(true);
    await done(priya, tomek);
  });

  test("what the server won't take is kept with its file, over a reload, to be sent again or let go", async () => {
    const [priya, tomek] = await Promise.all([roomful(PRIYA), roomful(TOMEK)]);
    await so(tomek, `words().length > 0`);
    const at = await tomek.evaluate(`(async () => { const key = crypto.randomUUID(); const o = await world.act("start_thread", { on: "${place("general")}", name: "for a while", key }).done; return o.ok ? key : o.why; })()`);
    const base = new URL(priya.url()).origin;
    await priya.goto(`${base}/https/roomful.chat/channels/${place("pond")}/${String(at)}`);
    await type(priya, ".space-items .composer .cm-content, .composer .cm-content", "here i was");
    await priya.keyboard.press("Enter");
    await so(priya, `item("here i was") !== undefined && world.waiting === 0`);
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    await choose(priya, ".composer input[type=file]", "o8.svg");
    await so(priya, `space().querySelector(".attach-file[data-state=chosen]") !== null`);
    await type(priya, ".composer .cm-content", "one more thing");
    await Bun.sleep(300);
    await priya.keyboard.press("Enter");
    await so(priya, `fromHere(item("one more thing")?.querySelector(".attachment-image"))`);
    expect(await tomek.evaluate(`world.act("remove", { thing: ${JSON.stringify(at)} }).done.then((o) => o.ok)`)).toBe(true);
    await priya.setOfflineMode(false);
    const notice = `document.querySelector(".unsent")`;
    await so(priya, `${notice}?.textContent.includes("wasn't added") && ${notice}.textContent.includes("one more thing")`, 25_000);
    await priya.reload();
    await so(priya, `${notice} !== null && loaded(${notice}.querySelector(".unsent-files img")) && ${notice}.querySelector(".unsent-files a").download === "o8.svg"`);
    expect(await priya.evaluate(`[...${notice}.querySelectorAll("button")].map((b) => b.textContent)`)).toEqual(["Try again", "Copy", "Discard"]);
    await priya.evaluate(`[...${notice}.querySelectorAll("button")].at(-1).click()`);
    await so(priya, `${notice} === null`);
    await settled(priya);
    await done(priya, tomek);
  });
});
