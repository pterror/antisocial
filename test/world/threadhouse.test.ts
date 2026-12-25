/**
 * Threadhouse in a real browser, by several people at once, over the real server and the demo world.
 * Needs what `people.ts` needs; skipped without.
 */
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import type { Page } from "puppeteer-core";
import { newKey, type Json, type Key } from "../../client/index.ts";
import { canBrowse, done, press, so, together } from "./people.ts";

setDefaultTimeout(40_000);
const [PRIYA, TOMEK, DAE, GLORIA] = [0, 1, 2, 3];
const HERE = `
  window.post = (text) => all(".space-items article.item").find((x) => x.querySelector(":scope > .item-content > .item-title, :scope > .item-content > .item-body")?.parentElement.textContent.includes(text));
  window.titles = () => all(".space-items article.item[data-depth='0'] .heading").map((x) => x.textContent.trim());
  window.comment = (text) => all(".replies article.item").findLast((x) => x.querySelector(".text")?.textContent.includes(text));
  window.score = (x) => x?.querySelector(".reactions-score")?.dataset.value;
`;
/** What a page answers itself instead of the server, which fetches from nowhere on this machine: what linked pages say. */
const PAGES: Readonly<Record<string, { site: string; title: string; description: string; picture: boolean }>> = {
  "http://127.0.0.1:9/pond": { site: "Ponds", title: "The deep end", description: "How deep a pond has to be.", picture: true },
};

describe.skipIf(!canBrowse)("Threadhouse", () => {
  const here = together(HERE);
  const as = (who: number | null, path = ""): Promise<Page> => here.as(who, `threadhouse.forum/${path}`);
  const id = (what: string): Key => (here.demo.places as Readonly<Record<string, Key>>)[what] ?? "";
  const person = (who: string): Key => here.demo.people[who as keyof typeof here.demo.people];
  /** Does something as whoever is at the page, by the app's own client. */
  const act = async (page: Page, name: string, args: Record<string, Json>): Promise<Key> => {
    const key = newKey();
    const made = /^(say|create_|add_label)/.test(name) ? { key, ...args } : args;
    const why = (await page.evaluate(`(async () => { for (let i = 0; i < 100 && !window.world; i++) await new Promise((r) => setTimeout(r, 50)); const o = await world.act(${JSON.stringify(name)}, ${JSON.stringify(made)}).done; return o.ok ? null : o.why; })()`)) as string | null;
    if (why !== null) throw new Error(`${name}: ${why}`);
    return key;
  };
  /** A community of Priya's with these in it. */
  const community = async (priya: Page, name: string, people: Page[], more: Record<string, Json> = {}): Promise<Key> => {
    const place = await act(priya, "create_community", { name, open: true, channels: [], ...more });
    for (const ranking of ["hot", "top"]) await act(priya, "rank_by", { place, ranking });
    for (const p of people) await act(p, "join_in", { place });
    return place;
  };
  const go = (page: Page, path: string) => page.goto(`${new URL(page.url()).origin}/https/threadhouse.forum/${path}`);
  const type = async (page: Page, field: string, text: string) => {
    await so(page, `space()?.querySelector(${JSON.stringify(field)}) != null`);
    await page.evaluate(`space().querySelector(${JSON.stringify(field)}).focus()`);
    await page.keyboard.type(text);
  };
  const submit = async (page: Page, field: string) => {
    await so(page, `space().querySelector(${JSON.stringify(`${field} .composer-submit`)})?.disabled === false`);
    await page.evaluate(`space().querySelector(${JSON.stringify(`${field} .composer-submit`)}).click()`);
  };
  const write = async (page: Page, title: string, text: string) => {
    await press(page, ".composer-expand", "Create post");
    await type(page, ".space-lead .composer-title", title);
    await type(page, ".space-lead .cm-content", text);
    await submit(page, ".space-lead .composer");
  };
  /** Presses something in what an expression finds, once it's there. */
  const on = async (page: Page, it: string, what: string, text = "") => {
    const found = `[...(${it}?.querySelectorAll(${JSON.stringify(what)}) ?? [])].find((x) => (x.textContent + " " + (x.getAttribute("aria-label") ?? "")).includes(${JSON.stringify(text)}))`;
    await so(page, `${found} !== undefined`);
    await page.evaluate(`${found}.click()`);
  };

  test("a post comes to everybody in the community, and votes are counted and order it", async () => {
    const [priya, tomek, dae] = await Promise.all([as(PRIYA), as(TOMEK), as(DAE)]);
    const at = await community(priya, "kettles", [tomek, dae]);
    await Promise.all([priya, tomek, dae].map((p) => go(p, `c/${at}`)));
    await write(priya, "the kettle has opinions", "it whistles them");
    await so(priya, `titles()[0] === "the kettle has opinions"`);
    await so(tomek, `titles()[0] === "the kettle has opinions" && post("it whistles") !== undefined`);
    await write(tomek, "a quieter kettle", "it says nothing");
    await so(priya, `titles().length === 2`);

    const up = (p: Page, text: string) => on(p, `post(${JSON.stringify(text)})`, ".reaction[data-value='1']");
    await up(tomek, "it whistles");
    await so(tomek, `score(post("it whistles")) === "1" && post("it whistles").querySelector(".reaction[data-value='1']").getAttribute("aria-pressed") === "true"`);
    await up(dae, "it whistles");
    await on(dae, `post("it says nothing")`, ".reaction[data-value='-1']");
    await so(priya, `score(post("it whistles")) === "2" && score(post("it says nothing")) === "-1"`);
    for (const p of [priya, tomek, dae]) await so(p, `titles().join() === "the kettle has opinions,a quieter kettle"`);
    await press(tomek, ".sort button", "New");
    await so(tomek, `titles().join() === "a quieter kettle,the kettle has opinions"`);
    await press(tomek, ".sort button", "Top");
    await so(tomek, `titles().join() === "the kettle has opinions,a quieter kettle"`);
    // Changed to the other way, and taken back.
    await on(tomek, `post("it whistles")`, ".reaction[data-value='-1']");
    await so(dae, `score(post("it whistles")) === "0"`);
    await on(tomek, `post("it whistles")`, ".reaction[data-value='-1']");
    await so(dae, `score(post("it whistles")) === "1"`);
    await done(priya, tomek, dae);
  });

  test("comments nest, come to whoever reads along, and those made offline come when the writer is back", async () => {
    const path = `c/${id("frogposting")}/${id("best")}`;
    const [priya, tomek] = await Promise.all([as(PRIYA, path), as(TOMEK, path)]);
    await Promise.all([priya, tomek].map((p) => so(p, `all(".replies article.item").length === 4`)));
    // The best is first.
    expect(await tomek.evaluate(`all(".replies article.item[data-depth='1'] ").map((x) => x.querySelector(".text").textContent.trim())`)).toEqual(["tree frogs. it isn't close", "the ones that look exactly like leaves. camouflage kings"]);
    await on(tomek, `comment("ok fine")`, ".reply-open");
    await type(tomek, ".replies .replies .cm-content", "and toads");
    await submit(tomek, ".replies .replies");
    await so(tomek, `comment("and toads")?.dataset.depth === "4"`);
    await so(priya, `comment("and toads")?.parentElement.closest("article.item") === comment("ok fine")`);

    await priya.setOfflineMode(true);
    await so(priya, `document.querySelector("[data-offline]") !== null`);
    await type(priya, ".replies > .writer .cm-content, .replies .cm-content", "written in a tunnel");
    await submit(priya, ".replies");
    await so(priya, `comment("written in a tunnel") !== undefined`);
    await on(priya, `comment("and toads")`, ".reaction[data-value='1']");
    await so(priya, `score(comment("and toads")) === "1"`);
    await on(tomek, `comment("camouflage kings")`, ".reaction[data-value='1']");
    expect(await tomek.evaluate(`comment("written in a tunnel") === undefined && score(comment("and toads")) === "0"`)).toBe(true);
    await priya.setOfflineMode(false);
    await so(tomek, `comment("written in a tunnel") !== undefined && score(comment("and toads")) === "1"`);
    await so(priya, `score(comment("camouflage kings")) === "1"`);
    await so(priya, `all(".replies article.item").filter((x) => x.textContent.includes("written in a tunnel")).length === 1`);
    await done(priya, tomek);
  });

  test("a long discussion is all there, each time it's opened, and what's voted for goes up", async () => {
    const priya = await as(PRIYA);
    const at = await community(priya, "long talks", []);
    const thing = await act(priya, "say", { place: at, name: "a long one", text: "say more" });
    await priya.evaluate(`(async () => { const said = []; for (let i = 0; i < 450; i++) said.push(world.act("say", { place: "${thing}", reply_to: "${thing}", text: "word " + i }).done); const no = (await Promise.all(said)).find((o) => !o.ok); if (no) throw new Error(no.why); })()`);
    await go(priya, `c/${at}`);
    // More than two of the pages it comes in; and again at once, while what was asked for before is still held.
    for (let i = 0; i < 3; i++) {
      await press(priya, ".thread-link");
      await so(priya, `all(".replies article.item").length === 450`);
      await press(priya, "a, button", "Back");
      await so(priya, `all(".replies article.item").length === 0 && titles().length === 1`);
    }
    await press(priya, ".thread-link");
    await on(priya, `all(".replies article.item").find((x) => x.querySelector(".text")?.textContent.trim() === "word 7")`, ".reaction[data-value='1']");
    await priya.reload();
    await so(priya, `all(".replies article.item").length === 450 && all(".replies article.item .text")[0].textContent.trim() === "word 7"`);
    await done(priya);
  });

  test("a community made here: people come by a link, a moderator is made and removes somebody, and the mod log has it", async () => {
    const priya = await as(PRIYA);
    await press(priya, ".create-space", "Create a community");
    await priya.evaluate(`(() => { const f = space().querySelector(".create-space-dialog input"); f.select(); f.focus(); })()`);
    await priya.keyboard.type("spoons");
    await press(priya, ".create-space-dialog button[type=submit]");
    await so(priya, `space().querySelector(".community-name")?.textContent === "t/spoons"`);
    const place = decodeURIComponent(new URL(priya.url()).pathname.split("/").at(-1) ?? "");
    /** A link of its own for each, as one lets one person in. */
    const invited = async (): Promise<string> => {
      await press(priya, ".community-mod", "Invite people");
      await so(priya, `space().querySelector(".space-invite-link")?.value.includes("/invite/") === true`);
      const link = ((await priya.evaluate(`space().querySelector(".space-invite-link").value`)) as string).split("threadhouse.forum/")[1] ?? "";
      await press(priya, ".invite-dialog .close");
      return link;
    };
    const [tomek, dae] = [await as(TOMEK, await invited()), await as(DAE, await invited())];
    for (const p of [tomek, dae]) {
      await press(p, ".accept-invite button");
      await so(p, `space().querySelector(".community-name")?.textContent === "t/spoons"`);
      await so(p, `find(".community-mod", "Mod tools") === undefined`);
    }
    await write(dae, "soup spoons", "are the best of them");
    await so(priya, `titles().includes("soup spoons")`);

    await press(priya, ".community-mod", "Mod tools");
    await press(priya, ".settings-nav button", "Moderators");
    await press(priya, ".roles-table input", "tomek");
    await so(tomek, `find(".moderator", "tomek") !== undefined && find(".community-mod", "Mod tools") !== undefined`);
    await so(priya, `find(".roles-table input", "tomek").checked && find(".roles-table input", "priya").disabled`);

    await press(tomek, ".community-mod", "Mod tools");
    await press(tomek, ".settings-nav button", "Members");
    const row = `all(".settings-layer li").find((x) => x.textContent.includes("dae"))`;
    await on(tomek, row, "button", "Remove");
    await press(tomek, ".confirm-yes");
    await so(dae, `document.body.innerText.includes("isn't") || space()?.querySelector(".community-name") == null || find(".community-join", "Joined") === undefined`);
    await press(tomek, ".settings-nav button", "Mod log");
    await so(tomek, `find(".settings-layer li", "tomek removed u/dae") !== undefined && find(".settings-layer li", "added u/tomek as a moderator") !== undefined`);
    // Out, they can't come back to it without a link.
    await go(dae, `c/${place}`);
    await so(dae, `space()?.querySelector(".community-name") == null && document.body.innerText.trim() !== ""`);
    expect(await dae.evaluate("titles().length")).toBe(0);
    await done(priya, tomek, dae);
  });

  test("flair: offered by the community, put on a post by its author, and a person's own beside their name", async () => {
    const [priya, tomek] = await Promise.all([PRIYA, TOMEK].map((p) => as(p, `c/${id("frogposting")}`))) as [Page, Page];
    await so(tomek, `find(".space-items .label-pill", "discussion") !== undefined && find(".space-items .byline", "tree frog enthusiast") !== undefined`);
    await write(tomek, "which is it", "a question of flair");
    await on(tomek, `post("a question of flair")`, ".labels-open");
    await on(tomek, `post("a question of flair")`, ".label-choice", "PSA");
    await so(priya, `find(".space-items .label-pill", "PSA") !== undefined && post("a question of flair")?.querySelector(".label-pill")?.textContent.includes("PSA") === true`);
    expect(await priya.evaluate(`post("a question of flair").querySelector(".labels-open")`)).toBe(null);

    await press(tomek, ".space-profile-open", "Edit your user flair");
    await type(tomek, ".space-profile [data-field=flair] input", "toad in training");
    await press(tomek, ".space-profile button[type=submit], .space-profile .primary, .space-profile .close");
    await so(tomek, `post("a question of flair").querySelector(".byline").textContent.includes("toad in training")`);
    // Whoever comes by sees it.
    await priya.reload();
    await so(priya, `post("a question of flair")?.querySelector(".byline").textContent.includes("toad in training") === true`);
    await done(priya, tomek);
  });

  test("a crosspost has a title of its own and shows what it's of", async () => {
    const [priya, tomek] = await Promise.all([as(PRIYA), as(TOMEK)]);
    const at = await community(priya, "ponds", [tomek]);
    await go(tomek, `c/${id("frogposting")}`);
    await on(tomek, `post("post your frog drawings")`, "button", "Crosspost");
    await type(tomek, ".share-to-title input", "look at these");
    await press(tomek, ".share-to-place input, .share-to-place label", "ponds");
    await press(tomek, ".share-to-send");
    await so(tomek, `find(".share-to-done", "ponds") !== undefined`);
    await go(priya, `c/${at}`);
    await so(priya, `titles().join() === "look at these" && find(".quoted, .quote", "post your frog drawings") !== undefined`);
    await done(priya, tomek);
  });

  test("a visitor reads an open community and does nothing there; a closed one isn't shown to them", async () => {
    const priya = await as(PRIYA);
    const open = await community(priya, "open pond", []);
    const thing = await act(priya, "say", { place: open, name: "all welcome", text: "to read this" });
    await act(priya, "say", { place: thing, text: "said under it", reply_to: thing });
    const visitor = await as(null, `c/${open}`);
    await so(visitor, `titles().join() === "all welcome" && space().querySelector(".composer-expand") === null`);
    expect(await visitor.evaluate(`[".composer-expand", ".space-profile-open", ".community-mod", ".labels-open", ".edit-open"].filter((x) => space().querySelector(x) !== null)`)).toEqual([]);
    await go(visitor, `c/${open}/${thing}`);
    await so(visitor, `comment("said under it") !== undefined`);
    await act(priya, "say", { place: thing, text: "and this just now", reply_to: thing });
    await so(visitor, `comment("and this just now") !== undefined`);
    const [closed, home] = await Promise.all([as(null, `c/${id("frogposting")}`), as(null)]);
    await so(closed, `document.body.innerText.includes("This space isn't shared with you.")`);
    await so(home, `document.body.innerText.includes("Sign in to see this page.")`);
    await done(priya, visitor, closed, home);
  });

  test("somebody who isn't in an open community joins it, and one in no community is told there's nothing", async () => {
    const [priya, gloria] = await Promise.all([as(PRIYA), as(GLORIA)]);
    await so(gloria, `document.body.innerText.includes("nothing here yet")`);
    const at = await community(priya, "newcomers", []);
    await go(gloria, `c/${at}`);
    await so(gloria, `space()?.querySelector(".community-join")?.disabled === false && space().querySelector(".composer-expand") === null`);
    await press(gloria, ".community-join");
    await so(gloria, `space().querySelector(".community-join").textContent === "Joined"`);
    await write(gloria, "hello all", "i'm new");
    await go(priya, `c/${at}`);
    await so(priya, `titles().join() === "hello all"`);
    await done(priya, gloria);
  });

  test("a poll asks what the title says, and one post is followed on its own", async () => {
    const [priya, tomek] = await Promise.all([as(PRIYA), as(TOMEK)]);
    const at = await community(priya, "choices", [tomek]);
    await go(priya, `c/${at}`);
    await press(priya, ".composer-expand", "Create post");
    await press(priya, ".composer-part", "Poll");
    await type(priya, ".space-lead .composer-title", "tea or not");
    await so(priya, `all(".poll-answer-input").length === 2`);
    for (const [i, text] of ["tea", "not"].entries()) {
      await priya.evaluate(`all(".poll-answer-input")[${String(i)}].focus()`);
      await priya.keyboard.type(text);
    }
    await submit(priya, ".space-lead .composer");
    await go(tomek, `c/${at}`);
    await so(tomek, `titles().join() === "tea or not" && find(".poll", "tea") !== undefined`);
    await tomek.evaluate(`find(".poll-choose", "tea").click()`);
    await press(tomek, ".poll-vote");
    await so(tomek, `find(".poll", "1 total vote") !== undefined`);
    await so(priya, `find(".poll", "1 total vote") !== undefined`);
    await tomek.evaluate(`space().querySelector(".heading a").click()`);
    await press(tomek, ".item-follow .notify-settings-open");
    await so(tomek, `find(".item-follow .notify-level", "Follow: every comment") !== undefined`);
    await done(priya, tomek);
  });

  test("a link in a post has a card of the page it leads to", async () => {
    const priya = await as(PRIYA);
    const at = await community(priya, "links", []);
    await act(priya, "say", { place: at, name: "a deep one", text: "read http://127.0.0.1:9/pond and not http://127.0.0.1:9/nothing" });
    await act(priya, "say", { place: at, name: "not a page", text: "see http://127.0.0.1:9/nothing" });
    await priya.setBypassServiceWorker(true);
    const asked: string[] = [];
    await priya.setRequestInterception(true);
    priya.on("request", (r) => {
      const { pathname, searchParams } = new URL(r.url());
      if (pathname !== "/preview") return void r.continue();
      const url = searchParams.get("url") ?? "";
      asked.push(url);
      const page = PAGES[url];
      void r.respond(page === undefined ? { status: 422, body: "that isn't a page" } : { contentType: "application/json", body: JSON.stringify({ url, ...page }) });
    });
    await go(priya, `c/${at}`);
    await so(priya, `all(".link-preview").length === 1 && find(".link-preview", "The deep end").textContent.includes("How deep a pond has to be.")`);
    expect(await priya.evaluate(`(({ href, target, rel }) => [href, target, rel])(space().querySelector(".link-preview"))`)).toEqual(["http://127.0.0.1:9/pond", "_blank", "noopener noreferrer nofollow"]);
    expect(asked.toSorted()).toEqual(["http://127.0.0.1:9/nothing", "http://127.0.0.1:9/pond"]);
    await done(priya);
  });

  test("a list and a game inside a post go by their own rules", async () => {
    const psql = async (user: string | null, ...args: string[]): Promise<string> => {
      const to = new URL(here.server.database);
      if (user !== null) to.username = user;
      const p = Bun.spawn(["psql", "-XqAtd", to.href, "-v", "ON_ERROR_STOP=1", ...args], { stdout: "pipe", stderr: "pipe" });
      if ((await p.exited) !== 0) throw new Error(await new Response(p.stderr).text());
      return (await new Response(p.stdout).text()).trim();
    };
    const maker = await psql(null, "-c", `select add_maker((select id from thing where key = '${person("priya")}'), 'board')::text`);
    // Without its last lines a client isn't told who plays, nor, for the first, of the game at all: see the comments where they are.
    await psql(null, "-c", ROWS);
    await psql(maker, "-f", join(import.meta.dir, "../../db/examples/board.sql"), "-c", "select holds_thing('board.game', 'x'), holds_thing('board.game', 'o')");

    const [priya, tomek, dae] = await Promise.all([as(PRIYA), as(TOMEK), as(DAE)]);
    const at = await community(priya, "games", [tomek, dae]);
    const songs = await act(priya, "create_list", { name: "songs for later" });
    await act(priya, "allow", { thing: songs, act: "add", stand: "self", who: person("tomek") });
    await act(priya, "allow", { thing: songs, act: "enter", stand: "member", who: at });
    await act(priya, "say", { place: songs, name: "a slow one" });
    const secret = await act(priya, "create_list", { name: "nobody's business" });
    const list = await act(priya, "say", { place: at, name: "a list", text: "add to it" });
    for (const target of [songs, secret, id("frogposting")]) await act(priya, "refer_to", { thing: list, target, how: "embed" });
    const game = await act(priya, "say", { place: at, name: "a game", text: "who's in" });
    const board = (await priya.evaluate(`world.act("board.start", { place: ${JSON.stringify(game)} }).done.then((o) => { if (!o.ok) throw new Error(o.why); return o.thing ?? o.answer; })`)) as Key;
    await act(priya, "refer_to", { thing: game, target: board, how: "embed" });
    await Promise.all([priya, tomek, dae].map((p) => go(p, `c/${at}`)));

    await so(priya, `all(".embed").length === 4 && find(".embed[data-embed=list]", "nobody's business") !== undefined`);
    await so(tomek, `find(".embed[data-embed=list]", "a slow one") !== undefined`);
    expect(await tomek.evaluate(`find(".embed", "nobody's business") === undefined`)).toBe(true);
    await so(tomek, `find(".embed[data-embed=other] a", "frogposting") !== undefined`);
    await type(tomek, ".embed-add input", "a loud one");
    await tomek.keyboard.press("Enter");
    await so(priya, `find(".embed[data-embed=list] li", "a loud one") !== undefined`);

    await press(priya, ".embed-actions button", "Play as ✕");
    await so(tomek, `find(".embed-actions button", "✕") === undefined`);
    await press(tomek, ".embed-actions button", "Play as ◯");
    await so(priya, `find(".embed-status", "Your turn.") !== undefined`);
    await so(dae, `find(".embed-status", "X to play.") !== undefined && find(".embed-actions button", "Play") === undefined && all(".cell").every((c) => c.disabled)`);
    const cell = (p: Page, n: number) => so(p, `find(".cell", "Cell ${String(n)}")?.disabled === false && (find(".cell", "Cell ${String(n)}").click(), true)`);
    await cell(priya, 1);
    await cell(tomek, 4);
    await cell(priya, 2);
    await cell(tomek, 5);
    await cell(priya, 3);
    for (const p of [priya, tomek, dae]) await so(p, `find(".embed-status", "X wins.") !== undefined && all(".cell[data-mark=x]").length === 3 && all(".cell[data-mark=o]").length === 2`);

    // Its own rules changing, wherever it's shown.
    await act(priya, "allow", { thing: songs, act: "add", stand: "self", who: person("tomek"), yes: false });
    await so(tomek, `space().querySelector(".embed-add") === null`);
    await done(priya, tomek, dae);
  });
});

/**
 * `rows_of` reads each kind's table under the name `x`, so of one with a column of that name (the
 * game's) it says only that column. Under another name it says all.
 */
const ROWS = `do $do$ begin execute replace(pg_get_functiondef('rows_of'::regproc), 'select x.thing, %L::text, to_jsonb(x) from %s x where x.thing', 'select its_row.thing, %L::text, to_jsonb(its_row) from %s its_row where its_row.thing'); end $do$`;
