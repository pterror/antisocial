/**
 * Roomful in a real browser, by several people at once, over the real server and the demo world.
 * Needs what `people.ts` needs; skipped without.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Page } from "puppeteer-core";
import { canBrowse, done, so, together } from "./people.ts";

setDefaultTimeout(30_000);
const HERE = `
  window.words = () => all(".items-scroll article.item .text").sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((x) => x.textContent.trim());
  window.channel = (name) => all(".channels a").find((a) => a.textContent.includes(name));
`;

describe.skipIf(!canBrowse)("Roomful", () => {
  const here = together(HERE);
  const as = (who: number | null, path: string): Promise<Page> => here.as(who, `roomful.chat/channels/${path}`);
  const has = (text: string) => `words().includes(${JSON.stringify(text)})`;
  const write = async (page: Page, text: string) => {
    await so(page, `space()?.querySelector(".composer .cm-content") != null`);
    await page.evaluate(`space().querySelector(".composer .cm-content").focus()`);
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  const toEnd = async (page: Page) => {
    await so(page, `words().length > 0`);
    // It starts at the first unread message, which is placed over some frames.
    await Bun.sleep(600);
    await page.evaluate(`(() => { const s = space().querySelector(".items-scroll"); s.scrollTop = s.scrollHeight; })()`);
  };
  const at = (place: string): string => here.demo.places[place] ?? "";
  const general = () => `${at("pond")}/${at("general")}`;

  test("what one writes the other reads, and a reaction comes back", async () => {
    const [priya, tomek] = await Promise.all([as(0, general()), as(1, general())]);
    await Promise.all([toEnd(priya), toEnd(tomek)]);
    await write(priya, "the herons are back");
    await so(priya, has("the herons are back"));
    await so(tomek, has("the herons are back"));
    await write(tomek, "i'm on my way");
    await so(priya, has("i'm on my way"));
    // One's own like of a message, seen by its writer: said by the client the page has, as a menu's entry does.
    await tomek.evaluate(`(async () => { const a = [...space().querySelectorAll("article.item")].find((x) => x.textContent.includes("the herons are back")); await window.world.act("emoji", { thing: a.dataset.id, emoji: "🐸" }).done; })()`);
    await so(priya, `[...space().querySelectorAll("article.item")].some((x) => x.textContent.includes("the herons are back") && x.querySelector(".reactions")?.textContent.includes("🐸"))`);
    await done(priya, tomek);
  });

  test("who writes is said to the others while they do", async () => {
    const [priya, dae] = await Promise.all([as(0, general()), as(2, general())]);
    await Promise.all([toEnd(priya), toEnd(dae)]);
    await dae.evaluate(`space().querySelector(".composer .cm-content").focus()`);
    await dae.keyboard.type("hmm");
    await so(priya, `space().querySelector(".typing")?.textContent.includes("dae") === true`);
    await so(priya, `[...space().querySelectorAll(".members [data-presence], .members li")].some((x) => x.textContent.includes("dae"))`);
    await done(priya, dae);
  });

  test("a message elsewhere marks its channel, and reading it unmarks it", async () => {
    const [priya, tomek] = await Promise.all([as(0, `${at("pond")}/${at("pets")}`), as(1, general())]);
    await toEnd(tomek);
    await tomek.evaluate(`channel("general").click()`);
    await so(priya, `channel("general") !== undefined`);
    await priya.evaluate(`channel("general").click()`);
    await toEnd(priya);
    await so(priya, `!channel("general").closest("li").querySelector("[data-unread]") && channel("general").dataset.unread === undefined`);
    await priya.evaluate(`channel("pets").click()`);
    await so(priya, `location.pathname.endsWith(${JSON.stringify(at("pets"))})`);
    await write(tomek, "look at this one");
    await so(priya, `channel("general").dataset.unread !== undefined || channel("general").closest("li").querySelector("[data-unread]") !== null`);
    await priya.evaluate(`channel("general").click()`);
    await toEnd(priya);
    await so(priya, has("look at this one"));
    await so(priya, `!channel("general").closest("li").querySelector("[data-unread]") && channel("general").dataset.unread === undefined`);
    await done(priya, tomek);
  });

  test("what's written offline is kept and sent, once and in order, when they're back", async () => {
    const [priya, tomek] = await Promise.all([as(0, general()), as(1, general())]);
    await Promise.all([toEnd(priya), toEnd(tomek)]);
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    await write(priya, "offline one");
    await write(priya, "offline two");
    await so(priya, has("offline two"));
    await write(tomek, "while you were out");
    await Bun.sleep(500);
    expect(await tomek.evaluate(has("offline one"))).toBe(false);
    await priya.setOfflineMode(false);
    await so(tomek, has("offline two"));
    await so(priya, has("while you were out"));
    await so(priya, `document.querySelector("[data-offline]") === null`);
    const mine = (await tomek.evaluate(`words().filter((w) => w.startsWith("offline"))`)) as string[];
    expect(mine).toEqual(["offline one", "offline two"]);
    expect(await priya.evaluate(`words().filter((w) => w.startsWith("offline"))`)).toEqual(mine);
    await done(priya, tomek);
  });

  test("the server going away loses nothing that was written meanwhile, a reload included", async () => {
    const [priya, tomek] = await Promise.all([as(0, general()), as(1, general())]);
    await Promise.all([toEnd(priya), toEnd(tomek)]);
    await here.server.kill();
    await write(priya, "is anybody there");
    await so(priya, has("is anybody there"));
    await Bun.sleep(300);
    await priya.reload();
    await toEnd(priya);
    await so(priya, has("is anybody there"));
    await here.server.start();
    await so(tomek, has("is anybody there"), 25_000);
    await done(priya, tomek);
  });

  test("what's written is kept over a reload also after the browser cleared what it kept", async () => {
    const [priya, tomek] = await Promise.all([as(0, general()), as(1, general())]);
    await Promise.all([toEnd(priya), toEnd(tomek)]);
    await priya.evaluate(`new Promise((yes, no) => { const r = indexedDB.deleteDatabase("world"); r.onsuccess = yes; r.onerror = no; }).then(() => undefined)`);
    await here.server.kill();
    await write(priya, "after the clearing");
    await so(priya, has("after the clearing"));
    await Bun.sleep(300);
    await priya.reload();
    await here.server.start();
    await so(tomek, has("after the clearing"), 25_000);
    await done(priya, tomek);
  });

  test("two people talk where nobody else sees", async () => {
    const [priya, tomek] = await Promise.all([as(0, `@me/${at("dm")}`), as(1, `@me/${at("dm")}`)]);
    await Promise.all([toEnd(priya), toEnd(tomek)]);
    await write(tomek, "our secret");
    await so(priya, has("our secret"));
    const dae = await as(2, `@me/${at("dm")}`);
    await so(dae, `space()?.querySelector(".channels") != null`);
    await Bun.sleep(500);
    expect(await dae.evaluate("words()")).toEqual([]);
    await done(priya, tomek, dae);
  });

  test("what an announcement channel publishes comes to the channels that follow it", async () => {
    const [priya, tomek] = await Promise.all([as(0, `${at("pond")}/${at("news")}`), as(1, `${at("club")}/${at("pondNews")}`)]);
    await Promise.all([toEnd(priya), toEnd(tomek)]);
    await so(tomek, has("saturday: reservoir walk, 10am from the car park. bring a thermos ☕"));
    await write(priya, "the newts are in");
    await so(priya, has("the newts are in"));
    const item = `[...space().querySelectorAll("article.item")].find((x) => x.textContent.includes("the newts are in"))`;
    await so(priya, `${item}.querySelector(".publish-button") !== null`);
    await priya.evaluate(`${item}.querySelector(".publish-button").click()`);
    await so(priya, `space().querySelector(".confirm-yes") !== null`);
    await priya.evaluate(`space().querySelector(".confirm-yes").click()`);
    await so(priya, `${item}.querySelector(".publish-done") !== null`);
    await so(tomek, has("the newts are in"));
    await done(priya, tomek);
  });

  test("a visitor reads what anyone may, and is asked in where they'd act", async () => {
    const priya = await as(0, general());
    await toEnd(priya);
    const [open, place] = (await priya.evaluate(`(async () => {
      const w = window.world;
      const made = await w.act("create_community", { name: "open pond", open: true, channels: ["shore"] }).done;
      const held = await w.once("holds", { place: made.thing });
      await w.act("say", { place: held.rows[0].thing, text: "everybody welcome" }).done;
      return [made.thing, held.rows[0].thing];
    })()`)) as [string, string];
    const visitor = await as(null, `${open}/${place}`);
    await so(visitor, has("everybody welcome"));
    expect(await visitor.evaluate(`world.act("like", { thing: "x" }).done.then((o) => o.ok)`)).toBe(false);
    const closed = await as(null, general());
    await Bun.sleep(1500);
    expect(await closed.evaluate("words()")).toEqual([]);
    await done(priya, visitor, closed);
  });
});
