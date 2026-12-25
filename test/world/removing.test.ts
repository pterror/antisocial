/**
 * Taking away what was said, on each site that has it, by its author and by those who keep order: in real
 * browsers over the real server and the demo world. Needs what `people.ts` needs; skipped without.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import type { Page } from "puppeteer-core";
import { newKey, type Json, type Key } from "../../client/index.ts";
import { canBrowse, done, press, so, together } from "./people.ts";

setDefaultTimeout(40_000);
const [PRIYA, TOMEK, DAE] = [0, 1, 2];
const HERE = `
  window.said = (text) => all("article.item").find((x) => [...x.querySelectorAll(".text")].find((t) => t.closest("article.item") === x)?.textContent.includes(text));
  window.own = (text, what) => [...(said(text)?.querySelectorAll(what) ?? [])].find((x) => x.closest("article.item") === said(text));
  window.actions = () => all(".person-actions-menu:popover-open .person-action").map((x) => x.textContent.trim());
`;

describe.skipIf(!canBrowse)("Removing", () => {
  const here = together(HERE);
  const place = (what: string): Key => (here.demo.places as Readonly<Record<string, Key>>)[what] ?? "";
  const person = (who: string): Key => here.demo.people[who as keyof typeof here.demo.people];
  const act = async (page: Page, name: string, args: Record<string, Json>): Promise<string | null> =>
    (await page.evaluate(`(async () => { for (let i = 0; i < 100 && !window.world; i++) await new Promise((r) => setTimeout(r, 50)); const o = await world.act(${JSON.stringify(name)}, ${JSON.stringify(args)}).done; return o.ok ? null : o.why; })()`)) as string | null;
  /** Says something somewhere as whoever is at the page. */
  const say = async (page: Page, where: Key, text: string, more: Record<string, Json> = {}): Promise<Key> => {
    const key = newKey();
    expect(await act(page, "say", { key, place: where, text, ...more })).toBe(null);
    return key;
  };
  const has = (text: string) => `said(${JSON.stringify(text)}) !== undefined`;
  const menu = async (page: Page, text: string) => {
    const button = `own(${JSON.stringify(text)}, ".person-actions-open")`;
    await so(page, `${button} !== undefined`);
    await page.evaluate(`${button}.click()`);
    await so(page, "actions().length > 0");
  };
  /** Removes it from its menu, answering the question. */
  const remove = async (page: Page, text: string, label: string, title: string) => {
    await menu(page, text);
    await press(page, ".person-actions-menu:popover-open .person-action", label);
    await so(page, `space().querySelector(".confirm-title")?.textContent === ${JSON.stringify(title)}`);
    await press(page, ".confirm-yes");
    await so(page, `!(${has(text)})`);
  };
  /** That somebody isn't offered to remove it, once the server has said what they may. */
  const notOffered = async (page: Page, text: string, label: string) => {
    await menu(page, text);
    await Bun.sleep(400);
    expect((await page.evaluate("actions()")) as string[]).not.toContain(label);
    await page.keyboard.press("Escape");
  };

  test("Roomful: one's own message, and a moderator anybody's, with a line in the audit log", async () => {
    const general = `roomful.chat/channels/${place("pond")}/${place("general")}`;
    const [priya, tomek, dae] = await Promise.all([PRIYA, TOMEK, DAE].map((p) => here.as(p, general))) as [Page, Page, Page];
    await say(tomek, place("general"), "wrong channel sorry");
    const loud = await say(tomek, place("general"), "buy my frogs");
    await say(priya, place("general"), "no thank you", { reply_to: loud });
    for (const p of [priya, tomek, dae]) await so(p, `${has("wrong channel")} && ${has("no thank you")}`);

    await notOffered(tomek, "no thank you", "Delete Message");
    // A no leaves it there.
    await menu(tomek, "wrong channel");
    await press(tomek, ".person-actions-menu:popover-open .person-action", "Delete Message");
    await press(tomek, ".confirm-no");
    expect(await tomek.evaluate(has("wrong channel"))).toBe(true);
    await remove(tomek, "wrong channel", "Delete Message", "Delete Message");
    for (const p of [priya, dae]) await so(p, `!(${has("wrong channel")})`);

    // Dae moderates here.
    await remove(dae, "buy my frogs", "Delete Message", "Delete Message");
    for (const p of [priya, tomek]) await so(p, `!(${has("buy my frogs")}) && ${has("no thank you")}`);
    await tomek.reload();
    await so(tomek, `${has("no thank you")} && !(${has("buy my frogs")})`);

    await press(priya, ".space-menu button");
    await press(priya, "[data-menu]", "ettings");
    await press(priya, ".settings-nav button", "Audit");
    await so(priya, `all(".audit-log-text").filter((x) => x.textContent.includes("deleted a message in #general")).length === 1`);
    expect(await priya.evaluate(`all(".audit-log-text").find((x) => x.textContent.includes("deleted a message")).textContent`)).toContain("dae");
    await done(priya, tomek, dae);
  });

  test("offline: it's away at once for whoever removed it, and for the others when they're back", async () => {
    const general = `roomful.chat/channels/${place("pond")}/${place("general")}`;
    const [priya, tomek] = await Promise.all([PRIYA, TOMEK].map((p) => here.as(p, general))) as [Page, Page];
    await say(tomek, place("general"), "typed with my elbow");
    await so(priya, has("with my elbow"));
    // What says it's there comes after the answer.
    await so(tomek, `${has("with my elbow")} && said("with my elbow").dataset.waiting === undefined`);
    await tomek.setOfflineMode(true);
    await so(tomek, `document.querySelector("[data-offline]") !== null`);
    await remove(tomek, "with my elbow", "Delete Message", "Delete Message");
    expect(await priya.evaluate(has("with my elbow"))).toBe(true);
    await tomek.setOfflineMode(false);
    await so(priya, `!(${has("with my elbow")})`, 20_000);
    expect(await tomek.evaluate(has("with my elbow"))).toBe(false);
    await done(priya, tomek);
  });

  test("Threadhouse: a moderator removes a post, and a comment whose answers stay, with a line in the mod log", async () => {
    const [priya, tomek] = await Promise.all([PRIYA, TOMEK].map((p) => here.as(p, "threadhouse.forum/"))) as [Page, Page];
    const at = newKey();
    expect(await act(priya, "create_community", { key: at, name: "tidy pond", open: true, channels: [] })).toBe(null);
    expect(await act(tomek, "join_in", { place: at })).toBe(null);
    const spam = await say(tomek, at, "frogs half price", { name: "a bargain" });
    const good = await say(priya, at, "what do they eat", { name: "a question" });
    const rude = await say(tomek, good, "you", { reply_to: good });
    await say(priya, good, "flies, mostly", { reply_to: rude });
    const go = (p: Page, more = "") => p.goto(`${new URL(p.url()).origin}/https/threadhouse.forum/c/${at}${more}`);
    const visitor = await here.as(null, `threadhouse.forum/c/${at}`);
    await Promise.all([go(priya), go(tomek)]);
    for (const p of [priya, tomek, visitor]) await so(p, `${has("half price")} && ${has("do they eat")}`);
    expect(await visitor.evaluate(`own("half price", ".person-actions-open")?.disabled ?? null`)).not.toBe(true);

    await notOffered(tomek, "do they eat", "Remove");
    await remove(priya, "half price", "Remove", "Remove post?");
    for (const p of [tomek, visitor]) await so(p, `!(${has("half price")}) && ${has("do they eat")}`);
    await go(tomek, `/${spam}`);
    await so(tomek, `space()?.querySelector(".closed") != null`);

    await Promise.all([go(priya, `/${good}`), go(tomek, `/${good}`)]);
    for (const p of [priya, tomek]) await so(p, `own("flies, mostly", ".text") !== undefined`);
    await remove(priya, "you", "Remove", "Remove comment?");
    for (const p of [priya, tomek]) await so(p, `${has("flies, mostly")} && all(".replies article.item").length === 1`);
    await tomek.reload();
    await so(tomek, `${has("flies, mostly")} && all(".replies article.item").length === 1`);

    // An author, from the post's own page: they're back in the community then.
    await go(priya, `/${good}`);
    await remove(priya, "do they eat", "Delete", "Delete post?");
    await so(priya, `location.pathname.endsWith(${JSON.stringify(`/c/${at}`)}) && space().querySelector(".focused") === null`);
    await so(priya, `find(".empty", "No posts yet") !== undefined`);

    await press(priya, ".community-mod[data-open=mod-tools]");
    await press(priya, ".settings-nav button", "Mod log");
    await so(priya, `all(".audit-log-text").some((x) => x.textContent.includes("removed a bargain"))`);
    await done(priya, tomek, visitor);
  });

  test("Quipline: one's own post, and what others answered under it", async () => {
    const [priya, tomek] = await Promise.all([PRIYA, TOMEK].map((p) => here.as(p, "quipline.social/"))) as [Page, Page];
    const post = await say(priya, person("priya"), "herons are overrated");
    await say(tomek, post, "take that back", { reply_to: post });
    const go = (p: Page, address: string) => p.goto(`${new URL(p.url()).origin}/https/${address}`);
    await Promise.all([priya, tomek].map((p) => go(p, `quipline.social/post/${post}`)));
    for (const p of [priya, tomek]) await so(p, `${has("overrated")} && ${has("take that back")}`);
    await notOffered(tomek, "overrated", "Delete");
    await remove(priya, "take that back", "Delete", "Delete post?");
    await so(tomek, `!(${has("take that back")})`);
    await go(tomek, "quipline.social/");
    await so(tomek, has("overrated"));
    await remove(priya, "overrated", "Delete", "Delete post?");
    await so(tomek, `!(${has("overrated")})`);
    await done(priya, tomek);
  });

  test("Photoloop: what others said under one's photo, and the photo, which closes with it", async () => {
    const [dae, tomek] = await Promise.all([DAE, TOMEK].map((p) => here.as(p, "photoloop.pics/"))) as [Page, Page];
    for (const p of [dae, tomek]) await so(p, has("sketchbook dump"));
    const photo = (await dae.evaluate(`said("sketchbook dump").dataset.id`)) as Key;
    await say(tomek, photo, "is that a frog", { reply_to: photo });
    for (const p of [dae, tomek]) {
      await p.evaluate(`own("sketchbook dump", ".thread-link").click()`);
      await so(p, `space().querySelector(".post-modal") !== null && ${has("is that a frog")}`);
    }
    await remove(dae, "is that a frog", "Delete", "Delete comment?");
    await so(tomek, `!(${has("is that a frog")})`);
    await dae.evaluate(`all(".post-modal .person-actions-open")[0].click()`);
    await press(dae, ".person-actions-menu:popover-open .person-action", "Delete");
    await press(dae, ".confirm-yes");
    await so(dae, `space().querySelector(".post-modal") === null && !(${has("sketchbook dump")})`);
    await so(tomek, `!(${has("sketchbook dump")})`);
    await done(dae, tomek);
  });
});
