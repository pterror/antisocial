/**
 * Jotter in a real browser, by several people at once, over the real server and the demo world.
 * Needs what `server.ts` needs, and `BROWSER_PATH`, a Chromium; skipped without.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import puppeteer, { type Browser, type BrowserContext, type KeyInput, type Page } from "puppeteer-core";
import { makeDemo, type Demo } from "../../ui/demo.ts";
import { servePages } from "../../ui/serve.ts";
import { soYet, threw } from "./people.ts";
import { CLEANUP_MS, canRun, startServer, type Server } from "./server.ts";

setDefaultTimeout(30_000);
const HERE = `
  window.space = () => document.querySelector(".space-host")?.shadowRoot;
  window.all = (at) => [...(space()?.querySelectorAll(at) ?? [])];
  window.text = (at) => all(at).map((x) => x.textContent.trim());
  // Each line as its block's type, "x" where it's done, and its words, without what's only drawn there.
  window.lines = () => all(".document-body .cm-line").map((l) => { const c = l.cloneNode(true); c.querySelectorAll(".block-marker, .cm-placeholder").forEach((m) => m.remove()); return [l.dataset.block + (l.dataset.checked === undefined ? "" : " x"), c.textContent].join(": "); });
  window.title = () => space()?.querySelector(".page-title")?.value;
  window.link = (name) => all(".tree-link").find((a) => a.textContent.trim() === name);
  window.press = (at, says) => { const e = all(at).find((x) => says === undefined || x.textContent.trim() === says); if (e === undefined) throw new Error("nothing at " + at); e.click(); };
  // Puts the cursor in the line that starts with this, so many letters from its start, or at its end.
  window.cursor = (start, at) => {
    const line = all(".document-body .cm-line").find((l) => l.textContent.includes(start));
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let left = at ?? Infinity; let node = null;
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) { if (n.parentElement.closest(".block-marker") !== null) continue; node = n; if (left <= n.length) break; left -= n.length; }
    space().querySelector(".document-body .cm-content").focus();
    document.getSelection().collapse(node ?? line, node === null ? 0 : Math.min(left, node.length));
  };
`;

describe.skipIf(!canRun || process.env.BROWSER_PATH === undefined)("Jotter", () => {
  let server: Server;
  let pages: Awaited<ReturnType<typeof servePages>>;
  let demo: Demo;
  let browser: Browser;
  let base = "";
  const problems: string[] = [];

  /**
   * A browser of somebody's own. An answer to a page that has closed can be taken for the answer to
   * this, as puppeteer 23 numbers what it asks of each page and of the browser alike.
   */
  const own = async (): Promise<BrowserContext> => {
    try {
      return await browser.createBrowserContext();
    } catch (e) {
      if (!String(e).includes("Session with given id not found")) throw e;
      return own();
    }
  };
  /** A browser of somebody's own, signed in as them, on a page; null is a visitor's. */
  const as = async (who: number | null, place = ""): Promise<Page> => {
    const page = await (await own()).newPage();
    await page.setViewport({ width: 1400, height: 850 });
    page.on("pageerror", (e) => { problems.push(String(e)); });
    // A part of the editor that failed is only said here, and from then on what's typed stays on the screen.
    page.on("console", (m) => { if (m.text().includes("plugin crashed")) problems.push(m.text()); });
    await page.evaluateOnNewDocument(HERE);
    if (who !== null) {
      await page.goto(`${base}/build`);
      await page.evaluate((account) => fetch("/sign-in/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }) }).then(() => undefined), demo.accounts[who]?.account);
    }
    await page.goto(`${base}/https/jotter.notes/${demo.places[place] ?? place}`);
    return page;
  };
  const middle = async (page: Page, word: string) => (await page.evaluate(`(() => { const r = all(".document-body .cm-line").findLast((l) => l.textContent.includes(${JSON.stringify(word)})).getBoundingClientRect(); return [r.left + 30, r.top + r.height / 2]; })()`)) as [number, number];
  /** Drags the block under another. */
  const drag = async (page: Page, word: string, under: string) => {
    // While one page is becoming another, what's under the mouse isn't the page: it goes on moving until it is.
    for (let i = 0; ; i++) {
      const [x, y] = await middle(page, word);
      await page.mouse.move(x + (i % 20), y);
      if (await page.evaluate(`(() => { const h = space().querySelector(".block-handle"); const r = h.getBoundingClientRect(); return h.dataset.state === "shown" && Math.abs(r.top + r.height / 2 - ${String(y)}) < 26; })()`)) break;
      if (i > 100) throw new Error(`no handle at ${word}`);
      await Bun.sleep(50);
    }
    const grip = (await page.evaluate(`(() => { const r = space().querySelector(".block-handle-grip").getBoundingClientRect(); return [r.left + 5, r.top + 5]; })()`)) as [number, number];
    await page.mouse.move(...grip);
    await page.mouse.down();
    await page.mouse.move(grip[0], grip[1] + 10, { steps: 4 });
    // The page may scroll meanwhile, so it's followed until the line says that's where it goes.
    for (let i = 0; ; i++) {
      const [, to] = await middle(page, under);
      await page.mouse.move(grip[0], to + 5, { steps: 3 });
      await Bun.sleep(30);
      if (await page.evaluate(`(() => { const l = space().querySelector(".block-drop")?.getBoundingClientRect(); const r = all(".document-body .cm-line").findLast((x) => x.textContent.includes(${JSON.stringify(under)})).getBoundingClientRect(); return l !== undefined && Math.abs(l.top + l.height / 2 - r.bottom) < 5; })()`)) break;
      if (i > 60) throw new Error(`no line under ${under}`);
    }
    await page.mouse.up();
  };
  /** From the next page on, what the server says waits while `holds` finds something in it. */
  const holding = (page: Page, holds: string) => page.evaluateOnNewDocument(`{
    const held = []; window.holds = ${holds};
    window.release = () => { holds = () => false; for (const f of held.splice(0)) f(); };
    window.WebSocket = class extends WebSocket {
      constructor(...a) {
        super(...a);
        this.addEventListener("message", (e) => { if (holds(e.data)) { e.stopImmediatePropagation(); held.push(() => this.dispatchEvent(new MessageEvent("message", { data: e.data }))); } });
      }
    };
  }`);
  /** Waits until what's written here is so in the page. */
  const so = async (page: Page, test: string, timeout = 10_000): Promise<void> => {
    await page.waitForFunction(soYet(test), { timeout }).catch(async (e: unknown) => {
      throw new Error(`never so: ${test}${await threw(page)}\n${JSON.stringify(await page.evaluate("[title(), lines(), text('.problem'), document.querySelector('.unsent')?.textContent, document.querySelector('.toast')?.textContent, world.waiting]"))}`, { cause: e });
    });
  };
  const lines = (page: Page): Promise<string[]> => page.evaluate("lines()") as Promise<string[]>;
  const are = (page: Page, ...want: string[]) => so(page, `JSON.stringify(lines()) === ${JSON.stringify(JSON.stringify(want))}`);
  const keys = async (page: Page, ...pressed: KeyInput[]) => { for (const k of pressed) await page.keyboard.press(k); };
  const cursor = (page: Page, start: string, at?: number) => page.evaluate(`cursor(${JSON.stringify(start)}, ${String(at)})`);
  /** Makes a page and writes on it from its start; gives where it is. */
  const fresh = async (page: Page, name: string): Promise<string> => {
    await so(page, `all(".tree-new").length === 1 && all(".tree-link").length > 0`);
    await page.evaluate(`press(".tree-new")`);
    await so(page, `title() === "Untitled" && lines().length === 1`);
    await page.evaluate(`space().querySelector(".page-title").select()`);
    await page.keyboard.type(name);
    await keys(page, "Enter");
    await so(page, `link(${JSON.stringify(name)}) !== undefined`);
    return new URL(page.url()).pathname.split("/").at(-1) ?? "";
  };
  const saved = (page: Page) => so(page, `window.world.waiting === 0`);
  const done = (...p: Page[]) => Promise.all(p.map((x) => x.browserContext().close()));

  beforeAll(async () => {
    server = await startServer();
    pages = await servePages({ port: 0, world: server.url });
    base = `http://127.0.0.1:${String(pages.port)}`;
    demo = await makeDemo(server.url);
    browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox"] });
  }, 90_000);
  afterAll(async () => {
    await browser.close();
    await pages.stop();
    await server.close();
    expect(problems).toEqual([]);
  }, CLEANUP_MS);

  test("a page left while its store was still opening doesn't keep the next from storing", async () => {
    const page = await (await own()).newPage();
    await page.evaluateOnNewDocument(HERE);
    // On the first page, the browser gets to opening the database only as that page is left.
    await page.evaluateOnNewDocument(`if (location.pathname.includes("quipline")) {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name, version) {
        if (name !== "world") return open.call(this, name, version);
        const asked = window.asked = {};
        addEventListener("pagehide", () => { Object.assign(open.call(this, name, version), asked); });
        return asked;
      };
    }`);
    await page.goto(`${base}/build`);
    await page.evaluate((account) => fetch("/sign-in/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }) }).then(() => undefined), demo.accounts[0]?.account);
    await page.goto(`${base}/https/quipline.social/`);
    await so(page, `window.asked?.onsuccess !== undefined`);
    await page.goto(`${base}/https/jotter.notes/${String(demo.places.frogsPage)}`);
    await so(page, `link("books 📚") !== undefined`);
    await page.evaluate(`new Promise((yes, no) => {
      const until = performance.now() + 8000;
      const look = () => {
        const r = indexedDB.open("world", 2);
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const all = r.result.transaction("views").objectStore("views").getAllKeys();
          all.onsuccess = () => {
            r.result.close();
            if (["text", "holds", "pages"].every((v) => all.result.some((k) => k.split(" ")[1] === v))) yes();
            else if (performance.now() > until) no(new Error("only stored: " + all.result.join()));
            else setTimeout(look, 100);
          };
        };
      };
      setTimeout(() => no(new Error("the store never opened")), 10000);
      look();
    })`);
    // They're there again with nothing from the server.
    await holding(page, "() => true");
    await page.goto(`${base}/https/jotter.notes/${String(demo.places.frogsPage)}`);
    await so(page, `lines().length > 0 && link("books 📚") !== undefined`);
    await done(page);
  });

  test("a page is drawn as its blocks, with its tags and links, and those that link to it", async () => {
    const priya = await as(0, "readingPage");
    await are(priya, "heading-2: papers", "to-do x: that local-first paper tomek sent", "to-do: the CRDT survey dae keeps quoting", "heading-2: books", "numbered: The Frog Book", "numbered: Small Networks", "quote: read slower than you think");
    await so(priya, `JSON.stringify([title(), text(".block-marker"), text(".tag"), text(".links-out .link")]) === ${JSON.stringify(JSON.stringify(["to read", ["1.", "2."], ["todo"], ["the antisocial network"]]))}`);
    await priya.evaluate(`press(".links-out .link")`);
    await so(priya, `title() === "the antisocial network" && text(".backlink-title").length === 2`);
    await so(priya, `text(".backlink-excerpt").sort().join() === "papers,tree frogs: suction feet. dae was right"`);
    await priya.goBack();
    await so(priya, `title() === "to read"`);
    await priya.evaluate(`link("2026-12-25") ?? press(".tree-link", all(".tree-link").find((a) => /^\\d{4}-/.test(a.textContent)).textContent)`);
    await priya.evaluate(`all(".tree-link").find((a) => /^\\d{4}-/.test(a.textContent)).click()`);
    await so(priya, `text(".page-day").join() === "Daily note"`);
    await done(priya);
  });

  test("the graph shows every page and leads to each; a database is a table", async () => {
    const priya = await as(0);
    await so(priya, `all(".graph-node").length === 10 && all(".graph-edge").length === 4`);
    const node = await priya.evaluateHandle(`all(".graph-node").find((a) => a.textContent.includes("ideas pile")).querySelector("circle")`);
    await (node as unknown as { click: () => Promise<void> }).click();
    await so(priya, `title() === "ideas pile"`);
    await priya.evaluate(`link("books 📚").click()`);
    await so(priya, `all(".table").length === 1`);
    expect(await priya.evaluate(`all(".table tr").map((r) => [...r.children].map((c) => c.textContent))`)).toEqual([["title", "author", "status"], ["The Frog Book", "M. Okonkwo", "reading"], ["Ponds of Northern Europe", "H. Lindqvist", "done"], ["Small Networks", "R. Abara", "want to read"]]);
    await done(priya);
  });

  test("writing: shortcuts, Enter and Backspace in each type, checking, undo", async () => {
    const priya = await as(0);
    await fresh(priya, "how to write");
    await priya.keyboard.type("# Frogs");
    await keys(priya, "Enter");
    await priya.keyboard.type("small and green");
    await keys(priya, "Enter");
    await priya.keyboard.type("[] count them");
    await keys(priya, "Enter");
    await priya.keyboard.type("draw them");
    await priya.keyboard.down("Control");
    await keys(priya, "Enter");
    await priya.keyboard.up("Control");
    await keys(priya, "Enter", "Enter");
    await priya.keyboard.type("```one");
    await keys(priya, "Enter");
    await priya.keyboard.type("two");
    const all = ["heading-1: Frogs", "text: small and green", "to-do: count them", "to-do x: draw them", "code: one", "code: two"];
    await are(priya, ...all);
    await saved(priya);
    await priya.reload();
    await are(priya, ...all);
    await cursor(priya, "count them", 0);
    await keys(priya, "Backspace");
    await are(priya, ...all.with(2, "text: count them"));
    await keys(priya, "Backspace");
    await are(priya, "heading-1: Frogs", "text: small and greencount them", ...all.slice(3));
    await priya.keyboard.down("Control");
    await keys(priya, "z", "z");
    await priya.keyboard.up("Control");
    await are(priya, ...all);
    await priya.evaluate(`all(".block-check")[0].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }))`);
    await are(priya, ...all.with(2, "to-do x: count them"));
    await done(priya);
  });

  test("marks pair within a block, and never with one in the next", async () => {
    const priya = await as(0);
    await fresh(priya, "marks");
    await priya.keyboard.type("*alone");
    await keys(priya, "Enter");
    await priya.keyboard.type("also* and *slanted* here");
    await so(priya, `lines().length === 2 && all(".document-body em, .document-body [class*=emphasis]").length > 0`);
    expect(await priya.evaluate(`all(".document-body em, .document-body [class*=emphasis]").map((e) => e.textContent.replaceAll("*", "")).join("|")`)).toBe("slanted");
    await done(priya);
  });

  test("the menus: \"/\" turns a block and makes a page, \"[[\" links, and a block's own menu", async () => {
    const priya = await as(0);
    await fresh(priya, "menus");
    await priya.keyboard.type("/quo");
    await so(priya, `text(".cm-tooltip-autocomplete li").join().includes("Quote")`);
    await Bun.sleep(100);
    await keys(priya, "Enter");
    await priya.keyboard.type("so it goes");
    await keys(priya, "Enter");
    await priya.keyboard.type("see [[ide");
    await so(priya, `text(".cm-tooltip-autocomplete li").join().includes("ideas pile")`);
    await Bun.sleep(100);
    await keys(priya, "Enter");
    await so(priya, `text(".links-out .link").join() === "ideas pile"`);
    expect((await lines(priya))[0]).toBe("quote: so it goes");
    // The handle beside the first block.
    const over = async (start: string) => {
      const at = (await priya.evaluate(`(() => { const r = all(".document-body .cm-line").find((l) => l.textContent.includes(${JSON.stringify(start)})).getBoundingClientRect(); return [r.left + 30, r.top + r.height / 2]; })()`)) as [number, number];
      // A pointer goes on moving; one move alone can be before what's under it is known.
      for (let i = 0; i < 20 && !(await priya.evaluate(`space().querySelector(".block-handle").dataset.state === "shown"`)); i++) {
        await priya.mouse.move(at[0] + i, at[1]);
        await Bun.sleep(30);
      }
      await so(priya, `space().querySelector(".block-handle").dataset.state === "shown"`);
    };
    await over("so it goes");
    await priya.evaluate(`press(".block-handle-grip")`);
    await so(priya, `space().querySelector(".block-menu").dataset.state === "open"`);
    await priya.evaluate(`press(".block-menu [data-menu=duplicate]")`);
    await so(priya, `lines().filter((l) => l === "quote: so it goes").length === 2`);
    await over("so it goes");
    await priya.evaluate(`press(".block-handle-grip")`);
    await priya.evaluate(`press("[data-menu=move-to]")`);
    await so(priya, `all(".block-menu [data-page]").length > 0`);
    await priya.evaluate(`all(".block-menu [data-page]").find((b) => b.textContent.includes("ideas pile")).click()`);
    await so(priya, `lines().filter((l) => l === "quote: so it goes").length === 1`);
    // Dragged under the other.
    await over("so it goes");
    const grip = (await priya.evaluate(`(() => { const r = space().querySelector(".block-handle-grip").getBoundingClientRect(); return [r.left + 5, r.top + 5]; })()`)) as [number, number];
    await priya.mouse.move(...grip);
    await priya.mouse.down();
    await priya.mouse.move(grip[0], grip[1] + 20, { steps: 4 });
    await priya.mouse.move(grip[0], grip[1] + 80, { steps: 6 });
    await Bun.sleep(100);
    await priya.mouse.up();
    await so(priya, `lines().at(-1) === "quote: so it goes"`);
    await priya.evaluate(`press(".links-out .link")`);
    await are(priya, "text: stories that fade instead of vanishing?", "quote: so it goes");
    await priya.goBack();
    await so(priya, `title() === "menus"`);
    await cursor(priya, "so it goes");
    await keys(priya, "Enter");
    await priya.keyboard.type("/page");
    await so(priya, `text(".cm-tooltip-autocomplete li").join().startsWith("Page")`);
    await Bun.sleep(100);
    await keys(priya, "Enter");
    await so(priya, `title() === "Untitled" && text(".tree-node .tree-node .tree-link").includes("Untitled")`);
    await priya.goBack();
    await so(priya, `title() === "menus" && lines().at(-1).includes("Untitled")`);
    await done(priya);
  });

  /** Every answer comes this much later, in ms, from the next page on. */
  const late = (page: Page, ms = 150) => page.evaluateOnNewDocument(`window.WebSocket = class extends WebSocket {
    constructor(...a) {
      super(...a);
      this.addEventListener("message", (e) => { if (e.isTrusted) { e.stopImmediatePropagation(); setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: e.data })), ${String(ms)}); } });
    }
  }`);
  for (const ms of [0, 150]) test(`a copy of a page has its blocks, tags and the pages in it${ms === 0 ? "" : ", also with late answers"}`, async () => {
    const priya = await as(0, "networkPage");
    if (ms > 0) {
      await late(priya, ms);
      await priya.reload();
    }
    await so(priya, `title() === "the antisocial network"`);
    const was = priya.url();
    await priya.evaluate(`press(".page-actions-open")`);
    await priya.evaluate(`press("[data-menu=duplicate]", "Duplicate")`);
    await so(priya, `location.href !== ${JSON.stringify(was)} && title() === "the antisocial network"`);
    await are(priya, "text: every app is a view over the same things", "text: a post is one op, born in its place", "text: find out where it doesn't fit");
    await so(priya, `text(".links-out .link").join() === "ideas pile"`);
    // Its link is to the copy of the page in it.
    await priya.evaluate(`press(".links-out .link")`);
    await so(priya, `title() === "ideas pile" && text(".tag").join() === "todo" && !location.href.endsWith(${JSON.stringify(demo.places.ideasPage)})`);
    await done(priya);
  });

  test("search finds pages by title and by what's written on them, also just now", async () => {
    const priya = await as(0);
    await fresh(priya, "gulls");
    await priya.keyboard.type("they steal quiches by the lighthouse");
    await saved(priya);
    const search = async (words: string) => {
      await priya.evaluate(`(() => { const i = space().querySelector(".note-search-input"); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    };
    await search("quiches lighthouse");
    await so(priya, `text(".note-search-count").join() === "1 page" && text(".note-search-line").join() === "they steal quiches by the lighthouse"`);
    await search("frog");
    await so(priya, `text(".note-search-title").includes("frogs (research)")`);
    await search("nothingatall");
    await so(priya, `text(".note-search-count").join() === "No matches"`);
    await done(priya);
  });

  test("two write in one paragraph at once, and split it, and both end with the same", async () => {
    const [priya, tomek] = await Promise.all([as(0, "frogsPage"), as(1, "frogsPage")]);
    const start = ["text: tree frogs: suction feet. dae was right"];
    await Promise.all([are(priya, ...start), are(tomek, ...start)]);
    await cursor(priya, "tree frogs", 10);
    await cursor(tomek, "tree frogs");
    await Promise.all([priya.keyboard.type(" (the small ones)", { delay: 15 }), tomek.keyboard.type(", as ever, about feet", { delay: 15 })]);
    const both = ["text: tree frogs (the small ones): suction feet. dae was right, as ever, about feet"];
    await Promise.all([are(priya, ...both), are(tomek, ...both)]);
    await cursor(tomek, "tree frogs", 28);
    await Promise.all([
      (async () => { await keys(tomek, "Enter"); await tomek.keyboard.type("so: ", { delay: 15 }); })(),
      priya.keyboard.type(" of them", { delay: 15 }),
    ]);
    const after = (l: string[]) => l.join("|").includes("so: ") && l.join("|").includes(" of them") && l.length === 2;
    await so(priya, `(${after.toString()})(lines())`);
    await so(tomek, `(${after.toString()})(lines())`);
    await Promise.all([saved(priya), saved(tomek)]);
    await Bun.sleep(300);
    expect(await lines(tomek)).toEqual(await lines(priya));
    await done(priya, tomek);
  });

  test("written offline, meanwhile written in by somebody else, and all of it there when they're back", async () => {
    const [priya, tomek] = await Promise.all([as(0, "frogsPage"), as(1, "frogsPage")]);
    // The page comes before the list of them, and one who has never had that can't have it offline.
    await Promise.all([so(priya, `lines().length > 0 && link("frogs (research)") !== undefined`), so(tomek, `lines().length > 0`)]);
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    const first = (await lines(priya))[0]?.slice(6, 16) ?? "";
    await cursor(priya, first, 0);
    await priya.keyboard.type("OFFLINE ");
    await cursor(priya, first);
    await keys(priya, "Enter");
    await priya.keyboard.type("[] a new to-do");
    // A page made with no connection, and written on.
    await fresh(priya, "made on a train");
    await priya.keyboard.type("- hills");
    await cursor(tomek, first, 0);
    await tomek.keyboard.type("MEANWHILE ");
    await priya.evaluate(`link("frogs (research)").click()`);
    await so(priya, `title() === "frogs (research)" && lines().includes("to-do: a new to-do")`);
    expect((await lines(tomek)).join()).not.toContain("OFFLINE");
    await priya.setOfflineMode(false);
    const back = `(() => { const l = lines(); return l[0].includes("OFFLINE") && l[0].includes("MEANWHILE") && l[1] === "to-do: a new to-do"; })()`;
    await so(tomek, back);
    await so(priya, back);
    await saved(priya);
    expect(await lines(tomek)).toEqual(await lines(priya));
    await priya.reload();
    await so(priya, `link("made on a train") !== undefined`);
    await priya.evaluate(`link("made on a train").click()`);
    await are(priya, "bulleted: hills");
    await done(priya, tomek);
  });

  /** The page's database, telling of everything this much later than it's so: a disk that's busy. */
  const slowly = (ms: number) => `for (const [of, on] of [[IDBRequest, "onsuccess"], [IDBTransaction, "oncomplete"]]) {
    const was = Object.getOwnPropertyDescriptor(of.prototype, on);
    Object.defineProperty(of.prototype, on, { ...was, set(fn) { was.set.call(this, fn === null ? null : (e) => { setTimeout(() => fn.call(this, e), ${String(ms)}); }); } });
  }`;
  for (const [how, ms, pause] of [["", 0, 1500], [", at once and with a disk that's slow", 400, 0]] as const) {
    test(`what's written offline is kept over a reload${how}`, async () => {
      const priya = await as(0);
      if (ms > 0) {
        await priya.evaluateOnNewDocument(slowly(ms));
        await priya.reload();
      }
      const name = `kept ${String(ms)}`;
      await fresh(priya, name);
      await priya.keyboard.type("before. ");
      await saved(priya);
      await server.kill();
      try {
        await so(priya, `document.querySelector("[data-offline]") !== null`);
        await priya.keyboard.type("while it was gone");
        await Bun.sleep(pause);
        await priya.reload();
        // Whatever is drawn on the way there, no page of it is short of words.
        await priya.evaluate(`window.short = []; (function look() { const l = lines(); if (title() !== undefined && title() !== ${JSON.stringify(name)} || l.length > 0 && l[0] !== "text: before. while it was gone") short.push([title(), l]); requestAnimationFrame(look); })()`);
        await are(priya, "text: before. while it was gone");
        expect(await priya.evaluate("[title(), short]")).toEqual([name, []]);
      } finally {
        await server.start();
      }
      await priya.evaluate(`window.dispatchEvent(new Event("online"))`);
      await saved(priya);
      await priya.reload();
      await are(priya, "text: before. while it was gone");
      await done(priya);
    }, 60_000);
  }

  test("offline before the list of pages ever came, one writes on the page all the same, and the list is there once they're back", async () => {
    const priya = await as(0);
    const place = await fresh(priya, "first of all");
    await priya.keyboard.type("one");
    await saved(priya);
    const other = await as(0, "quiet");
    await holding(other, `(m) => m.includes("books 📚")`);
    await other.goto(`${base}/https/jotter.notes/${place}`);
    await are(other, "text: one");
    await other.setOfflineMode(true);
    await so(other, `document.querySelector("[data-offline]") !== null`);
    expect(await other.evaluate(`all(".tree-link").length`)).toBe(0);
    await cursor(other, "one");
    await other.keyboard.type(" and two");
    await other.evaluate("holds = () => false");
    await other.setOfflineMode(false);
    await so(other, `link("books 📚") !== undefined`);
    for (const p of [priya, other]) await are(p, "text: one and two");
    await saved(other);
    await done(priya, other);
  });

  test("a block moved while another writes in it, moves it too, or is offline, is there once with all that was written", async () => {
    const [priya, tomek] = await Promise.all([as(0, "frogsPage"), as(1, "frogsPage")]);
    await Promise.all([so(priya, `lines().length > 0`), so(tomek, `lines().length > 0`)]);
    await cursor(priya, ((await lines(priya)).at(-1) ?? "").replace(/^[^:]*: /, ""));
    for (const line of ["alder", "birch", "cedar", "dogwood"]) {
      await keys(priya, "Enter");
      await priya.keyboard.type(line);
    }
    const four = (page: Page) => page.evaluate(`lines().map((l) => l.replace(/^[^:]*: /, "")).slice(-4)`) as Promise<string[]>;
    const end = (page: Page, ...want: string[]) => so(page, `JSON.stringify(lines().map((l) => l.replace(/^[^:]*: /, "")).slice(-4)) === ${JSON.stringify(JSON.stringify(want))}`);
    await end(tomek, "alder", "birch", "cedar", "dogwood");
    // While he goes on writing in it.
    await cursor(tomek, "birch");
    const writes = tomek.keyboard.type(" by the pond, where the frogs are", { delay: 25 });
    await drag(priya, "birch", "dogwood");
    await writes;
    for (const p of [priya, tomek]) await end(p, "alder", "cedar", "dogwood", "birch by the pond, where the frogs are");
    // She offline, both moving one, and he writing in it.
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    await drag(priya, "alder", "cedar");
    await end(priya, "cedar", "alder", "dogwood", "birch by the pond, where the frogs are");
    await cursor(priya, "alder");
    await priya.keyboard.type(" offline");
    await drag(tomek, "alder", "dogwood");
    await cursor(tomek, "alder", 0);
    await tomek.keyboard.type("old ");
    await end(tomek, "cedar", "dogwood", "old alder", "birch by the pond, where the frogs are");
    await priya.setOfflineMode(false);
    for (const p of [priya, tomek]) await so(p, `lines().filter((l) => l.endsWith("old alder offline")).length === 1 && lines().filter((l) => l.includes("alder")).length === 1`);
    await saved(priya);
    expect(await lines(priya)).toEqual(await lines(tomek));
    // It's found as it's written, and is the same after a reload.
    const was = await four(priya);
    await priya.reload();
    await end(priya, ...was);
    await priya.evaluate(`(() => { const i = space().querySelector(".note-search-input"); i.value = "alder offline"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await so(priya, `text(".note-search-line").join().includes("old alder offline")`);
    await done(priya, tomek);
  });

  for (const [whose, i] of [["one's own", 0], ["another's", 1]] as const) {
    test(`a click into a page just opened, ${whose}, is where one writes, however late the server answers`, async () => {
      const both = await Promise.all([as(0, "frogsPage"), as(1, "frogsPage")]);
      const [page, other] = i === 0 ? both : [both[1], both[0]];
      for (const p of both) await so(p, `lines().length > 0`);
      const at = page.url();
      await cursor(other, ((await lines(other)).at(-1) ?? "").replace(/^[^:]*: /, ""));
      await keys(other, "Enter");
      await other.keyboard.type(`count them ${String(i)}`);
      await saved(other);
      let all = await lines(other);
      for (const p of both) await are(p, ...all);
      // From now on, what the server says waits until it's let through.
      await page.evaluateOnNewDocument(`{
        const held = []; let holds = true;
        window.release = () => { holds = false; for (const f of held.splice(0)) f(); };
        window.WebSocket = class extends WebSocket {
          constructor(...a) {
            super(...a);
            this.addEventListener("message", (e) => { if (holds) { e.stopImmediatePropagation(); held.push(() => this.dispatchEvent(new MessageEvent("message", { data: e.data }))); } });
          }
        };
        // A tap or a screen reader puts the cursor somewhere, and the browser tells of it a moment later.
        window.untold = false;
        window.addEventListener("selectionchange", (e) => { if (untold && e.isTrusted) e.stopImmediatePropagation(); }, true);
      }`);
      for (const [n, when] of ["before the key", "between two keys", "after them", "before the browser tells where"].entries()) {
        // What's shown is written down within a second.
        await Bun.sleep(1200);
        await page.goto("about:blank");
        await cursor(other, (all[0] ?? "").replace(/^[^:]*: /, ""), 0);
        await other.keyboard.type(`MEANWHILE ${String(n)} `);
        await saved(other);
        await page.goto(at);
        await are(page, ...all);
        const [x, y] = (await page.evaluate(`(() => { const line = all(".document-body .cm-line").at(-1); const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let t = walk.nextNode(); while (!t.textContent.includes("them")) t = walk.nextNode(); const r = document.createRange(); r.setStart(t, t.textContent.lastIndexOf(" them")); r.setEnd(t, t.textContent.lastIndexOf(" them") + 1); const b = r.getBoundingClientRect(); return [b.left, b.top + b.height / 2]; })()`)) as [number, number];
        if (when === "before the browser tells where") {
          await page.evaluate(`untold = true; const l = lines().at(-1).replace(/^[^:]*: /, ""); cursor(l, l.lastIndexOf(" them")); release()`);
          await so(page, `lines()[0].includes("MEANWHILE ${String(n)}")`);
        } else await page.mouse.click(x, y);
        if (when === "before the key") await page.evaluate("release()");
        await page.keyboard.type(" a");
        if (when === "between two keys") await page.evaluate("release()");
        await page.keyboard.type("nd");
        if (when === "after them") await page.evaluate("release()");
        all = all.with(0, (all[0] ?? "").replace(": ", `: MEANWHILE ${String(n)} `)).with(-1, (all.at(-1) ?? "").replace(" them", " and them"));
        for (const p of both) await are(p, ...all);
        await saved(page);
      }
      await done(...both);
    });
  }

  /** What says whether somebody may write, and what came of what they did. */
  const RIGHTS = `(m) => m.includes('"write"') || m.startsWith('{"done"') || m.startsWith('{"refused"') || m.includes('"refused":"')`;
  const allow = (page: Page, place: string, act: string, yes = true) => page.evaluate(async (args) => { const o = await (window as unknown as { world: { act: (a: string, x: unknown) => { done: Promise<{ ok: boolean; why?: string }> } } }).world.act("allow", args).done; if (!o.ok) throw new Error(o.why); }, { thing: place, act, stand: "self", who: demo.people.tomek, yes });
  const unsent = (page: Page) => page.evaluate(`[...document.querySelectorAll(".unsent-page")].map((p) => p.querySelector("p").textContent + " / " + (p.querySelector(".unsent-words")?.textContent ?? ""))`) as Promise<string[]>;

  test("on a first visit to another's page one writes at once, and it's sent when the server says they may", async () => {
    const [priya, tomek] = await Promise.all([as(0), as(1)]);
    const place = await fresh(priya, "first visit");
    await priya.keyboard.type("one");
    for (const act of ["see", "write"]) await allow(priya, place, act);
    await saved(priya);
    await holding(tomek, RIGHTS);
    await tomek.goto(`${base}/https/jotter.notes/${place}`);
    await are(tomek, "text: one");
    await cursor(tomek, "one");
    await tomek.keyboard.type(" and two");
    await are(tomek, "text: one and two");
    await tomek.evaluate("release()");
    for (const p of [priya, tomek]) await are(p, "text: one and two");
    await saved(tomek);
    expect(await unsent(tomek)).toEqual([]);
    await done(priya, tomek);
  });

  test("who writes on a first visit and may not is told, keeps the words over a reload, and sees the page as it is", async () => {
    const [priya, tomek] = await Promise.all([as(0), as(1)]);
    const place = await fresh(priya, "only to read");
    await priya.keyboard.type("one");
    await keys(priya, "Enter");
    await priya.keyboard.type("three");
    await allow(priya, place, "see");
    await saved(priya);
    await holding(tomek, RIGHTS);
    await tomek.goto(`${base}/https/jotter.notes/${place}`);
    await are(tomek, "text: one", "text: three");
    await cursor(tomek, "one");
    await keys(tomek, "Enter");
    await tomek.keyboard.type("[] two of my own");
    await tomek.evaluate(`(() => { const t = space().querySelector(".page-title"); t.focus(); t.select(); })()`);
    await tomek.keyboard.type("a better title");
    await keys(tomek, "Enter");
    await are(tomek, "text: one", "to-do: two of my own", "text: three");
    await tomek.evaluate("release()");
    await are(tomek, "text: one", "text: three");
    await so(tomek, `title() === "only to read" && space().querySelector(".page-title").readOnly && space().querySelector(".cm-content").contentEditable === "false"`);
    const kept = ["What you wrote on “only to read” wasn't added. You may not write there. / a better title\ntwo of my own"];
    await so(tomek, `document.querySelector(".unsent-words")?.textContent.includes("two of my own") && document.querySelector(".unsent-words").textContent.includes("a better title")`);
    expect(await unsent(tomek)).toEqual(kept);
    // Kept over a reload, also on another site, until it's put somewhere.
    await tomek.goto(`${base}/https/quipline.social/`);
    await so(tomek, `document.querySelector(".unsent-words")?.textContent.includes("two of my own")`);
    expect(await unsent(tomek)).toEqual(kept);
    await tomek.goto(`${base}/https/jotter.notes/`);
    await tomek.evaluate("release()");
    await so(tomek, `[...document.querySelectorAll(".unsent button")].map((b) => b.textContent).join() === "Copy,Put on a page of mine,Discard"`);
    await tomek.evaluate(`[...document.querySelectorAll(".unsent button")][1].click()`);
    await so(tomek, `document.querySelector(".unsent") === null && link("a better title") !== undefined`);
    await tomek.evaluate(`link("a better title").click()`);
    await are(tomek, "to-do: two of my own");
    await saved(tomek);
    await tomek.reload();
    await tomek.evaluate("release()");
    await are(tomek, "to-do: two of my own");
    expect(await unsent(tomek)).toEqual([]);
    expect(await lines(priya)).toEqual(["text: one", "text: three"]);
    await done(priya, tomek);
  });

  /** From the next page on, whatever is read from the store takes this much longer, in ms, as on a busy disk. */
  const slowStore = (page: Page, ms: number) => page.evaluateOnNewDocument(`{
    const { set } = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess");
    Object.defineProperty(IDBRequest.prototype, "onsuccess", { set(fn) { set.call(this, (e) => { setTimeout(() => fn.call(this, e), ${String(ms)}); }); } });
  }`);

  for (const [what, acts] of [["to write", ["write"]], ["to see it at all", ["write", "see"]]] as const) {
    for (const [reload, slow] of [[false, 0], [true, 0], [true, 700]] as const) {
      test(`who had the right ${what} taken away while offline keeps what they wrote${reload ? ", also closed meanwhile" : ""}${slow > 0 ? ", on a slow disk" : ""}`, async () => {
        const [priya, tomek] = await Promise.all([as(0), as(1)]);
        const place = await fresh(priya, "taken away");
        await priya.keyboard.type("one");
        for (const act of ["see", "write"]) await allow(priya, place, act);
        await saved(priya);
        await tomek.goto(`${base}/https/jotter.notes/${place}`);
        await are(tomek, "text: one");
        await so(tomek, `space().querySelector(".cm-content").contentEditable === "true"`);
        await Bun.sleep(1500);
        await tomek.setOfflineMode(true);
        await so(tomek, `document.querySelector("[data-offline]") !== null`);
        await cursor(tomek, "one");
        await tomek.keyboard.type(" on the train");
        await keys(tomek, "Enter");
        await tomek.keyboard.type("two");
        await so(tomek, `world.waiting > 0 && world.unstored === null`);
        for (const act of acts) await allow(priya, place, act, false);
        await cursor(priya, "one", 0);
        await priya.keyboard.type("still ");
        await saved(priya);
        if (reload) {
          await tomek.goto("about:blank");
          await tomek.setOfflineMode(false);
          if (slow > 0) await slowStore(tomek, slow);
          await tomek.goto(`${base}/https/quipline.social/`);
        } else await tomek.setOfflineMode(false);
        // What she wrote before it was refused may be in the paragraph already.
        await so(tomek, `/^(still )?one on the train\\ntwo$/.test(document.querySelector(".unsent-words")?.textContent ?? "")`);
        expect((await unsent(tomek)).map((l) => l.replace("still ", ""))).toEqual([`What you wrote on “taken away” wasn't added. ${what === "to write" ? "You may not write there." : "It's gone, or not yours to see any more."} / one on the train\ntwo`]);
        if (reload) await tomek.goto(`${base}/https/jotter.notes/${place}`);
        if (what === "to write") {
          await are(tomek, "text: still one");
          await so(tomek, `space().querySelector(".cm-content").contentEditable === "false"`);
        } else await so(tomek, `lines().length === 0`);
        await so(tomek, `document.querySelector(".unsent button") !== null`);
        await tomek.evaluate(`[...document.querySelectorAll(".unsent button")].at(-1).click()`);
        await so(tomek, `document.querySelector(".unsent") === null`);
        await are(priya, "text: still one");
        await done(priya, tomek);
      });
    }
  }

  test("a page closed after it's said that it's out of reach, but before that what they wrote is refused, keeps what they wrote where it stood", async () => {
    const [priya, tomek] = await Promise.all([as(0), as(1)]);
    const place = await fresh(priya, "closed between");
    await priya.keyboard.type("one");
    for (const act of ["see", "write"]) await allow(priya, place, act);
    await saved(priya);
    await holding(tomek, `(m) => location.pathname.includes("jotter") && m.includes('"refused"') && !m.includes('"view"')`);
    // Whether the server has said of the words that they aren't theirs to read.
    await tomek.evaluateOnNewDocument(`window.WebSocket = class extends WebSocket { constructor(...a) { super(...a); this.addEventListener("message", (e) => { const m = JSON.parse(e.data); if ("view" in m && "refused" in m) window.outOfReach = true; }); } }`);
    await tomek.goto(`${base}/https/jotter.notes/${place}`);
    await are(tomek, "text: one");
    await so(tomek, `space().querySelector(".cm-content").contentEditable === "true"`);
    await Bun.sleep(1500);
    await tomek.setOfflineMode(true);
    await so(tomek, `document.querySelector("[data-offline]") !== null`);
    await cursor(tomek, "one");
    await tomek.keyboard.type(" on the train");
    await so(tomek, `world.waiting > 0 && world.unstored === null`);
    for (const act of ["see", "write"]) await allow(priya, place, act, false);
    await saved(priya);
    await tomek.setOfflineMode(false);
    await so(tomek, `window.outOfReach === true`);
    await Bun.sleep(1500);
    expect(await tomek.evaluate("world.waiting")).toBeGreaterThan(0);
    await tomek.goto(`${base}/https/quipline.social/`);
    await so(tomek, `document.querySelector(".unsent-words")?.textContent === "one on the train"`);
    await done(priya, tomek);
  });

  test("the browser is asked to keep what's stored once something waits for a connection; what it can't store is said while it's on the screen", async () => {
    const priya = await as(0);
    await priya.evaluateOnNewDocument(`window.asked = 0; if (navigator.storage !== undefined) { navigator.storage.persisted = () => Promise.resolve(false); navigator.storage.persist = () => { asked++; return Promise.resolve(true); }; }
      window.full = false;
      const { put } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.put = function (...a) { if (full) throw new DOMException("no room", "QuotaExceededError"); return put.apply(this, a); };`);
    await priya.reload();
    await fresh(priya, "no room");
    await priya.keyboard.type("before");
    await saved(priya);
    const said = `document.querySelector("[data-risk]")?.textContent ?? ""`;
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    expect(await priya.evaluate("asked")).toBe(0);
    await priya.keyboard.type(" and");
    await so(priya, "asked === 1 && world.unstored === null");
    expect(await priya.evaluate(said)).toBe("");
    await priya.evaluate("full = true");
    await priya.keyboard.type(" after");
    await so(priya, `(${said}).startsWith("You're offline. There's no room on this device to keep what you just did.")`);
    await are(priya, "text: before and after");
    // Leaving would lose it, so the browser is to ask first.
    expect(await priya.evaluate(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`)).toBe(true);
    // Once there's room, it's stored without anything more being written.
    await priya.evaluate("full = false");
    await so(priya, `world.unstored === null && (${said}) === ""`);
    await priya.goto("about:blank");
    await priya.setOfflineMode(false);
    await priya.goBack();
    await are(priya, "text: before and after");
    await saved(priya);
    await done(priya);
  });

  test("blocks, what's said of them and moved ones are the same after the server wrote the text's edits as one, for one who was away meanwhile, and in a copy", async () => {
    const [priya, tomek] = await Promise.all([as(0), as(1)]);
    const place = await fresh(priya, "settled");
    const rows = ["# ash", "[] birch", "- cedar", "dogwood"];
    for (const [i, r] of rows.entries()) {
      if (i > 0) await keys(priya, "Enter");
      // A new one after a to-do or a list item is of the same type, until it's emptied.
      if (i > 1) await keys(priya, "Backspace");
      await priya.keyboard.type(r);
    }
    await are(priya, "heading-1: ash", "to-do: birch", "bulleted: cedar", "text: dogwood");
    await cursor(priya, "birch");
    await priya.keyboard.down("Control");
    await keys(priya, "Enter");
    await priya.keyboard.up("Control");
    await are(priya, "heading-1: ash", "to-do x: birch", "bulleted: cedar", "text: dogwood");
    await drag(priya, "ash", "cedar");
    await are(priya, "to-do x: birch", "bulleted: cedar", "heading-1: ash", "text: dogwood");
    for (const act of ["see", "write"]) await allow(priya, place, act);
    await saved(priya);
    await tomek.goto(`${base}/https/jotter.notes/${place}`);
    await are(tomek, ...(await lines(priya)));
    await so(tomek, `space().querySelector(".cm-content").contentEditable === "true"`);
    await Bun.sleep(1500);
    await tomek.setOfflineMode(true);
    await so(tomek, `document.querySelector("[data-offline]") !== null`);
    // Away, he writes in one that was moved and moves another.
    await cursor(tomek, "cedar");
    await tomek.keyboard.type(" on the train");
    await drag(tomek, "birch", "dogwood");
    await are(tomek, "bulleted: cedar on the train", "heading-1: ash", "text: dogwood", "to-do x: birch");
    const settled = async () => Number((await Bun.$`psql -XAtd ${server.database} -c ${"select count(*) from said_edit e join refers r on r.target = e.thing join thing t on t.id = r.thing where e.whole and t.key = '" + place + "'"}`.text()).trim());
    // Until what's written since is as long as all there is, and it's written down as one.
    await cursor(priya, "birch");
    for (let i = 0; i < 40 && (await settled()) === 0; i++) {
      await priya.keyboard.type(" and so on");
      await Bun.sleep(300);
    }
    expect(await settled()).toBe(1);
    const birch = (await lines(priya)).find((l) => l.includes("birch")) ?? "";
    const want = ["bulleted: cedar on the train", "heading-1: ash", "text: dogwood", birch];
    await tomek.setOfflineMode(false);
    for (const p of [priya, tomek]) await are(p, ...want);
    await saved(tomek);
    // One who has nothing of it, and one who comes back to it.
    const other = await as(0, place);
    await are(other, ...want);
    await tomek.reload();
    await are(tomek, ...want);
    // What was moved is still one that can be moved, and what's done goes on being one's own to take back.
    await drag(priya, "cedar", "ash");
    const moved = ["heading-1: ash", "bulleted: cedar on the train", "text: dogwood", birch];
    for (const p of [priya, tomek, other]) await are(p, ...moved);
    await saved(priya);
    await other.evaluate(`press(".page-actions-open")`);
    await other.evaluate(`press("[data-menu=duplicate]", "Duplicate")`);
    await so(other, `!location.href.endsWith(${JSON.stringify(place)})`);
    await are(other, ...moved);
    await drag(other, "ash", "dogwood");
    const again = ["bulleted: cedar on the train", "text: dogwood", "heading-1: ash", birch];
    await are(other, ...again);
    await cursor(other, "dogwood");
    await other.keyboard.type(" copied");
    await saved(other);
    await other.reload();
    await are(other, ...again.with(1, "text: dogwood copied"));
    for (const p of [priya, tomek]) await are(p, ...moved);
    await done(priya, tomek, other);
  });

  test("what's done right after a copy is gone to is done to the copy, however late the answers", async () => {
    const priya = await as(0);
    const place = await fresh(priya, "twice");
    await priya.keyboard.type("the same words");
    await saved(priya);
    await late(priya);
    await priya.reload();
    await are(priya, "text: the same words");
    await so(priya, `world.status === "live"`);
    await cursor(priya, "the same words");
    await priya.evaluate(`press(".page-actions-open")`);
    // Pressed where one was writing, so the keys go on going there.
    await priya.evaluate(`press("[data-menu=duplicate]", "Duplicate"); cursor("the same words")`);
    await priya.waitForFunction(`!location.href.endsWith(${JSON.stringify(place)})`, { polling: "raf" });
    // Whatever is on the screen now is taken for the copy.
    await priya.keyboard.type(" and more");
    await so(priya, `lines().length === 1 && title() === "twice"`);
    await saved(priya);
    await priya.goto(`${base}/https/jotter.notes/${place}`);
    await are(priya, "text: the same words");
    await done(priya);
  });

  test("a visitor is asked to sign in, and one without a notebook is told", async () => {
    const [nobody, dae] = await Promise.all([as(null), as(2)]);
    await so(nobody, `document.body.innerText.includes("Sign in to see this page.")`);
    await so(dae, `document.body.innerText.includes("This persona has nothing here yet.")`);
    await done(nobody, dae);
  });
});
