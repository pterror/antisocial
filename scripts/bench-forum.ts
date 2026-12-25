/**
 * Times Threadhouse in a real browser, the same way for the app on the old server and for the one on
 * the new: opening a community and putting it in each order, opening a post with hundreds of nested
 * comments, commenting, voting, going down a long list, and memory after a while of moving around.
 *
 *   BROWSER_PATH=… bun run scripts/bench-forum.ts --old http://127.0.0.1:8792
 *   BROWSER_PATH=… bun run scripts/bench-forum.ts --new http://127.0.0.1:8791 --demo <what ui/demo.ts --out wrote>
 *
 * It first writes `--posts` posts and a post with `--comments` comments into the demo's community,
 * unless it did before, so give both servers a world nothing else is done in. With each part it says
 * how long the machine kept something waiting meanwhile (`/proc/pressure`), as others' work slows both.
 */
import { parseArgs } from "node:util";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import type { Demo } from "../ui/demo.ts";

const { values: o } = parseArgs({ options: { old: { type: "string" }, new: { type: "string" }, demo: { type: "string" }, times: { type: "string", default: "10" }, moves: { type: "string", default: "40" }, posts: { type: "string", default: "300" }, comments: { type: "string", default: "300" } } });
const base = o.old ?? o.new;
if (base === undefined) throw new Error("say --old or --new, and where it is");
const demo = o.demo === undefined ? null : ((await Bun.file(o.demo).json()) as Demo);
const times = Number(o.times);
const [posts, comments] = [Number(o.posts), Number(o.comments)];
const BUSY = "busy thread";
/** How many comments answer the post itself; each after them answers one before it, a third as far along. */
const ROOTS = 30;

/** Run in the pages, so nothing of the way there is counted. */
const inPage = `
  window.space = () => document.querySelector(".space-host")?.shadowRoot;
  window.once = (test, most = 60000) => new Promise((yes, no) => {
    const until = performance.now() + most;
    const look = () => { const v = test(); if (v) yes(performance.now()); else if (performance.now() > until) no(new Error("it never came: " + test)); else requestAnimationFrame(look); };
    look();
  });
  window.items = () => [...(space()?.querySelectorAll(".space-items article.item") ?? [])];
  window.titles = () => [...(space()?.querySelectorAll(".space-items .heading") ?? [])].map((x) => x.textContent.trim());
  window.comments = () => space()?.querySelectorAll(".replies article.item") ?? [];
  window.comment = (text) => [...comments()].findLast((i) => i.querySelector(".text")?.textContent.includes(text));
  window.item = (text) => items().find((i) => i.querySelector(".heading")?.textContent.includes(text));
  window.score = (x) => { const s = x?.querySelector(".reactions-score"); return s == null ? null : Number(s.textContent); };
  window.choose = (order) => space().querySelector(".sort-choice[data-order=" + order + "]").click();
  window.chosen = (order) => space().querySelector(".sort-choice[data-order=" + order + "]")?.getAttribute("aria-checked") === "true";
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
const say = (what: string, n: number[]) => { console.log(`${what.padEnd(56)} ${middle(n).toFixed(1).padStart(8)} ms   95%: ${worst(n).toFixed(1)}`); };

/** How long something has waited for the machine so far, in µs, and when that was. */
const waited = async () => {
  const of = async (what: string) => Number(/some .*total=(\d+)/.exec(await Bun.file(`/proc/pressure/${what}`).text().catch(() => ""))?.[1] ?? 0);
  return { at: performance.now() * 1000, cpu: await of("cpu"), io: await of("io") };
};
let since = await waited();
const pressure = async (what: string) => {
  const now = await waited();
  const share = (k: "cpu" | "io") => ((100 * (now[k] - since[k])) / (now.at - since.at)).toFixed(0);
  console.log(`  (${what}: something waited for the processor ${share("cpu")}% of the time, for the disk ${share("io")}%)`);
  since = now;
};

/** The demo's community, which is the only one its people are in on the old server, so what's at the front there. */
const home = `${base}/https/threadhouse.forum/${demo === null ? "" : `c/${demo.places.frogposting ?? ""}`}`;

/** Somebody's page, and what the old app's requests go by: where they're sent, and the community. */
interface Somebody {
  page: Page;
  act: string;
  here: string;
}

async function open(browser: Browser, who: "priya" | "tomek"): Promise<Somebody> {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1400, height: 850 });
  page.setDefaultTimeout(120_000);
  await page.evaluateOnNewDocument(inPage);
  await page.goto(`${base ?? ""}/`, { waitUntil: "networkidle2" });
  if (demo !== null) {
    const { account } = demo.accounts[who === "priya" ? 0 : 1] ?? {};
    await page.evaluate((a) => fetch("/sign-in/dev", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: a }) }).then(() => undefined), account);
  } else if (who !== "priya") {
    await page.click(".profile-btn");
    await page.evaluate(`once(() => document.querySelector("[data-device^=${who}]"))`);
    await page.evaluate(`document.querySelector("[data-device^=${who}]").click()`);
    await page.waitForNetworkIdle();
  }
  await page.goto(home, { waitUntil: "networkidle2" });
  await page.evaluate(`once(() => titles().length > 0)`);
  // The old app's requests all say who they're from in the address; a vote is one, and its other half takes it back.
  let act = "";
  let here = demo?.places.frogposting ?? "";
  if (demo === null) {
    const sent = new Promise<string>((yes) => { page.on("request", (r) => { if (r.url().includes("/api/act")) yes(r.url()); }); });
    const press = `item("PSA: pond etiquette").querySelector(".reaction").click()`;
    await page.evaluate(press);
    act = await sent;
    await page.waitForNetworkIdle();
    await page.evaluate(press);
    await page.waitForNetworkIdle();
    await page.evaluate(`item("PSA: pond etiquette").querySelector(".thread-link").click()`);
    await page.waitForFunction(`location.pathname.includes("/c/")`);
    here = /\/c\/([^/]+)/.exec(page.url())?.[1] ?? "";
    await page.goto(home, { waitUntil: "networkidle2" });
  }
  return { page, act, here };
}

/** Writes and votes as somebody, without the page's fields: `write` answers what it made. */
const doing = ({ act, here }: Somebody) =>
  demo !== null
    ? `const done = async (name, args) => { const o = await world.act(name, args).done; if (!o.ok) throw new Error(o.why); return o.thing ?? args.key; };
       const write = (place, text, name, to) => done("say", { place, text, key: crypto.randomUUID(), ...(name ? { name } : {}), ...(to ? { reply_to: to } : {}) });
       const vote = (thing) => done("vote", { thing, value: 1 });
       const here = ${JSON.stringify(here)};`
    : `const done = async (body) => { const r = await fetch(${JSON.stringify(act)}, { method: "POST", body: JSON.stringify({ do: "make", relations: [], admins: [], until: null, ...body }) }); const o = await r.json(); if (!o.ok) throw new Error(JSON.stringify(o)); return o.made; };
       const here = ${JSON.stringify(here)};
       const write = (place, text, title, to) => done({ kind: "message", in: to ?? place, props: { text, ...(title ? { title } : {}) }, readers: ["read@" + (to ?? place)], writers: ["write@" + here] });
       const vote = (thing) => done({ kind: "mark", in: thing, props: { vote: 1 }, readers: ["read@" + thing], writers: [] });`;

async function filled(a: Somebody, b: Somebody): Promise<void> {
  await b.page.evaluate("choose('newest')");
  await b.page.evaluate("once(() => chosen('newest'))");
  if ((await b.page.evaluate(`titles().some((t) => t.startsWith("measured") || t.startsWith("filler"))`)) === true) return;
  // Nothing of it is drawn meanwhile. The old app's requests need no page of its own.
  for (const s of [a, b]) if (demo === null) await s.page.goto("about:blank");
  const done = (s: Somebody, what: string) => (demo === null ? (0, eval)(what) as Promise<unknown> : s.page.evaluate(what));
  const busy = await done(b, `(async () => { ${doing(b)}
    const voted = [];
    const busy = await write(here, "a post that everybody has something to say about", ${JSON.stringify(BUSY)});
    const said = [];
    for (let i = 0; i < ${String(comments)}; i++) said.push(await write(busy, "comment " + i + ", of the many that answer each other here", null, i < ${String(ROOTS)} ? (${String(demo !== null)} ? busy : null) : said[Math.floor((i - ${String(ROOTS)}) / 3)]));
    for (let i = 0; i < ${String(posts)}; i++) { const p = await write(here, "written so that there is a long way down past these few words about ponds", "filler " + i); if (i % 10 === 5) voted.push(p); }
    for (const p of voted) await vote(p);
    await vote(busy);
    return busy;
  })()`);
  await done(a, `(async () => { ${doing(a)} await vote(${JSON.stringify(busy)}); })()`);
}

const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH, headless: true, args: ["--no-sandbox", "--js-flags=--expose-gc"], protocolTimeout: 300_000 });
try {
  const [one, two] = [await open(browser, "priya"), await open(browser, "tomek")];
  const [a, b] = [one.page, two.page];
  await filled(one, two);
  await pressure("filling");

  const cdp = await a.createCDPSession();
  /** From the navigation's start until `test` holds. */
  const opening = async (page: Page, address: string, test: string): Promise<number> => {
    await page.goto(address, { waitUntil: "domcontentloaded" });
    return (await page.evaluate(`once(() => ${test})`)) as number;
  };
  const measured = async (what: string, address: string, test: string) => {
    const again: number[] = [];
    await opening(a, address, test);
    for (let i = 0; i < times; i++) { await a.waitForNetworkIdle(); again.push(await opening(a, address, test)); }
    say(`opening ${what}, been there before`, again);
    const cold: number[] = [];
    for (let i = 0; i < times; i++) {
      await a.goto("about:blank");
      await cdp.send("Network.clearBrowserCache");
      await cdp.send("Storage.clearDataForOrigin", { origin: new URL(base).origin, storageTypes: o.old === undefined ? "indexeddb,service_workers,cache_storage" : "service_workers,cache_storage" });
      cold.push(await opening(a, address, test));
      await a.waitForNetworkIdle();
    }
    say(`opening ${what}, nothing kept`, cold);
  };
  await measured("the community (hot)", home, `titles().length > 3`);

  const orders: Record<string, number[]> = { newest: [], top: [], hot: [] };
  const order = (to: string, test: string) => a.evaluate(`(async () => { const t = performance.now(); choose("${to}"); return (await once(() => chosen("${to}") && titles().length > 3 && ${test})) - t; })()`) as Promise<number>;
  for (let i = 0; i < times; i++) {
    await opening(a, home, `titles().length > 3`);
    await a.waitForNetworkIdle();
    orders.newest?.push(await order("newest", `titles()[0].startsWith("filler")`));
    await a.waitForNetworkIdle();
    orders.top?.push(await order("top", `!titles()[0].startsWith("filler ${String(posts - 1)}")`));
    await a.waitForNetworkIdle();
    orders.hot?.push(await order("hot", `!titles()[0].startsWith("filler ${String(posts - 1)}")`));
  }
  say("to newest, first time in the page", orders.newest ?? []);
  say("to top, first time in the page", orders.top ?? []);
  say("back to hot", orders.hot ?? []);
  await pressure("opening and ordering");

  await a.evaluate(`(async () => { choose("top"); await once(() => item(${JSON.stringify(BUSY)})); item(${JSON.stringify(BUSY)}).querySelector(".thread-link").click(); await once(() => comments().length >= ${String(comments)}); })()`);
  const address = a.url();
  await measured(`a post with ${String(comments)} comments`, address, `comments().length >= ${String(comments)}`);
  await pressure("opening the post");

  await opening(b, address, `comments().length >= ${String(comments)}`);
  await Promise.all([a, b].map((p) => p.waitForNetworkIdle()));
  const own: number[] = [];
  const other: number[] = [];
  const voted: number[] = [];
  const counted: number[] = [];
  for (let i = 0; i < times; i++) {
    const text = `measured ${String(i)} ${crypto.randomUUID().slice(0, 8)}`;
    await a.evaluate(`space().querySelector(".replies .cm-content").focus()`);
    await a.keyboard.type(text);
    const there = b.evaluate(`once(() => comment(${JSON.stringify(text)})).then((t) => performance.timeOrigin + t)`) as Promise<number>;
    const sent = (await a.evaluate(`(async () => { const send = space().querySelector(".replies .composer-submit"); await once(() => !send.disabled); const t = performance.now(); send.click(); return { at: performance.timeOrigin + t, took: (await once(() => comment(${JSON.stringify(text)}))) - t }; })()`)) as { at: number; took: number };
    own.push(sent.took);
    other.push((await there) - sent.at);
    await Promise.all([a, b].map((p) => p.waitForNetworkIdle({ idleTime: 200 })));
    const told = a.evaluate(`once(() => score(comment(${JSON.stringify(text)})) === 1).then((t) => performance.timeOrigin + t)`) as Promise<number>;
    const vote = (await b.evaluate(`(async () => { const t = performance.now(); comment(${JSON.stringify(text)}).querySelector(".reaction").click(); return { at: performance.timeOrigin + t, took: (await once(() => comment(${JSON.stringify(text)}).querySelector(".reaction").getAttribute("aria-pressed") === "true")) - t }; })()`)) as { at: number; took: number };
    voted.push(vote.took);
    counted.push((await told) - vote.at);
  }
  say("commenting, until the writer sees it", own);
  say("commenting, until somebody else sees it", other);
  say("voting, until it's marked", voted);
  say("voting, until somebody else sees it counted", counted);
  await pressure("commenting and voting");

  await opening(a, home, `titles().length > 3`);
  await a.evaluate(`(async () => { choose("newest"); await once(() => titles()[0].startsWith("filler")); })()`);
  await a.waitForNetworkIdle();
  /** Down a screen each few frames, waiting where more has to come, until the first of the filling is there. */
  const down = (await a.evaluate(`(async () => {
    const s = scroller();
    const frames = [];
    const t = performance.now();
    let last = t;
    const there = () => titles().includes("filler 0");
    while (!there()) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = performance.now();
      frames.push(now - last);
      last = now;
      s.scrollTop += 300;
      if (now - t > 30000) break;
    }
    return { took: last - t, frames, drawn: items().length, whole: there() };
  })()`)) as { took: number; frames: number[]; drawn: number; whole: boolean };
  if (!down.whole) console.log("it stopped before the oldest of them, with nothing more coming");
  console.log(`${`down ${String(posts)} posts, 300 px a frame`.padEnd(56)} ${down.took.toFixed(0).padStart(8)} ms   frames: middle ${middle(down.frames).toFixed(1)}, 95% ${worst(down.frames).toFixed(1)}, longest ${Math.max(...down.frames).toFixed(0)}; ${String(down.frames.filter((f) => f > 50).length)} over 50 ms; ${String(down.drawn)} posts in the document`);
  await pressure("going down");

  const heap = async () => {
    await a.evaluate("gc()");
    const m = await a.metrics();
    return { js: (m.JSHeapUsedSize ?? 0) / 1e6, nodes: m.Nodes ?? 0, listeners: m.JSEventListeners ?? 0 };
  };
  await opening(a, home, `titles().length > 3`);
  await a.evaluate(`choose("top")`);
  await a.evaluate(`once(() => item(${JSON.stringify(BUSY)}))`);
  const toPost = () => a.evaluate(`(async () => { const t = performance.now(); item(${JSON.stringify(BUSY)}).querySelector(".thread-link").click(); return (await once(() => comments().length >= ${String(comments)})) - t; })()`) as Promise<number>;
  const toList = () => a.evaluate(`(async () => { const t = performance.now(); [...space().querySelectorAll("a, button")].find((x) => x.textContent.includes("Back")).click(); return (await once(() => comments().length === 0 && item(${JSON.stringify(BUSY)}))) - t; })()`) as Promise<number>;
  await toPost();
  await a.waitForNetworkIdle();
  await toList();
  await a.waitForNetworkIdle();
  const before = await heap();
  const [there, back]: [number[], number[]] = [[], []];
  for (let i = 0; i < Number(o.moves) / 2; i++) {
    there.push(await toPost());
    await a.waitForNetworkIdle({ idleTime: 50 });
    back.push(await toList());
    await a.waitForNetworkIdle({ idleTime: 50 });
  }
  say("going to the post with the comments", there);
  say("going back to the community", back);
  // Views nobody looks at any more are closed a while after (`LINGER_MS`).
  await Bun.sleep(8000);
  const after = await heap();
  console.log(`memory in the page: ${before.js.toFixed(1)} MB at first, ${after.js.toFixed(1)} MB after ${String(there.length + back.length)} moves; nodes ${String(before.nodes)} then ${String(after.nodes)}; listeners ${String(before.listeners)} then ${String(after.listeners)}`);
  await pressure("moving around");
} finally {
  await browser.close();
}
