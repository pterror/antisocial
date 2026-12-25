/**
 * What a page is made of, set by its owner for everybody and by others for themselves, in real browsers
 * over the real server and the demo world. Needs what `people.ts` needs; skipped without.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Page } from "puppeteer-core";
import { newKey, type Json, type Key } from "../../client/index.ts";
import { canBrowse, done, press, so, together } from "./people.ts";

setDefaultTimeout(40_000);
const [PRIYA, TOMEK] = [0, 1];
const HERE = `
  window.votes = () => [...new Set(all(".item .reactions[data-show=score] .reaction").map((x) => x.dataset.value))].join();
  window.has = (what) => space()?.querySelector(what) != null;
  window.tool = (what, text) => [...document.querySelectorAll(what)].find((x) => x.textContent.includes(text));
`;

describe.skipIf(!canBrowse)("Layouts", () => {
  const here = together(HERE);
  const id = (what: string): Key => (here.demo.places as Readonly<Record<string, Key>>)[what] ?? "";
  const act = async (page: Page, name: string, args: Record<string, Json>): Promise<string | null> =>
    (await page.evaluate(`(async () => { for (let i = 0; i < 100 && !window.world; i++) await new Promise((r) => setTimeout(r, 50)); const o = await world.act(${JSON.stringify(name)}, ${JSON.stringify(args)}).done; return o.ok ? null : o.why; })()`)) as string | null;
  /** Presses something of the browser's own around the page. */
  const tool = async (page: Page, what: string, text = "") => {
    const it = `tool(${JSON.stringify(what)}, ${JSON.stringify(text)})`;
    await so(page, `${it} !== undefined && ${it}.disabled !== true`);
    await page.evaluate(`${it}.click()`);
  };
  const kept = async (page: Page, whose: "everyone" | "mine") => {
    await tool(page, `[data-save=${whose}]`);
    await so(page, `document.querySelector(".layout-status").textContent === ${JSON.stringify(whose === "everyone" ? "Published for everyone" : "Saved for you")}`);
  };
  const close = (page: Page) => tool(page, ".layout-editor .close");
  const forAll = async (page: Page, menu: string) => {
    await press(page, menu);
    await press(page, ".settings-nav button", "Developer");
    await press(page, "[data-open=layout]");
    await so(page, `document.querySelector(".layout-modes [aria-checked=true]")?.dataset.mode === "everyone"`);
  };
  const forMe = async (page: Page) => {
    await tool(page, ".omni-lock");
    await tool(page, "[data-info=arrange]");
    await so(page, `document.querySelector(".layout-editor") !== null`);
  };
  const takeOut = async (page: Page, part: string) => {
    await tool(page, ".layout-row", part);
    await tool(page, ".layout-inspector [data-action=remove]");
  };
  const noDownvotes = async (page: Page, off: boolean) => {
    await tool(page, ".layout-row[data-path^=item]", "Reactions");
    if (off) await tool(page, "[data-option=values] li:last-child button:last-child");
    else {
      await page.evaluate(`document.querySelector("[data-option=values] .layout-list-add input").focus()`);
      await page.keyboard.type("-1");
      await page.keyboard.press("Enter");
    }
  };

  test("a community's owner turns downvotes off for everybody, over whom each has the page their own way", async () => {
    const [priya, tomek] = await Promise.all([here.as(PRIYA, "threadhouse.forum/"), here.as(TOMEK, "threadhouse.forum/")]);
    const at = newKey();
    expect(await act(priya, "create_community", { key: at, name: "open pond", open: true, channels: [] })).toBe(null);
    expect(await act(priya, "say", { key: newKey(), place: at, name: "frogs?", text: "all of them" })).toBe(null);
    expect(await act(tomek, "join_in", { place: at })).toBe(null);
    const visitor = await here.as(null, `threadhouse.forum/c/${at}`);
    const go = (p: Page) => p.goto(`${new URL(p.url()).origin}/https/threadhouse.forum/c/${at}`);
    await Promise.all([priya, tomek].map(go));
    for (const p of [priya, tomek, visitor]) await so(p, `votes() === "1,-1" && has(".about")`);

    // Tomek has it without the box about the community. Nobody else does, and he isn't offered it for everybody.
    await forMe(tomek);
    expect(await tomek.evaluate(`document.querySelector(".layout-modes")`)).toBe(null);
    await takeOut(tomek, "About");
    await kept(tomek, "mine");
    await close(tomek);
    await so(tomek, `!has(".about") && votes() === "1,-1"`);

    await forAll(priya, ".community-mod[data-open=mod-tools]");
    await noDownvotes(priya, true);
    await so(priya, `votes() === "1"`);
    // Not until it's published.
    expect(await visitor.evaluate("votes()")).toBe("1,-1");
    await kept(priya, "everyone");
    await close(priya);
    await so(priya, `votes() === "1" && has(".about")`);
    await so(visitor, `votes() === "1" && has(".about")`);
    await so(tomek, `votes() === "1" && !has(".about")`);
    await tomek.reload();
    await so(tomek, `votes() === "1" && !has(".about")`);
    expect(await act(tomek, "set_layout", { place: at, layout: "forum", parts: [] })).not.toBe(null);

    // The owner's own arrangement isn't given to everybody along with what they change for everybody.
    await forMe(priya);
    await takeOut(priya, "About");
    await kept(priya, "mine");
    await tool(priya, ".layout-modes [data-mode=everyone]");
    await close(priya);
    await so(priya, `!has(".about")`);
    await forMe(priya);
    await noDownvotes(priya, false);
    await tool(priya, ".layout-modes [data-mode=everyone]");
    await kept(priya, "everyone");
    await close(priya);
    await so(visitor, `votes() === "1,-1" && has(".about")`);
    await so(priya, `votes() === "1,-1" && !has(".about")`);

    // Both changed the same thing: Tomek's holds for him, until he goes back to the community's.
    await forMe(tomek);
    await noDownvotes(tomek, true);
    await kept(tomek, "mine");
    await close(tomek);
    await so(tomek, `votes() === "1"`);
    expect(await visitor.evaluate("votes()")).toBe("1,-1");
    await forMe(tomek);
    await tool(tomek, "[data-save=reset]");
    await so(tomek, `document.querySelector(".layout-status").textContent === "Back to the space's own"`);
    await close(tomek);
    await so(tomek, `votes() === "1,-1" && has(".about")`);

    // It's in the mod log.
    await press(priya, ".community-mod[data-open=mod-tools]");
    await press(priya, ".settings-nav button", "Mod log");
    await so(priya, `find(".audit-log-text", "edited community settings") !== undefined`);
    await done(priya, tomek, visitor);
  });

  test("a server's owner and a profile's do the same, and one's own pages are for oneself only", async () => {
    const pond = `roomful.chat/channels/${id("pond")}/${id("general")}`;
    const [priya, tomek] = await Promise.all([PRIYA, TOMEK].map((p) => here.as(p, pond))) as [Page, Page];
    for (const p of [priya, tomek]) await so(p, `has(".user-panel") && has(".pins-open")`);
    await press(priya, ".space-menu button");
    await press(priya, "[data-menu=settings]");
    await press(priya, ".settings-nav button", "Developer");
    await press(priya, "[data-open=layout]");
    await takeOut(priya, "Pins");
    await kept(priya, "everyone");
    await close(priya);
    for (const p of [priya, tomek]) await so(p, `has(".user-panel") && !has(".pins-open")`);

    const go = (p: Page, address: string) => p.goto(`${new URL(p.url()).origin}/https/quipline.social/${address}`);
    await Promise.all([priya, tomek].map((p) => go(p, `@${here.demo.people.priya}`)));
    for (const p of [priya, tomek]) await so(p, `has(".space-aside .search-box")`);
    await forMe(priya);
    await tool(priya, ".layout-modes [data-mode=everyone]");
    await takeOut(priya, "Search field");
    await kept(priya, "everyone");
    await close(priya);
    for (const p of [priya, tomek]) await so(p, `!has(".space-aside .search-box")`);
    // Another's profile, and the pages that are hers alone, are as the site has them.
    await Promise.all([go(tomek, `@${here.demo.people.dae}`), go(priya, "")]);
    for (const p of [priya, tomek]) await so(p, `has(".space-aside .search-box")`);
    await forMe(priya);
    await Bun.sleep(400);
    expect(await priya.evaluate(`document.querySelector(".layout-modes")`)).toBe(null);
    await done(priya, tomek);
  });

  test("a change made while somebody is offline is there when they're back", async () => {
    const [priya, tomek] = await Promise.all([PRIYA, TOMEK].map((p) => here.as(p, `threadhouse.forum/c/${id("frogposting")}`))) as [Page, Page];
    // The demo's community takes upvotes only.
    for (const p of [priya, tomek]) await so(p, `votes() === "1" && has(".about")`);
    await tomek.setOfflineMode(true);
    await so(tomek, `document.querySelector("[data-offline]") !== null`);
    await forAll(priya, ".community-mod[data-open=mod-tools]");
    await takeOut(priya, "About");
    await kept(priya, "everyone");
    await close(priya);
    expect(await tomek.evaluate(`has(".about") && votes() === "1"`)).toBe(true);
    await tomek.setOfflineMode(false);
    await so(tomek, `!has(".about") && votes() === "1"`, 20_000);

    // What the owner lays out while offline she sees at once, and the others when she's back.
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    await forAll(priya, ".community-mod[data-open=mod-tools]");
    await takeOut(priya, "Moderators");
    await tool(priya, "[data-save=everyone]");
    await close(priya);
    await so(priya, `has(".space-aside") && !has(".moderators")`);
    expect(await tomek.evaluate(`has(".moderators")`)).toBe(true);
    await priya.setOfflineMode(false);
    await so(tomek, `!has(".moderators")`, 20_000);
    await done(priya, tomek);
  });
});
