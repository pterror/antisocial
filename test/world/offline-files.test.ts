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
    for (let i = 0; i < 12; i++) await Bun.write(join(files, `o${String(i)}.svg`), picture(i * 40, "circle").replace("</svg>", `<!--${crypto.randomUUID()}--></svg>`));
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
      // Another, taken back from where it's looked at.
      await priya.evaluate(`space().querySelector(".story-add").click()`);
      await choose(priya, ".story-new input[type=file]", "o9.svg");
      await type(priya, ".story-new-text", "not this one");
      await press(priya, ".story-new-share");
      await so(priya, `space().querySelector(".story-new") === null`);
      await open(priya, own, "not this one");
      await so(priya, `find(".story-card", "not this one")?.querySelector(".item-take-back") != null`);
      await press(priya, ".story-pause");
      await press(priya, ".story-card .item-take-back", "Discard");
      await so(priya, `find(".story-card", "not this one") === undefined`);
      await priya.keyboard.press("Escape");
      await so(priya, `space().querySelector(".story-viewer") === null`);
      await priya.evaluate(`${own}.click()`);
      await so(priya, `space().querySelector(".story-card") !== null`);
      expect(await priya.evaluate(`find(".story-card", "not this one") === undefined`)).toBe(true);
      await priya.keyboard.press("Escape");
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

  test("a post that's deleted while its picture is on its way is gone with it, and has one way out at a time", async () => {
    const [priya, tomek] = await Promise.all([roomful(PRIYA), roomful(TOMEK)]);
    for (const p of [priya, tomek]) await so(p, `words().length > 0`);
    // The bytes never arrive.
    await priya.evaluate(`{ const real = window.fetch; window.pieces = 0; window.fetch = (at, init) => { if (init?.method !== "PATCH") return real(at, init); pieces++; return new Promise((_, no) => { init.signal?.addEventListener("abort", () => { pieces--; no(new DOMException("aborted", "AbortError")); }); }); }; }`);
    await choose(priya, ".composer input[type=file]", "o10.svg");
    await so(priya, `space().querySelector(".attach-file[data-state=chosen] img") !== null && loaded(space().querySelector(".attach-file[data-state=chosen] img"))`);
    await type(priya, ".composer .cm-content", "half of it");
    await Bun.sleep(300);
    await priya.keyboard.press("Enter");
    await so(priya, `fromHere(item("half of it")?.querySelector(".attachment-image")) && item("half of it").dataset.waiting === undefined && world.waiting === 0 && pieces === 1`);
    await so(tomek, `item("half of it") !== undefined`);
    const picture = (await priya.evaluate(`[...item("half of it").querySelectorAll("[data-thing], .attachment")].map((x) => x.dataset.thing ?? x.dataset.id).find((x) => x) ?? null`)) as string | null;
    const ways = async () => {
      await priya.evaluate(`item("half of it").querySelector(".person-actions-open").click()`);
      await so(priya, `all(".person-actions-menu:popover-open .person-action").length > 0`);
      return priya.evaluate(`[item("half of it").querySelector(".item-take-back") !== null, all(".person-actions-menu:popover-open .person-action").some((x) => x.textContent.includes("Delete Message"))]`);
    };
    expect(await ways()).toEqual([false, true]);
    await press(priya, ".person-actions-menu:popover-open .person-action", "Delete Message");
    await press(priya, ".confirm-yes");
    for (const p of [priya, tomek]) await so(p, `item("half of it") === undefined`);
    await so(priya, "pieces === 0");
    await settled(priya);
    await priya.reload();
    await so(priya, `words().length > 0 && item("half of it") === undefined && document.querySelector(".unsent") === null`);
    if (picture !== null) expect(await priya.evaluate(`fetch("/media/${picture}").then((r) => r.status)`)).toBe(404);
    await done(priya, tomek);
  });

  test("words refused in a page and a picture refused in a chat are in one notice, each there again after a reload and let go by itself, also in another tab", async () => {
    const [priya, tomek] = await Promise.all([here.as(PRIYA, "jotter.notes/"), roomful(TOMEK)]);
    await so(priya, `all(".tree-new").length === 1 && all(".tree-link").length > 0`);
    await priya.evaluate(`all(".tree-new")[0].click()`);
    await so(priya, `space().querySelector(".page-title")?.value === "Untitled" || space().querySelector(".page-title")?.textContent === "Untitled"`);
    await priya.evaluate(`space().querySelector(".page-title").select()`);
    await priya.keyboard.type("shared for a bit");
    await priya.keyboard.press("Enter");
    await priya.keyboard.type("one");
    await so(priya, "world.waiting === 0");
    const page = priya.url().split("/").at(-1) ?? "";
    const act = (p: Page, name: string, args: unknown) => p.evaluate(`world.act(${JSON.stringify(name)}, ${JSON.stringify(args)}).done.then((o) => { if (!o.ok) throw new Error(o.why); return o.thing; })`);
    for (const may of ["see", "write"]) await act(priya, "allow", { thing: page, act: may, stand: "self", who: here.demo.people["tomek" as keyof typeof here.demo.people] });
    const thread = crypto.randomUUID();
    await act(priya, "start_thread", { on: place("general"), name: "not for long", key: thread });

    const base = new URL(tomek.url()).origin;
    await tomek.goto(`${base}/https/jotter.notes/${page}`);
    const line = `space()?.querySelector(".cm-content")`;
    await so(tomek, `${line}?.textContent.includes("one") && ${line}.contentEditable === "true"`);
    const chat = `${base}/https/roomful.chat/channels/${place("pond")}/${thread}`;
    await Bun.sleep(1500);
    await tomek.evaluate(`WebSocket.prototype.send = () => undefined`);
    await tomek.evaluate(`(() => { const c = ${line}; c.focus(); getSelection().selectAllChildren(c); getSelection().collapseToEnd(); })()`);
    await tomek.keyboard.press("End");
    await tomek.keyboard.type(" on the train");
    await so(tomek, "world.waiting > 0 && world.unstored === null");
    // Nothing of it reached the server yet, and nothing does from the next page either.
    await tomek.evaluateOnNewDocument(`{ const { send } = WebSocket.prototype; window.mute = sessionStorage.mute === "yes"; WebSocket.prototype.send = function (m) { if (window.mute && String(m).startsWith('{"act"')) return; send.call(this, m); }; }`);
    await tomek.evaluate(`sessionStorage.mute = "yes"`);
    await tomek.goto(chat);
    await choose(tomek, ".composer input[type=file]", "o11.svg");
    await so(tomek, `loaded(space().querySelector(".attach-file[data-state=chosen] img"))`);
    await type(tomek, ".composer .cm-content", "in the tunnel");
    await Bun.sleep(300);
    await tomek.keyboard.press("Enter");
    await so(tomek, `fromHere(item("in the tunnel")?.querySelector(".attachment-image"))`);
    await so(tomek, "world.unstored === null");
    for (const may of ["write", "see"]) await act(priya, "allow", { thing: page, act: may, stand: "self", who: here.demo.people["tomek" as keyof typeof here.demo.people], yes: false });
    await act(priya, "remove", { thing: thread });
    await tomek.evaluate(`sessionStorage.mute = "no"`);
    await tomek.goto(`${base}/https/quipline.social/`);

    const parts = `[...document.querySelectorAll(".unsent-page")].map((p) => [p.querySelector("strong").textContent, p.querySelector(".unsent-words")?.textContent ?? "", p.querySelectorAll(".unsent-files img").length])`;
    const both = [[`Your message wasn't added.`, "in the tunnel", 1], ["What you wrote on “shared for a bit” wasn't added.", "one on the train", 0]];
    // One behind the other isn't asked, as it draws nothing.
    const like = async (p: Page, want: unknown[][]) => {
      await p.bringToFront();
      await so(p, `JSON.stringify((${parts}).map(([, w, n]) => [w, n])) === ${JSON.stringify(JSON.stringify(want.map(([, w, n]) => [w, n])))}`, 25_000);
    };
    await like(tomek, both);
    await tomek.reload();
    await like(tomek, both);
    await so(tomek, `loaded(document.querySelector(".unsent-files img"))`);
    const other = await tomek.browserContext().newPage();
    await other.goto(`${base}/https/quipline.social/`);
    await like(other, both);
    // Let go in one tab it's gone in the other, and what's left is as it was.
    const letGo = (p: Page, words: string) => p.evaluate(`[...document.querySelectorAll(".unsent-page")].find((x) => x.textContent.includes(${JSON.stringify(words)})).querySelector(".unsent-choices button:last-child").click()`);
    await letGo(other, "in the tunnel");
    for (const p of [tomek, other]) await like(p, both.slice(1));
    await tomek.reload();
    await like(tomek, both.slice(1));
    await letGo(tomek, "on the train");
    for (const p of [other, tomek]) await like(p, []);
    await so(tomek, `document.querySelector(".unsent") === null`);
    await tomek.reload();
    await so(tomek, `all("article.item").length > 0`);
    await settled(tomek);
    expect(await tomek.evaluate(`document.querySelector(".unsent") === null`)).toBe(true);
    await done(priya, tomek);
  });
});
