/** What a forum shows that others don't: a community's header, titles, crossposts; and link previews and embeds, which any site can. */
import { expect, test } from "bun:test";
import { calls, draw, fill, icon, press, submit, texts, who } from "./draw.ts";
import { createSignal } from "solid-js";
import type { Item, Row } from "../../client/index.ts";
import type { Game } from "../../ui/modules/embeds.tsx";

const { communityHeader, communityHeaderOptions } = await import("../../ui/modules/community-header.tsx");
const { heading } = await import("../../ui/modules/heading.tsx");
const { linkPreview, linkPreviewOptions, linksIn } = await import("../../ui/modules/link-preview.tsx");
const { embeds, embedsOptions } = await import("../../ui/modules/embeds.tsx");
const { moderatorsOptions, ModeratorsPage } = await import("../../ui/modules/moderators.tsx");
const { shareTo, shareToOptions } = await import("../../ui/modules/share-to.tsx");

const made_at = "2026-11-01T00:00:00Z";
const item = (body: string, more: Partial<Item> = {}): Item => ({ author: "dae", made_at, is: { said: { body } }, ...more });
const row = (body: string, more: Partial<Item> = {}): Row => ({ thing: "m", pos: 1, item: item(body, more) });

test("a community's header offers what the viewer may do there, and joining only where it can be done", async () => {
  const joining = calls();
  const header = (join: boolean, runs: boolean) => draw(() => communityHeader(communityHeaderOptions.decode({}), {
    community: () => ({ id: "c", name: "frogs", icon: null, banner: null }), joined: () => false, join: () => (join ? () => joining.run() : null),
    settings: () => (runs ? () => undefined : null), invite: () => (runs ? () => undefined : null), icon,
  }).draw());
  expect(texts(header(false, true), "button")).toEqual(["Mod tools", "Invite people", "Join"]);
  const open = header(true, false);
  expect(texts(open, "button")).toEqual(["Join"]);
  joining.answer({ ok: false, reason: "You can't come in." });
  await press(open, ".community-join");
  expect(open.textContent).toContain("You can't come in.");
  expect(header(false, false).querySelector<HTMLButtonElement>(".community-join")?.disabled).toBe(true);
});

test("a title leads to the post, except on its own page, and what's said under a post has none", () => {
  const titled = row("words", { is: { named: { name: "best frog" }, said: { body: "words" } } });
  const at = (focus: string | null, depth: number) => draw(() => heading({ focus: () => focus, linkTo: (id) => `/${id}` }).item(titled, depth));
  expect(at(null, 0).querySelector("a")?.getAttribute("href")).toBe("/m");
  expect([texts(at("m", 0), ".heading"), at("m", 0).querySelector("a")]).toEqual([["best frog"], null]);
  expect(at(null, 1).textContent).toBe("");
});

test("cards are for the links meant as links, as many as the site has, and only where there's something to show", () => {
  expect(linksIn("see http://a.test/x, and [this](http://b.test/y). `http://code.test` http://a.test/x\n```\nhttp://block.test\n```")).toEqual(["http://a.test/x", "http://b.test/y"]);
  const cards = (o: object, r: Row) => draw(() => linkPreview(linkPreviewOptions.decode(o as never), { preview: (url) => (url.includes("none") ? null : { site: new URL(url).hostname, title: url, description: "", picture: "/p" }) }).item(r));
  const two = row("http://a.test/1 http://b.test/2");
  expect(texts(cards({}, two), ".link-preview-title")).toEqual(["http://a.test/1"]);
  expect(texts(cards({ pick: "last" }, two), ".link-preview-title")).toEqual(["http://b.test/2"]);
  expect(texts(cards({ max: 5 }, two), ".link-preview-site")).toEqual(["a.test", "b.test"]);
  expect(cards({ layout: "compact" }, two).querySelector("img")).toBeNull();
  expect(cards({}, row("http://none.test/")).querySelector(".link-preview")).toBeNull();
  const pictured = row("http://a.test/1", { parts: [{ thing: "f", pos: 0, item: { author: "dae", made_at, is: { media: { type: "image/png", size: 3, arrived: 3 } } } }] });
  expect(cards({ withMedia: false }, pictured).querySelector(".link-preview")).toBeNull();
});

const embedded = (game: () => Game | null, me = "priya", may = true) => {
  const [sit, play, add] = [calls<[string, string]>(), calls<[string, number]>(), calls<[string, string]>()];
  const thing: Row = { thing: "g", pos: 0, item: { author: "dae", made_at, is: game() === null ? { list: {}, named: { name: "songs" } } : {} } };
  const [there, setThere] = createSignal<Row | undefined>(thing);
  const host = draw(() => embeds(embedsOptions.decode({}), {
    inside: () => ["g"], thing: () => there, mayPlay: () => () => may, mayAdd: () => () => may, game: () => game, sit: sit.run, play: play.run,
    entries: () => () => [row("the slow version", { is: { named: { name: "frog went a-courting" }, said: { body: "the slow version" } } })], add: add.run, address: () => () => null, me,
  }).item(row("a game")));
  return { host, sit, play, add, close: () => { setThere(undefined); } };
};

test("a game in a post says whose turn it is, and only they can move, where nobody has", async () => {
  const [game, set] = createSignal<Game | null>({ x: "priya", o: null, winner: null, moves: [] });
  const { host, play } = embedded(game);
  const open = () => [...host.querySelectorAll<HTMLButtonElement>(".cell")].filter((c) => !c.disabled).length;
  expect([texts(host, ".embed-status"), texts(host, ".embed-actions button"), open()]).toEqual([["Waiting for players."], [], 0]);
  set({ x: "priya", o: "dae", winner: null, moves: [] });
  expect([texts(host, ".embed-status"), open()]).toEqual([["Your turn."], 9]);
  await press(host, ".cell:nth-child(5)");
  expect(play.of).toEqual([["g", 4]]);
  set({ x: "priya", o: "dae", winner: null, moves: [4] });
  expect([texts(host, ".embed-status"), open(), host.querySelector(".cell:nth-child(5)")?.getAttribute("data-mark")]).toEqual([["O to play."], 0, "x"]);
  set({ x: "priya", o: "dae", winner: "nobody", moves: [4, 0, 1, 7, 6, 2, 3, 5, 8] });
  expect(texts(host, ".embed-status")).toEqual(["It's a draw."]);
  const seat = embedded(() => ({ x: "priya", o: null, winner: null, moves: [] }), "tomek");
  await press(seat.host, ".embed-actions button", "Play as ◯");
  expect(seat.sit.of).toEqual([["g", "o"]]);
  expect(embedded(() => ({ x: "priya", o: null, winner: null, moves: [] }), "tomek", false).host.querySelector(".embed-actions")).toBeNull();
});

test("a list in a post is added to by those who may, and says so when it's closed to the reader", async () => {
  const { host, add, close } = embedded(() => null);
  expect(texts(host, "li")).toEqual(["frog went a-courting the slow version"]);
  await fill(host, ".embed-add input", " toads ");
  await submit(host, ".embed-add");
  expect(add.of).toEqual([["g", "toads"]]);
  expect(embedded(() => null, "tomek", false).host.querySelector(".embed-add")).toBeNull();
  close();
  expect(host.querySelector("[data-embed]")).toBeNull();
  expect(host.textContent).not.toBe("");
});

test("a member is made a moderator with a press, which a refusal takes back; whoever made the space stays one", async () => {
  const set = calls<[string, boolean]>();
  const host = draw(() => <ModeratorsPage o={moderatorsOptions.decode({})} n={{ members: () => [who("priya"), who("tomek")], is: (p) => p === "priya", fixed: (p) => p === "priya", set: set.run }} />);
  const boxes = [...host.querySelectorAll<HTMLInputElement>("input")];
  expect(boxes.map((b) => [b.checked, b.disabled])).toEqual([[true, true], [false, false]]);
  set.answer({ ok: false, reason: "You can't change that." });
  await press(host, "tr:last-child input");
  expect(set.of).toEqual([["tomek", true]]);
  expect([boxes[1]?.checked, host.textContent.includes("You can't change that.")]).toEqual([false, true]);
});

test("a crosspost needs a title", async () => {
  const [crosspost, other] = [calls<[string, string, string]>(), calls<[string, string]>()];
  const host = draw(() => shareTo(shareToOptions.decode({ label: "Crosspost", crosspost: true }), {
    places: () => [{ id: "ponds", name: "ponds", picture: null, within: null }], sharing: () => "m", thing: () => () => row("a heron"), open: () => undefined, close: () => undefined, forward: other.run, say: other.run, crosspost: crosspost.run, icon,
  }).draw());
  await press(host, ".share-to-place input");
  expect(host.querySelector<HTMLButtonElement>(".share-to-send")?.disabled).toBe(true);
  await fill(host, ".share-to-title input", "look at this ");
  await submit(host, ".share-to-body");
  expect([crosspost.of, other.of]).toEqual([[["m", "ponds", "look at this"]], []]);
});
