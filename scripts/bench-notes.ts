/**
 * Times Jotter in a real browser, the same way for the app on the old server and for the one on the
 * new, on pages it makes itself with the same words: opening a page, writing until it's seen by the
 * writer and by somebody else, and moving between pages, short and long. The old app shows only the
 * last 200 blocks of a page, so a page counts as open once any of its blocks is there.
 *
 *   BROWSER_PATH=… bun run scripts/bench-notes.ts --old http://127.0.0.1:8792
 *   BROWSER_PATH=… bun run scripts/bench-notes.ts --new http://127.0.0.1:8791 --demo <what ui/demo.ts --out wrote>
 *
 * With `--pages <file>` the pages are made once and written down there, and used again by later runs.
 */
import { parseArgs } from "node:util";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import type { Demo } from "../ui/demo.ts";
import { makePage } from "../ui/blocks/pages.ts";

const { values: o } = parseArgs({ options: { old: { type: "string" }, new: { type: "string" }, demo: { type: "string" }, times: { type: "string", default: "15" }, blocks: { type: "string", default: "3000" }, pages: { type: "string" } } });
const base = o.old ?? o.new;
if (base === undefined) throw new Error("say --old or --new, and where it is");
const demo = o.demo === undefined ? null : ((await Bun.file(o.demo).json()) as Demo);
const times = Number(o.times);

const inPage = `
  window.space = () => document.querySelector(".space-host")?.shadowRoot;
  // On screen, not only in the document: asked at each frame.
  window.once = (test) => new Promise((yes, no) => {
    const until = performance.now() + 60000;
    const look = () => { const v = test(); if (v) yes(performance.now()); else if (performance.now() > until) no(new Error("it never came: " + test)); else requestAnimationFrame(look); };
    look();
  });
  window.lines = () => [...(space()?.querySelectorAll(".document-body .cm-line") ?? [])];
  window.has = (text) => lines().some((l) => l.textContent.includes(text));
  window.link = (name) => [...(space()?.querySelectorAll(".tree-link") ?? [])].find((a) => a.textContent.trim() === name);
  // Each key, from its press until the frame after it was drawn.
  window.keysTook = [];
  addEventListener("keydown", (e) => { requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => keysTook.push(performance.now() - e.timeStamp); c.port2.postMessage(0); }); window.lastKey = performance.timeOrigin + e.timeStamp; }, true);
  window.cursorAtEndOf = (text) => {
    const line = lines().find((l) => l.textContent.includes(text));
    space().querySelector(".document-body .cm-content").focus();
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let last = null;
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) last = n;
    document.getSelection().collapse(last, last.length);
  };
`;

const at = (n: number[], part: number): number => n.toSorted((a, b) => a - b)[Math.floor(n.length * part)] ?? NaN;
const say = (what: string, n: number[]) => { console.log(`${what.padEnd(52)} ${at(n, 0.5).toFixed(1).padStart(8)} ms   95%: ${at(n, 0.95).toFixed(1)}   (${String(n.length)})`); };

const words = (page: string, n: number) => Array.from({ length: n }, (_, i) => `${page} block ${String(i)}: the frogs by the reservoir were loud again tonight`);
/** Named apart from those of a run before. */
const kept = o.pages !== undefined && (await Bun.file(o.pages).exists()) ? ((await Bun.file(o.pages).json()) as { run: string; made: [string, string][] }) : null;
const run = kept?.run ?? crypto.randomUUID().slice(0, 4);
const SHORT = `short ${run}`;
const OTHER = `other ${run}`;
const LONG = `long ${run}`;
const contents: [string, number][] = [[SHORT, 30], [OTHER, 30], [LONG, Number(o.blocks)]];

/** Somebody's own browser; on the old server also who they are there. */
interface Someone { page: Page; device: string; as: string }

async function come(browser: Browser, who: "priya" | "tomek"): Promise<Someone> {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1400, height: 850 });
  await page.evaluateOnNewDocument(inPage);
  page.setDefaultTimeout(90_000);
  const me: Someone = { page, device: "", as: "" };
  if (demo !== null) {
    await page.goto(`${base ?? ""}/build`);
    await page.evaluate((account) => fetch("/sign-in/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }) }).then(() => undefined), demo.accounts[who === "priya" ? 0 : 1]?.account);
    return me;
  }
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname === "/api/view") [me.device, me.as] = [u.searchParams.get("device") ?? "", u.searchParams.get("as") ?? ""];
  });
  await page.goto(`${base ?? ""}/https/jotter.notes/`);
  await Bun.sleep(2000);
  if (who !== "priya") {
    await page.click(".profile-btn");
    await page.evaluate(`once(() => document.querySelector("[data-device^=${who}]"))`);
    await page.evaluate(`document.querySelector("[data-device^=${who}]").click()`);
    await Bun.sleep(2000);
  }
  return me;
}

/** What makes a thing on the old server. */
const make = (kind: string, o: { in: string; props: Record<string, string>; readers: string[]; writers: string[] }) => ({ do: "make", kind, relations: [], admins: [], until: null, ...o });

/** Does an act on the old server, as somebody. */
async function old(me: Someone, action: unknown): Promise<string> {
  const r = (await (await fetch(`${base ?? ""}/api/act?${new URLSearchParams({ device: me.device, as: me.as, api: "2" }).toString()}`, { method: "POST", body: JSON.stringify(action) })).json()) as { ok?: boolean; made?: string; reason?: string };
  if (r.ok !== true) throw new Error(`${JSON.stringify(action).slice(0, 200)}: ${String(r.reason)}`);
  return r.made ?? "";
}

/** Makes the pages, which both may read and write; gives where each is. */
async function fill(priya: Someone, tomek: Someone): Promise<Map<string, string>> {
  const made = new Map<string, string>();
  if (demo !== null) {
    await priya.page.goto(`${base ?? ""}/https/jotter.notes/`);
    await priya.page.evaluate(`once(() => space()?.querySelector(".tree-link"))`);
    const notebook = demo.places.notebook ?? "";
    await tomek.page.goto(`${base ?? ""}/https/jotter.notes/`);
    await tomek.page.evaluate(`once(() => space()?.querySelector(".tree-link"))`);
    const his = await tomek.page.evaluate("window.world.person");
    for (const [name, n] of contents) {
      const { page, acts } = makePage(notebook, name, { blocks: words(name, n).map((text) => ({ type: "text", text, checked: false })) });
      for (const [act, args] of [...acts, ...["see", "write"].map((what) => ["allow", { thing: page, act: what, stand: "self", who: his }] as const)]) {
        const r = await priya.page.evaluate(`window.world.act(${JSON.stringify(act)}, ${JSON.stringify(args)}).done`) as { ok: boolean; why?: string };
        if (!r.ok) throw new Error(`${act}: ${String(r.why)}`);
      }
      made.set(name, page);
    }
    return made;
  }
  const seen = (await (await fetch(`${base ?? ""}/api/view?${new URLSearchParams({ device: priya.device, as: priya.as, api: "2", scope: priya.as, depth: "0" }).toString()}`)).text());
  const vault = /"notes":\s*(?:\{"value":\s*)?"([\w-]{43})"/.exec(seen)?.[1];
  if (vault === undefined) throw new Error(`no vault in ${seen.slice(0, 800)}`);
  for (const role of ["read", "write"]) await old(priya, { do: "grant", scope: vault, principal: tomek.as, role, until: null });
  for (const [name, n] of contents) {
    const page = await old(priya, make("page", { in: vault, props: { title: name }, readers: [`read@${vault}`], writers: [`write@${vault}`] }));
    for (const text of words(name, n)) await old(priya, make("block", { in: page, props: { type: "text", text }, readers: [`read@${page}`], writers: [`write@${page}`] }));
    made.set(name, page);
  }
  await old(tomek, { do: "fetch", scope: vault });
  for (const id of made.values()) await old(tomek, { do: "fetch", scope: id });
  await old(tomek, { do: "set", scope: tomek.as, prop: "notes", value: vault });
  return made;
}

const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox"] });
try {
  const [priya, tomek] = [await come(browser, "priya"), await come(browser, "tomek")];
  const t = performance.now();
  if (kept === null && demo === null) for (const p of [priya, tomek]) await p.page.goto("about:blank");
  const made = kept === null ? await fill(priya, tomek) : new Map(kept.made);
  if (kept === null) console.log(`made the pages in ${((performance.now() - t) / 1000).toFixed(1)} s`);
  if (kept === null && o.pages !== undefined) await Bun.write(o.pages, JSON.stringify({ run, made: [...made] }));
  await Bun.sleep(2000);
  const go = async (page: Page, name: string): Promise<number> => {
    await page.goto(`${base}/https/jotter.notes/${made.get(name) ?? ""}`, { waitUntil: "domcontentloaded" });
    return (await page.evaluate(`once(() => has(${JSON.stringify(`${name} block `)}))`)) as number;
  };
  const a = priya.page;
  const cdp = await a.createCDPSession();
  for (const name of [SHORT, LONG]) {
    const what = name.split(" ")[0] ?? "";
    const n = name === LONG ? Math.min(times, 6) : times;
    await go(a, name);
    await Bun.sleep(1500);
    const warm: number[] = [];
    for (let i = 0; i < n; i++) { warm.push(await go(a, name)); await Bun.sleep(300); }
    say(`opening a ${what} page, been there before`, warm);
    const cold: number[] = [];
    for (let i = 0; i < n; i++) {
      await a.goto("about:blank");
      await cdp.send("Network.clearBrowserCache");
      await cdp.send("Storage.clearDataForOrigin", { origin: new URL(base).origin, storageTypes: o.old === undefined ? "indexeddb,service_workers,cache_storage" : "service_workers,cache_storage" });
      cold.push(await go(a, name));
      await Bun.sleep(300);
    }
    say(`opening a ${what} page, nothing kept`, cold);
  }

  const move = async (name: string): Promise<number> => (await a.evaluate(`(async () => { const t = performance.now(); link(${JSON.stringify(name)}).click(); return (await once(() => has(${JSON.stringify(`${name} block `)}))) - t; })()`)) as number;
  await go(a, SHORT);
  await a.evaluate(`once(() => link(${JSON.stringify(OTHER)}))`);
  await Bun.sleep(1000);
  const moves: number[] = [];
  for (let i = 0; i < times; i++) { moves.push(await move(OTHER)); await Bun.sleep(100); moves.push(await move(SHORT)); await Bun.sleep(100); }
  say("going to a short page, been there before", moves);
  const long: number[] = [];
  for (let i = 0; i < 6; i++) { long.push(await move(LONG)); await Bun.sleep(400); await move(SHORT); await Bun.sleep(100); }
  say("going to a long page, been there before", long);

  for (const name of [SHORT, LONG]) {
    const what = name.split(" ")[0] ?? "";
    for (const p of [a, tomek.page]) await go(p, name);
    await Bun.sleep(2000);
    await a.evaluate(`cursorAtEndOf(${JSON.stringify(`${name} block `)}); keysTook.length = 0;`);
    const other: number[] = [];
    for (let i = 0; i < times; i++) {
      const word = `w${String(i)}${crypto.randomUUID().slice(0, 5)}`;
      const there = tomek.page.evaluate(`once(() => has(${JSON.stringify(word)})).then((t) => performance.timeOrigin + t)`) as Promise<number>;
      await a.keyboard.type(` ${word}`, { delay: 40 });
      other.push((await there) - ((await a.evaluate("lastKey")) as number));
      await Bun.sleep(150);
    }
    say(`a key on a ${what} page, until it's drawn`, (await a.evaluate("keysTook")) as number[]);
    say(`writing on a ${what} page, until somebody else sees it`, other);
  }
} finally {
  await browser.close();
}
process.exit(0);
