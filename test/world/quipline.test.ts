/**
 * Quipline in a real browser, by several people at once, over the real server and the demo world.
 * Needs what `people.ts` needs; skipped without.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Page } from "puppeteer-core";
import { canBrowse, done, press, so, together } from "./people.ts";

setDefaultTimeout(40_000);
const [PRIYA, TOMEK, DAE, GLORIA] = [0, 1, 2, 3];
const HERE = `
  window.post = (text) => all(".space-items article.item").find((x) => x.querySelector(".text")?.textContent.includes(text));
  window.posts = () => all(".space-items article.item[data-depth='0'] .text, .space-items article.item:not([data-depth]) .text").map((x) => x.textContent.trim());
`;

describe.skipIf(!canBrowse)("Quipline", () => {
  const here = together(HERE);
  const as = (who: number | null, path = ""): Promise<Page> => here.as(who, `quipline.social/${path}`);
  const id = (who: string): string => here.demo.people[who as keyof typeof here.demo.people];
  const has = (text: string) => `post(${JSON.stringify(text)}) !== undefined`;
  const write = async (page: Page, text: string, field = ".space-lead .composer") => {
    await so(page, `space()?.querySelector(${JSON.stringify(`${field} .cm-content`)}) != null`);
    await page.evaluate(`space().querySelector(${JSON.stringify(`${field} .cm-content`)}).focus()`);
    await page.keyboard.type(text);
    await so(page, `space().querySelector(${JSON.stringify(`${field} .composer-submit`)}).disabled === false`);
    await page.evaluate(`space().querySelector(${JSON.stringify(`${field} .composer-submit`)}).click()`);
  };
  /** Goes down until the post with these words is drawn, as only those about in view are. */
  const reach = (page: Page, text: string) => so(page, `${has(text)} || (all(".space-items article.item").at(-1)?.scrollIntoView(), false)`);
  /** Presses something in the post with these words. */
  const on = async (page: Page, text: string, what: string) => {
    await reach(page, text);
    await so(page, `post(${JSON.stringify(text)})?.querySelector(${JSON.stringify(what)}) != null`);
    await page.evaluate(`post(${JSON.stringify(text)}).querySelector(${JSON.stringify(what)}).click()`);
  };

  test("a post comes to those who follow, and their likes, reposts and quotes come back", async () => {
    const [priya, tomek, dae] = await Promise.all([as(PRIYA), as(TOMEK), as(DAE)]);
    await Promise.all([priya, tomek, dae].map((p) => so(p, "posts().length > 0")));
    await write(priya, "the kettle has opinions");
    await so(priya, `posts()[0] === "the kettle has opinions"`);
    await so(priya, `space().querySelector(".space-lead .cm-content").textContent.trim() !== "the kettle has opinions"`);
    await so(tomek, has("the kettle has opinions"));

    await on(tomek, "kettle has", ".reaction");
    await so(tomek, `post("kettle has").querySelector(".reaction").getAttribute("aria-pressed") === "true"`);
    await so(priya, `post("kettle has").querySelector(".reaction-count").textContent === "1"`);

    await on(tomek, "kettle has", ".repost-open");
    await press(tomek, ".repost-menu button", "Repost");
    await so(tomek, `post("kettle has").querySelector(".repost-open").dataset.on !== undefined`);
    await so(dae, `all(".included-by").some((x) => x.textContent.includes("tomek") && x.closest("article").textContent.includes("kettle has"))`);
    await on(tomek, "kettle has", ".repost-open");
    await press(tomek, ".repost-menu button", "Undo repost");
    await so(dae, `!all(".included-by").some((x) => x.closest("article").textContent.includes("kettle has"))`);

    await on(dae, "kettle has", ".repost-open");
    await press(dae, ".repost-menu button", "Quote");
    await write(dae, "mine too", ".repost .composer");
    await so(priya, `post("mine too")?.querySelector(".quoted")?.textContent.includes("kettle has") === true`);
    await done(priya, tomek, dae);
  });

  test("what's being read stays where it is while others post, and a post of one's own doesn't take one to it", async () => {
    const [priya, tomek] = await Promise.all([as(PRIYA), as(TOMEK)]);
    await so(tomek, "posts().length > 5");
    // Down in steps, as rows are measured on the way.
    for (let i = 0; i < 4; i++) { await tomek.mouse.move(600, 500); await tomek.mouse.wheel({ deltaY: 300 }); await Bun.sleep(150); }
    const at = `(() => { const x = window.read ??= all(".space-items article.item").filter((x) => x.getBoundingClientRect().top > 150).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0]; return [x.isConnected, Math.round(x.getBoundingClientRect().top)]; })()`;
    await Bun.sleep(300);
    const before = (await tomek.evaluate(at)) as [boolean, number];
    const count = `document.querySelector(".viewport").scrollHeight`;
    const tall = (await tomek.evaluate(count)) as number;
    await write(priya, "one more above");
    await so(tomek, `${count} > ${String(tall)}`);
    await Bun.sleep(300);
    const [there, top] = (await tomek.evaluate(at)) as [boolean, number];
    expect(there).toBe(true);
    expect(Math.abs(top - before[1])).toBeLessThanOrEqual(1);
    await write(tomek, "and one of mine");
    await so(priya, has("and one of mine"));
    await done(priya, tomek);
  });

  test("replies nest under a post, live, and are counted", async () => {
    const [priya, tomek] = await Promise.all([as(PRIYA), as(TOMEK, `post/${here.demo.places.quiet ?? ""}`)]);
    await so(tomek, `all(".replies article.item").length === 2`);
    await write(tomek, "still quiet?", ".replies .composer");
    await so(tomek, `all(".replies article.item").some((x) => x.textContent.includes("still quiet?"))`);
    await reach(priya, "deleted my last");
    await so(priya, `post("deleted my last").querySelector(".thread-count").textContent === "3"`);
    // Following the count opens it, with the reply; answering that nests under it.
    await on(priya, "deleted my last", ".thread-link");
    await so(priya, `find(".replies article.item", "still quiet?") !== undefined`);
    await priya.evaluate(`find(".replies article.item", "still quiet?").querySelector(".thread-link").click()`);
    await so(priya, `all(".space-items article.item").length === 1 && all(".space-items article.item")[0].textContent.includes("still quiet?")`);
    await write(priya, "not any more", ".replies .composer");
    await so(priya, `find(".replies article.item", "not any more") !== undefined`);
    await so(tomek, `find(".replies article.item", "still quiet?").querySelector(".thread-count").textContent === "1"`);
    await done(priya, tomek);
  });

  test("a bookmark is kept for its owner alone", async () => {
    const priya = await as(PRIYA);
    await on(priya, "ELEVEN frogs", ".saved-toggle");
    await so(priya, `post("ELEVEN frogs").querySelector(".saved-toggle").getAttribute("aria-pressed") === "true"`);
    await press(priya, ".site-nav a", "Bookmarks");
    await so(priya, `posts().length === 1 && ${has("ELEVEN frogs")}`);
    const tomek = await as(TOMEK, "i/bookmarks");
    await so(tomek, `find("p, .empty", "Save posts for later") !== undefined`);
    await on(priya, "ELEVEN frogs", ".saved-toggle");
    await so(priya, `posts().length === 0`);
    await done(priya, tomek);
  });

  test("following brings what somebody posts, and unfollowing asks first", async () => {
    const [tomek, gloria] = await Promise.all([as(TOMEK, `@${id("gloria")}`), as(GLORIA)]);
    await so(tomek, `find(".profile .following-button, .profile button", "Follow") !== undefined`);
    await press(tomek, ".profile button", "Follow");
    await so(tomek, `find(".profile button", "Following") !== undefined`);
    await so(tomek, `space().querySelector(".profile-count[data-count=followers] b").textContent === "1"`);
    await press(tomek, ".site-nav a", "Home");
    await so(tomek, "posts().length > 0");
    await write(gloria, "how do i turn the computer off");
    await so(tomek, has("how do i turn the computer off"));
    // She's told of it.
    await so(gloria, `find(".site-nav a", "Notifications").textContent.includes("1")`);
    await press(gloria, ".site-nav a", "Notifications");
    await so(gloria, `find(".notifications", "tomek") !== undefined && find(".notifications", "followed you") !== undefined`);
    const again = await as(TOMEK, `@${id("gloria")}`);
    await press(again, ".profile button", "Following");
    await press(again, ".confirm-yes");
    await so(again, `find(".profile button", "Following") === undefined`);
    await done(tomek, gloria, again);
  });

  test("protected posts are seen by whoever is let in", async () => {
    const dae = await as(DAE, "settings");
    const box = `space()?.querySelector(".space-audience input[type=checkbox]")`;
    // Closed before the server heard of it, which it does from the next page then: what's said there is what's so.
    await so(dae, `${box} != null && !${box}.checked`);
    await dae.evaluate(`WebSocket.prototype.send = () => undefined; ${box}.click()`);
    await so(dae, `${box}.checked`);
    await so(dae, "world.unstored === null");
    await dae.reload();
    await so(dae, `${box}?.checked === true && world.waiting === 0`);
    await dae.reload();
    await so(dae, `${box}?.checked === true`);
    const gloria = await as(GLORIA, `@${id("dae")}`);
    await so(gloria, `find(".space-items", "These posts are protected") !== undefined`);
    await press(gloria, ".profile button", "Follow");
    await so(gloria, `find(".profile button", "Pending") !== undefined`);
    await so(dae, `find(".space-audience", "Gloria") !== undefined`);
    await press(dae, ".follow-requests-open");
    await press(dae, ".space-audience button", "Accept");
    // Without anything being loaded again.
    await so(gloria, `posts().length > 0 && find(".profile button", "Following") !== undefined`);
    // Those who followed before still do.
    const priya = await as(PRIYA, `@${id("dae")}`);
    await so(priya, "posts().length > 0");
    await press(dae, ".space-audience input[type=checkbox]");
    await done(dae, gloria, priya);
  });

  test("a list of people is a timeline of its own", async () => {
    const [tomek, priya] = await Promise.all([as(TOMEK, "i/lists"), as(PRIYA)]);
    await so(tomek, `find(".lists-empty", "Lists") !== undefined`);
    await press(tomek, ".lists-new");
    await so(tomek, `space().querySelector(".lists-make input") != null`);
    await tomek.evaluate(`space().querySelector(".lists-make input").focus()`);
    await tomek.keyboard.type("tea people");
    await press(tomek, ".lists-make button.primary");
    await so(tomek, `space()?.querySelector(".list-name")?.textContent.includes("tea people") === true`);
    const list = tomek.url().split("/").at(-1) ?? "";
    const other = await as(TOMEK, `@${id("priya")}`);
    await press(other, ".space-header .person-actions button");
    await press(other, ".space-header [role=menuitem]", "from Lists");
    await press(other, ".lists-dialog input[type=checkbox]");
    await so(other, `find(".lists-dialog .lists-count", "1 Members") !== undefined`);
    await so(tomek, `posts().length > 0`);
    await write(priya, "new tea, who dis");
    await so(tomek, has("new tea, who dis"));
    expect(tomek.url()).toContain(list);
    await done(tomek, priya, other);
  });

  test("what's posted and liked offline is sent when they're back", async () => {
    const [priya, tomek] = await Promise.all([as(PRIYA), as(TOMEK)]);
    await Promise.all([priya, tomek].map((p) => so(p, "posts().length > 0")));
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    await write(priya, "written in a tunnel");
    await so(priya, has("written in a tunnel"));
    await on(priya, "ELEVEN frogs", ".repost-open");
    await press(priya, ".repost-menu button", "Repost");
    await so(priya, `post("ELEVEN frogs").querySelector(".repost-open").dataset.on !== undefined`);
    await write(tomek, "meanwhile above ground");
    await Bun.sleep(400);
    expect(await tomek.evaluate(has("written in a tunnel"))).toBe(false);
    await priya.setOfflineMode(false);
    await so(tomek, has("written in a tunnel"), 20_000);
    // It's above what she went down to.
    await so(priya, `(document.querySelector(".viewport").scrollTop = 0, ${has("meanwhile above ground")})`, 20_000);
    await reach(tomek, "ELEVEN frogs");
    await so(tomek, `post("ELEVEN frogs").querySelector(".repost-count").textContent === "1"`);
    await done(priya, tomek);
  });

  test("a visitor reads posts and profiles, and is asked in for the rest", async () => {
    const [post, person, home] = await Promise.all([as(null, `post/${here.demo.places.quiet ?? ""}`), as(null, `@${id("priya")}`), as(null)]);
    await so(post, `all(".replies article.item").length >= 2`);
    await so(person, "posts().length > 0");
    await so(home, `document.body.textContent.includes("Sign in to see this page")`);
    expect(await post.evaluate("world.act('like', { thing: 'x' }).done.then((o) => o.ok)")).toBe(false);
    await done(post, person, home);
  });

  test("what somebody is called and how their page looks is theirs to change", async () => {
    const [gloria, priya] = await Promise.all([as(GLORIA, `@${id("gloria")}`), as(PRIYA, `@${id("gloria")}`)]);
    await press(gloria, ".profile-edit");
    await so(gloria, `space().querySelector(".profile-editor form input") != null`);
    await gloria.evaluate(`(() => { const i = [...space().querySelectorAll(".profile-editor form input")].find((x) => x.value === "Gloria Mendes"); i.focus(); i.select(); })()`);
    await gloria.keyboard.type("Gloria M.");
    await gloria.keyboard.press("Enter");
    await press(gloria, ".profile-editor-bar button", "Done");
    await so(gloria, `space().querySelector(".profile-name").textContent === "Gloria M."`);
    await gloria.evaluate(`world.act("set_sheet", { place: world.person, css: ":host { --accent: rgb(1, 2, 3) }" }).done`);
    await priya.reload();
    await so(priya, `space()?.querySelector(".profile-name")?.textContent === "Gloria M." && getComputedStyle(space().querySelector(".profile")).getPropertyValue("--accent").trim() === "rgb(1, 2, 3)"`);
    await done(gloria, priya);
  });

  test("searching finds people as they're typed, and posts by their words", async () => {
    const priya = await as(PRIYA);
    await so(priya, `space()?.querySelector(".search-box-input") != null`);
    await priya.evaluate(`space().querySelector(".search-box-input").focus()`);
    await priya.keyboard.type("light");
    await so(priya, `find(".search-box-person", "wren") !== undefined`);
    await priya.evaluate(`(() => { const i = space().querySelector(".search-box-input"); i.focus(); i.select(); })()`);
    await priya.keyboard.type("tried to draw a heron");
    await priya.keyboard.press("Enter");
    await so(priya, `location.pathname.includes("rummage.search") && find(".search-hit", "tried to draw a heron") !== undefined`);
    await so(priya, `find(".search-hit", "tried to draw a heron").querySelector("a").href.includes("quipline.social/post/")`);
    await press(priya, ".search-hit a", "tried to draw a heron");
    await so(priya, `location.pathname.includes("quipline.social/post/") && ${has("tried to draw a heron")}`);
    await done(priya);
  });

  test("two people write to each other in messages", async () => {
    const [priya, tomek] = await Promise.all([as(PRIYA, `messages/${here.demo.places.dm ?? ""}`), as(TOMEK, `messages/${here.demo.places.dm ?? ""}`)]);
    for (const p of [priya, tomek]) await so(p, `space()?.querySelector(".space-trail .cm-content") != null`);
    await tomek.evaluate(`space().querySelector(".space-trail .cm-content").focus()`);
    await tomek.keyboard.type("psst");
    await tomek.keyboard.press("Enter");
    await so(priya, has("psst"));
    await done(priya, tomek);
  });
});
