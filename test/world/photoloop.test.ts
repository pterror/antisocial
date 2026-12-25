/**
 * Photoloop in a real browser, by several people at once, over the real server and the demo world.
 * Needs what `people.ts` needs; skipped without.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ElementHandle, Page } from "puppeteer-core";
import { picture } from "../../ui/demoing.ts";
import { canBrowse, done, press, so, together } from "./people.ts";

setDefaultTimeout(40_000);
const [PRIYA, TOMEK, DAE, GLORIA] = [0, 1, 2, 3];
const HERE = `
  window.photo = (text) => all(".space-items article.item").find((x) => x.querySelector(".item-body .text")?.textContent.includes(text));
  window.captions = () => all(".space-items article.item[data-depth='0'] .item-body .text").map((x) => x.textContent.trim());
  window.tiles = () => all(".gallery-tile .gallery-open").map((x) => x.getAttribute("aria-label"));
  window.modal = () => space()?.querySelector(".post-modal");
  window.loaded = (img) => img != null && img.complete && img.naturalWidth > 0;
`;

describe.skipIf(!canBrowse)("Photoloop", () => {
  const here = together(HERE);
  const as = (who: number | null, path = ""): Promise<Page> => here.as(who, `photoloop.pics/${path}`);
  const id = (who: string): string => here.demo.people[who as keyof typeof here.demo.people];
  const place = (name: string): string => here.demo.places[name] ?? "";
  const has = (text: string) => `photo(${JSON.stringify(text)}) !== undefined`;

  let files: string;
  beforeAll(async () => {
    files = mkdtempSync(join(tmpdir(), "photos-"));
    for (const [i, hue] of [10, 120, 250].entries()) await Bun.write(join(files, `p${String(i)}.svg`), picture(hue, "circle").replace("</svg>", `<!--${crypto.randomUUID()}--></svg>`));
  });
  afterAll(() => { rmSync(files, { recursive: true, force: true }); });

  /** Makes a small video in the page itself and gives it to a field, as nothing here has one to give. */
  const film = (page: Page, field: string) => page.evaluate(`(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 90, height: 160 });
    const g = c.getContext("2d");
    const made = new MediaRecorder(c.captureStream(20), { mimeType: "video/webm" });
    const parts = [];
    made.ondataavailable = (e) => parts.push(e.data);
    const over = new Promise((yes) => { made.onstop = yes; });
    made.start();
    for (let i = 0; i < 12; i++) { g.fillStyle = "hsl(" + i * 30 + " 80% 50%)"; g.fillRect(0, 0, 90, 160); await new Promise((r) => setTimeout(r, 50)); }
    made.stop();
    await over;
    const t = new DataTransfer();
    t.items.add(new File(parts, "clip.webm", { type: "video/webm" }));
    const input = space().querySelector(${JSON.stringify(field)});
    input.files = t.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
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
  const create = async (page: Page, text: string, ...names: string[]) => {
    await press(page, ".site-nav button", "Create");
    await choose(page, ".composer-dialog input[type=file]", ...names);
    await type(page, ".composer-dialog .cm-content", text);
    await so(page, `${SHARE}.disabled === false`);
    await page.evaluate(`${SHARE}.click()`);
    await so(page, `space().querySelector(".composer-dialog") === null`);
  };
  /** Goes down to the photo with these words, as only those about in view are drawn. */
  const reach = async (page: Page, text: string) => {
    await so(page, `${has(text)} || (all(".space-items article.item").at(-1)?.scrollIntoView(), false)`);
    // What's above it is measured as it comes, which moves it.
    await so(page, `(() => { const at = photo(${JSON.stringify(text)}); if (at === undefined) { all(".space-items article.item").at(-1)?.scrollIntoView(); return false; } at.scrollIntoView(); const y = Math.round(at.getBoundingClientRect().top); const same = window.lastY === y; window.lastY = y; return same; })()`);
  };
  /** Writes under an item, or in the one open over the page. */
  const comment = async (page: Page, within: string, text: string) => {
    await so(page, `${within}?.querySelector(".item-comments .composer .cm-content") != null`);
    await page.evaluate(`${within}.querySelector(".item-comments .composer .cm-content").focus()`);
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  const tile = (caption: string) => `all(".gallery-open").find((x) => x.getAttribute("aria-label").includes(${JSON.stringify(caption)}))`;

  test("the feed shows only photos, of whom one follows, with an album stepped through", async () => {
    const priya = await as(PRIYA);
    await so(priya, `captions().length > 0`);
    await so(priya, has("sketchbook dump"));
    expect(await priya.evaluate(`all(".space-items article.item").length === all(".space-items article.item .item-photo .attachments").length`)).toBe(true);
    expect(await priya.evaluate(`document.body.textContent.includes("ELEVEN frogs")`)).toBe(false);
    await so(priya, `loaded(photo("sketchbook dump")?.querySelector(".attachment-image"))`);
    await priya.evaluate(`photo("sketchbook dump").querySelector(".carousel-step[data-step=next]").click()`);
    await so(priya, `photo("sketchbook dump")?.querySelector(".carousel-slide[data-current]")?.getAttribute("aria-label") === "2 of 3"`);
    await reach(priya, "heron study");
    // Stories are up beside it, not in it.
    expect(await priya.evaluate(`captions().some((c) => c.includes("frog count"))`)).toBe(false);
    await done(priya);
  });

  test("a photo is shared only with a picture, comes to those who follow, and their likes and comments come back", async () => {
    const [priya, tomek] = await Promise.all([as(PRIYA), as(TOMEK)]);
    await so(tomek, "captions().length > 0");
    await press(priya, ".site-nav button", "Create");
    await type(priya, ".composer-dialog .cm-content", "no picture yet");
    await so(priya, `${SHARE}.disabled && ${SHARE}.title.includes("photo or video")`);
    // An Escape while the editor still looks for something to suggest only stops that.
    for (let i = 0; i < 2 && (await priya.evaluate(`space().querySelector(".composer-dialog") !== null`)) === true; i++) { await priya.keyboard.press("Escape"); await Bun.sleep(100); }
    await so(priya, `space().querySelector(".composer-dialog") === null`);
    await create(priya, "two kettles", "p0.svg", "p1.svg");
    for (const p of [priya, tomek]) await so(p, `loaded(photo("two kettles")?.querySelector(".attachment-image"))`);
    await so(tomek, `photo("two kettles")?.querySelectorAll(".carousel-slide").length === 2`);

    // Pressing the picture twice likes it, and again doesn't take it back.
    for (let i = 0; i < 2; i++) await tomek.evaluate(`photo("two kettles").querySelector(".attachment-image").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    await so(tomek, `photo("two kettles")?.querySelector(".reaction")?.getAttribute("aria-pressed") === "true"`);
    await so(priya, `photo("two kettles")?.querySelector(".reaction-count")?.textContent.trim() === "1"`);

    await comment(tomek, `photo("two kettles")`, "which one is louder");
    await so(priya, `photo("two kettles")?.querySelector(".item-more .thread-link")?.textContent.includes("View 1 comment")`);
    await priya.evaluate(`photo("two kettles").querySelector(".item-more .thread-link").click()`);
    await so(priya, `find(".post-modal .replies article.item", "which one is louder") !== undefined`);
    await comment(priya, "modal()", "the left one");
    await so(priya, `find(".post-modal .replies article.item", "the left one") !== undefined`);
    await so(tomek, `photo("two kettles")?.querySelector(".item-more .thread-link")?.textContent.includes("View all 2 comments")`);
    await priya.keyboard.press("Escape");
    await so(priya, `modal() === null`);

    // She's told, with the picture beside it.
    await press(priya, ".site-nav button, .site-nav a", "Notifications");
    await so(priya, `find(".notification", "liked your post.")?.querySelector("img.notification-picture") != null && find(".notification", "commented on your post.") !== undefined`);
    expect(await priya.evaluate(`all(".notifications-section-title")[0].textContent`)).toBe("This week");

    // The same post is on her page, whichever site it's seen on.
    const quipline = await here.as(TOMEK, "quipline.social/");
    await so(quipline, `find("article.item", "two kettles")?.querySelector(".attachment-image") != null`);
    await done(priya, tomek, quipline);
  });

  test("a profile is a grid of photos, each opening over the page, stepped with arrows", async () => {
    const priya = await as(PRIYA, `${id("dae")}/`);
    await so(priya, `tiles().length === 3 && tiles()[0].includes("sketchbook dump")`);
    await so(priya, `space().querySelector(".profile-bar-count").textContent === "3 posts"`);
    await so(priya, `space().querySelector(".gallery-mark[data-mark=album]") !== null && loaded(space().querySelector(".gallery-image"))`);
    await priya.evaluate(`${tile("sunset")}.click()`);
    await so(priya, `modal()?.textContent.includes("sunset over the reservoir") && loaded(modal().querySelector(".attachment-image"))`);
    await priya.keyboard.press("ArrowRight");
    await so(priya, `modal().textContent.includes("heron study") && space().querySelector(".post-modal-step[data-step=next]") === null`);
    await press(priya, ".post-modal-step[data-step=previous]");
    await so(priya, `modal().textContent.includes("sunset over")`);
    // Arrows while writing move in what's written.
    await priya.evaluate(`modal().querySelector(".item-comments .cm-content").focus()`);
    await priya.keyboard.type("oh");
    await priya.keyboard.press("ArrowLeft");
    await priya.keyboard.type("!");
    await so(priya, `modal().textContent.includes("sunset over") && modal().querySelector(".item-comments .cm-content").textContent === "o!h"`);
    await priya.evaluate(`modal().querySelector(".reaction").click()`);
    await press(priya, ".post-modal-close");
    await so(priya, `modal() === null && ${tile("sunset")}.querySelector("[data-count=likes]").textContent.trim() === "1"`);
    await done(priya);
  });

  test("a video plays in the feed and is a reel, and who's mentioned in a photo is tagged", async () => {
    const [dae, tomek] = await Promise.all([as(DAE), as(TOMEK, `${id("dae")}/`)]);
    await so(tomek, "tiles().length >= 3");
    await press(tomek, ".profile-tabs button", "Reels");
    await so(tomek, `find(".gallery-empty", "No reels yet.") !== undefined`);
    await press(dae, ".site-nav button", "Create");
    await so(dae, `space().querySelector(".composer-dialog input[type=file]") != null`);
    await film(dae, ".composer-dialog input[type=file]");
    await type(dae, ".composer-dialog .cm-content", "colors for @tomek_ponds ");
    await so(dae, `${SHARE}.disabled === false`);
    await dae.evaluate(`${SHARE}.click()`);
    await so(dae, `photo("colors for")?.querySelector("video")?.readyState >= 2`);
    await so(tomek, `tiles().length === 1 && space().querySelector(".gallery[data-tab=reels] .gallery-mark[data-mark=video]") !== null && loaded(space().querySelector(".gallery-image"))`);
    const tagged = await as(TOMEK, `${id("tomek")}/`);
    await press(tagged, ".profile-tabs button", "Tagged");
    await so(tagged, `tiles().length === 1 && tiles()[0].includes("colors for")`);
    await done(dae, tomek, tagged);
  });

  test("stories are ringed until seen, step from one to the next person's, and are answered in messages", async () => {
    const priya = await as(PRIYA);
    const ring = (who: string) => `space()?.querySelector('.story[data-story="${who}"]')`;
    await so(priya, `${ring("tomek")} != null && all(".story[data-story]").length === 2`);
    expect(await priya.evaluate(`${ring("tomek")}.dataset.seen`)).toBeUndefined();
    await priya.evaluate(`${ring("tomek")}.click()`);
    await so(priya, `find(".story-card", "the pond is SO loud") !== undefined && loaded(space().querySelector(".story-image"))`);
    await priya.keyboard.press("ArrowRight");
    await so(priya, `find(".story-card", "frog count: 7") !== undefined && all(".story-progress li").length === 2`);
    await type(priya, ".story-reply-input", "seven!!");
    await priya.keyboard.press("Enter");
    await so(priya, `find(".story-reply-sent", "Message sent") !== undefined`);
    await so(priya, `${ring("tomek")}.dataset.seen === ""`);
    await press(priya, ".story-step[data-step=next]");
    await so(priya, `find(".story-card", "drawing outside") !== undefined`);
    await press(priya, ".story-step[data-step=previous]");
    await so(priya, `find(".story-card", "frog count") !== undefined`);
    await press(priya, ".story-close");
    await so(priya, `space().querySelector(".story-viewer") === null`);
    // Still so after a reload.
    await priya.reload();
    await so(priya, `${ring("tomek")}?.dataset.seen === "" && all(".story[data-story]").at(-1) !== undefined`);
    const tomek = await here.as(TOMEK, `quipline.social/messages/${place("dm")}`);
    await so(tomek, `find("article.item", "seven!!") !== undefined`);
    await done(priya, tomek);
  });

  test("a story of one's own comes to those who follow, and stays on the profile in a highlight", async () => {
    const [gloria, tomek] = await Promise.all([as(GLORIA), as(TOMEK, `${id("gloria")}/`)]);
    await press(tomek, ".profile button", "Follow");
    await so(tomek, `find(".profile button", "Following") !== undefined`);
    await press(tomek, ".site-nav a", "Home");
    await so(tomek, `all(".story").length > 0`);
    await so(gloria, `space()?.querySelector(".story[data-own][data-empty]") != null`);
    await press(gloria, ".story[data-own]");
    await choose(gloria, ".story-new input[type=file]", "p2.svg");
    await type(gloria, ".story-new-text", "my first story");
    await press(gloria, ".story-new-share");
    await so(gloria, `space().querySelector(".story-new") === null && space().querySelector(".story[data-own]").dataset.empty === undefined`);
    await so(tomek, `find(".story", "Gloria") !== undefined`);
    await press(tomek, ".story", "Gloria");
    await so(tomek, `find(".story-card", "my first story") !== undefined && loaded(space().querySelector(".story-image"))`);
    // It isn't a post.
    const profile = await as(GLORIA, `${id("gloria")}/`);
    await so(profile, `find(".gallery-empty", "No posts yet.") !== undefined`);
    await press(profile, ".highlight[data-new]");
    await type(profile, ".highlight-new-name", "firsts");
    await press(profile, ".highlight-new-next");
    await press(profile, ".highlight-new-story");
    await press(profile, ".highlight-new-done");
    await so(profile, `find(".highlight:not([data-new])", "firsts") !== undefined && loaded(space().querySelector(".highlight-cover img"))`);
    const visitor = await as(null, `${id("gloria")}/`);
    await press(visitor, ".highlight:enabled", "firsts");
    await so(visitor, `find(".story-card", "my first story") !== undefined`);
    await done(gloria, tomek, profile, visitor);
  });

  test("a private account's photos and stories are seen by whoever is let in", async () => {
    const dae = await as(DAE, "accounts/settings/");
    await press(dae, ".space-privacy input[type=checkbox]");
    await so(dae, `space().querySelector(".space-privacy input[type=checkbox]").checked`);
    const gloria = await as(GLORIA, `${id("dae")}/`);
    await so(gloria, `find(".space-items", "This account is private") !== undefined && tiles().length === 0`);
    await press(gloria, ".profile button", "Follow");
    await so(gloria, `find(".profile button", "Requested") !== undefined`);
    await press(dae, ".site-nav button, .site-nav a", "Notifications");
    await press(dae, ".follow-requests-open");
    await press(dae, ".space-notices button", "Confirm");
    await so(gloria, `find(".profile button", "Following") !== undefined`);
    await gloria.reload();
    await so(gloria, `tiles().length >= 3`);
    await press(dae, ".space-privacy input[type=checkbox]");
    await so(dae, `!space().querySelector(".space-privacy input[type=checkbox]").checked`);
    await done(dae, gloria);
  });

  test("likes, comments and what was looked at offline are kept until they're back", async () => {
    const [priya, dae] = await Promise.all([as(PRIYA), as(DAE, `${id("dae")}/`)]);
    await reach(priya, "heron study");
    await so(dae, `${tile("heron study")} !== undefined`);
    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    await priya.evaluate(`photo("heron study").querySelector(".reaction").click()`);
    await so(priya, `photo("heron study")?.querySelector(".reaction")?.getAttribute("aria-pressed") === "true"`);
    await comment(priya, `photo("heron study")`, "from a tunnel");
    await so(priya, `photo("heron study")?.querySelector(".item-more .thread-link")?.textContent.includes("View 1 comment")`);
    // Sharing a photo needs the server there, and says so with the photo still chosen.
    await press(priya, ".site-nav button", "Create");
    await choose(priya, ".composer-dialog input[type=file]", "p1.svg");
    await so(priya, `${SHARE}.disabled === false`);
    await priya.evaluate(`${SHARE}.click()`);
    await so(priya, `space().querySelector(".composer-dialog [role=alert]") !== null && space().querySelector(".composer-dialog .attach-file") !== null`);
    expect(await dae.evaluate(`${tile("heron study")}.querySelector("[data-count=comments]").textContent.trim()`)).toBe("0");
    await priya.setOfflineMode(false);
    await so(dae, `${tile("heron study")}.querySelector("[data-count=likes]").textContent.trim() === "1" && ${tile("heron study")}.querySelector("[data-count=comments]").textContent.trim() === "1"`, 20_000);
    await priya.evaluate(`${SHARE}.click()`);
    await so(dae, `tiles().length >= 3`);
    await so(priya, `space().querySelector(".composer-dialog") === null`, 20_000);
    await done(priya, dae);
  });

  test("a visitor sees a photo and a profile, and is asked in for the rest", async () => {
    const [photo, person, home] = await Promise.all([as(null, `p/${place("album")}/`), as(null, `${id("dae")}/`), as(null)]);
    await so(photo, `loaded(space()?.querySelector(".attachment-image")) && find("article.item", "sketchbook dump") !== undefined`);
    await so(person, `tiles().length >= 3`);
    await person.evaluate(`${tile("sunset")}.click()`);
    await so(person, `modal()?.textContent.includes("sunset over") === true`);
    await so(home, `document.body.textContent.includes("Sign in to see this page")`);
    await done(photo, person, home);
  });

  test("following from the suggestions, and a follow back from the notices", async () => {
    const [gloria, priya] = await Promise.all([as(GLORIA), as(PRIYA)]);
    await so(gloria, `find(".who-to-follow li", "priya") !== undefined`);
    await gloria.evaluate(`find(".who-to-follow li", "priya").querySelector(".following-button").click()`);
    await so(gloria, `find(".who-to-follow li", "priya").querySelector(".following-button").textContent.includes("Following")`);
    await press(priya, ".site-nav button, .site-nav a", "Notifications");
    await so(priya, `find(".notification", "Gloria")?.textContent.includes("started following you.")`);
    await priya.evaluate(`find(".notification", "started following you.").querySelector(".following-button").click()`);
    await so(priya, `[...space().querySelectorAll(".notification")].some((x) => x.textContent.includes("Gloria") && x.querySelector(".following-button")?.textContent.includes("Following"))`);
    await done(gloria, priya);
  });

  test("whom likes are heard from is theirs to choose", async () => {
    const tomek = await as(TOMEK, "accounts/settings/");
    await so(tomek, `find(".space-notifications", "New followers") !== undefined`);
    await tomek.evaluate(`(() => { const s = [...space().querySelectorAll(".space-notifications input[type=radio], .space-notifications option")].find((x) => (x.closest("label")?.textContent ?? x.textContent).trim() === "Off"); if (s.tagName === "OPTION") { s.closest("select").value = s.value; s.closest("select").dispatchEvent(new Event("change", { bubbles: true })); } else s.click(); })()`);
    await Bun.sleep(400);
    const dae = await as(DAE, `p/${place("pondPhoto")}/`);
    await press(dae, "article.item .reaction");
    await so(dae, `space().querySelector(".reaction")?.getAttribute("aria-pressed") === "true"`);
    await Bun.sleep(400);
    await press(tomek, ".site-nav button, .site-nav a", "Notifications");
    await so(tomek, `space().querySelector(".notifications") !== null`);
    await Bun.sleep(400);
    expect(await tomek.evaluate(`all(".notification").some((x) => x.textContent.includes("liked your post.") && x.textContent.includes("pond, 6am"))`)).toBe(false);
    await done(tomek, dae);
  });
});
