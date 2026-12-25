/**
 * Several people at one site at once, each in a real browser of their own, over the real server and
 * the demo world. Needs what `server.ts` needs, and `BROWSER_PATH`, a Chromium.
 */
import { afterAll, beforeAll, expect } from "bun:test";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { makeDemo, type Demo } from "../../ui/demo.ts";
import { servePages } from "../../ui/serve.ts";
import { canRun, startServer, type Server } from "./server.ts";

export const canBrowse = canRun && process.env.BROWSER_PATH !== undefined;

const HERE = `
  window.space = () => document.querySelector(".space-host")?.shadowRoot;
  window.all = (what) => [...(space()?.querySelectorAll(what) ?? [])];
  window.find = (what, text) => all(what).find((x) => (x.textContent + " " + (x.getAttribute("aria-label") ?? "")).includes(text));
`;

export interface Here {
  readonly server: Server;
  readonly demo: Demo;
  /** What a page threw; none may be left at the end. */
  readonly problems: string[];
  /** A browser of somebody's own at an address, signed in as one of the demo's accounts; null is a visitor's. */
  as: (who: number | null, address: string) => Promise<Page>;
}

/**
 * Starts all of it for the tests around it. Pages have `space()`, `all(selector)` and
 * `find(selector, text)` over what the site draws; `more` is run in each before anything of it is.
 */
export function together(more = ""): Here {
  let server: Server;
  let pages: Awaited<ReturnType<typeof servePages>>;
  let demo: Demo;
  let browser: Browser;
  const problems: string[] = [];
  beforeAll(async () => {
    server = await startServer({ args: ["--signed-out"] });
    pages = await servePages({ port: 0, world: server.url });
    demo = await makeDemo(server.url);
    browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox"] });
  }, 90_000);
  afterAll(async () => {
    await browser.close();
    await pages.stop();
    await server.close();
    expect(problems).toEqual([]);
  });
  return {
    get server() { return server; },
    get demo() { return demo; },
    problems,
    as: async (who, address) => {
      const base = `http://127.0.0.1:${String(pages.port)}`;
      const page = await (await browser.createBrowserContext()).newPage();
      await page.setViewport({ width: 1400, height: 850 });
      page.on("pageerror", (e) => { problems.push(String(e)); });
      await page.evaluateOnNewDocument(HERE + more);
      if (who !== null) {
        await page.goto(`${base}/build`);
        await page.evaluate((account) => fetch("/sign-in/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }) }).then(() => undefined), demo.accounts[who]?.account);
      }
      await page.goto(`${base}/https/${address}`);
      return page;
    },
  };
}

/** Waits until what's written here is so in the page. */
export const so = async (page: Page, test: string, timeout = 10_000): Promise<void> => {
  await page.waitForFunction(test, { timeout }).catch(async (e: unknown) => {
    throw new Error(`never so: ${test}\n${JSON.stringify(await page.evaluate(`all("article.item .text").map((x) => x.textContent.trim())`))}`, { cause: e });
  });
};

/** Presses what has this text or label, once it's there. */
export const press = async (page: Page, what: string, text = ""): Promise<void> => {
  const it = `find(${JSON.stringify(what)}, ${JSON.stringify(text)})`;
  await so(page, `${it} !== undefined`);
  await page.evaluate(`${it}.click()`);
};

export const done = (...p: Page[]): Promise<unknown> => Promise.all(p.map((x) => x.browserContext().close()));
