/** What a site of posts is made of, drawn against fakes of what each module needs: replies, reposts, bookmarks, lists, profiles, trends. */
import { expect, test } from "bun:test";
import type { Row } from "../../client/index.ts";
import type { Discussion } from "../../ui/modules/thread.tsx";
import type { List } from "../../ui/parts/lists.ts";
import { calls, draw, fill, icon, one, press, settled, submit, texts, who } from "./draw.ts";

const { createSignal } = await import("solid-js");
const { thread, threadOptions } = await import("../../ui/modules/thread.tsx");
const { repost, repostOptions } = await import("../../ui/modules/repost.tsx");
const { includedBy, includedByOptions } = await import("../../ui/modules/included-by.tsx");
const { saved, savedOptions } = await import("../../ui/modules/saved.tsx");
const { lists, listsOptions } = await import("../../ui/modules/lists.tsx");
const { profile, profileOptions } = await import("../../ui/modules/profile.tsx");
const { profileOf } = await import("../../ui/parts/profiles.ts");
const { siteNav, siteNavOptions } = await import("../../ui/modules/site-nav.tsx");
const { notifyFrom, notifyFromOptions } = await import("../../ui/modules/notify-from.tsx");
const { trending } = await import("../../ui/parts/topics.ts");
const { EXPECTED_LISTS } = await import("../../client/expected-lists.ts");

const post = (thing: string, counts: Record<string, number> = {}, more: Partial<Row> = {}): Row => ({ thing, pos: 0, item: { author: "priya", made_at: "2026-01-01T00:00:00Z", is: { said: { body: thing } }, counts }, ...more });
const editor = {} as Parameters<typeof repost>[1]["editor"];

test("replies are counted where a post is in a list, and drawn under it, one in another, where it's opened", () => {
  const o = threadOptions.decode({ depth: 2, reply: false });
  const [open, setOpen] = createSignal(false);
  const under: Record<string, Row[]> = { a: [post("b", { "refers reply": 1 })], b: [post("c")] };
  const list = { rows: () => [], ids: () => [], row: () => undefined, ready: () => true, current: () => true, refused: () => null, older: () => undefined, whole: () => true };
  const talk: Discussion = { all: list, to: (id) => under[id] ?? [], reply: calls<[string, string]>().run };
  const made = thread(o, {
    discussion: () => (open() ? talk : null), linkTo: (id) => `https://x.example/${id}`, open: null, editor, suggest: [], icon,
    drawItem: (row, depth) => <article data-depth={depth} data-id={row.thing}>{made.item(row, depth)}</article>,
  });
  const host = draw(() => made.item(post("a", { "refers reply": 1 }), 0));
  expect(texts(host, ".thread-count")).toEqual(["1"]);
  expect(one<HTMLAnchorElement>(host, ".thread-link").href).toBe("https://x.example/a");
  setOpen(true);
  expect([...host.querySelectorAll<HTMLElement>("article")].map((x) => [x.dataset.id, x.dataset.depth])).toEqual([["b", "1"], ["c", "2"]]);
  // Past the deepest, replies are only counted.
  expect(one(host, "article[data-id=c]").querySelector(".thread-link")).not.toBeNull();
});

test("a repost is made and undone from the menu, says why it failed, and counts quotes too", async () => {
  const act = calls<[Row, boolean]>({ ok: false, reason: "Not from here." });
  const [on, setOn] = createSignal(false);
  const a = post("a", { repost: 1, "refers quote": 1 });
  const host = draw(() => repost(repostOptions.decode({}), { on, repost: act.run, quote: calls<[Row, string]>().run, editor, suggest: [], icon }).item(a));
  expect(texts(host, ".repost-count")).toEqual(["2"]);
  await press(host, ".repost-open");
  await press(host, ".repost-menu button", "Repost");
  expect(texts(host, "[data-failed]")).toEqual(["Not from here."]);
  setOn(true);
  act.answer({ ok: true });
  await press(host, ".repost-open");
  await press(host, ".repost-menu button", "Undo repost");
  expect(act.of.map(([r, yes]) => [r.thing, yes])).toEqual([["a", true], ["a", false]]);
  expect(host.querySelector("[data-failed]")).toBeNull();
});

test("who passed a post on is said over it in a list, and not where it's drawn inside another", () => {
  const made = includedBy(includedByOptions.decode({ verb: "reposted" }), { by: (r) => r.actor ?? null, who, person: () => undefined, icon });
  expect(texts(draw(() => made.item(post("a", {}, { actor: "tomek" }), 0)), ".included-by")).toEqual(["tomek reposted"]);
  expect(draw(() => made.item(post("a", {}, { actor: "tomek" }), 1)).querySelector(".included-by")).toBeNull();
});

test("a bookmark says why it couldn't be kept", async () => {
  const host = draw(() => saved(savedOptions.decode({}), { has: () => false, save: calls<[Row, boolean]>({ ok: false, reason: "It's gone." }).run, icon }).item(post("a"), 0));
  await press(host, ".saved-toggle");
  expect(texts(host, "[data-failed]")).toEqual(["It's gone."]);
});

test("a list is made with a name, private if it's to be, and gone to", async () => {
  const make = calls<[{ name: string; about: string; open: boolean }]>();
  const [mine, setMine] = createSignal<List[]>([]);
  const went: string[] = [];
  const host = draw(() => lists(listsOptions.decode({}), {
    mine, ready: () => true, shown: () => null, adding: () => null, close: () => undefined, put: calls<[string, string, boolean]>().run,
    make: async (l) => { await make.run(l); return { ok: true, list: "l1" }; }, linkTo: (id) => `/lists/${id}`, go: (url) => { went.push(url); }, icon,
  }).draw());
  expect(host.querySelector(".lists-empty")).not.toBeNull();
  await press(host, ".lists-new");
  await fill(host, ".lists-make input[type=text]", " tea people ");
  one<HTMLInputElement>(host, ".lists-make input[type=checkbox]").click();
  await submit(host, ".lists-make-form");
  expect(make.of).toEqual([[{ name: "tea people", about: "", open: false }]]);
  expect(went).toEqual(["/lists/l1"]);
  setMine([{ list: "l1", name: "tea people", about: null, style: "people", since: "2026-01-01T00:00:00Z", open: false, things: 2, has: false }]);
  await settled();
  expect(texts(host, ".lists-count")).toEqual(["2 Members"]);
  expect(host.querySelector("[data-icon=lock]")).not.toBeNull();
});

test("a profile offers editing to its owner and following to others, and says when there are more posts than it counted", () => {
  const p = (id: string) => profileOf({ key: id, handle: "dae", name: "dae", about: "herons", pictures: [], details: [], both_in: [], both_know: [], open: true, private: false, i_follow: false, follows_me: false, followers: 3, following: 1 });
  const drawn = (id: string) => draw(() => profile(profileOptions.decode({}), { me: () => "me", profile: () => p(id), joined: () => null, posts: () => ({ n: 50, more: true }), follow: () => <button class="follow-me" />, tab: { get: () => null, set: () => undefined }, edit: () => undefined, back: () => null, icon }).draw());
  expect([drawn("me").querySelector(".profile-edit") !== null, drawn("me").querySelector(".follow-me") !== null]).toEqual([true, false]);
  const other = drawn("dae");
  expect([other.querySelector(".profile-edit") !== null, other.querySelector(".follow-me") !== null]).toEqual([false, true]);
  expect(texts(other, ".profile-bar-count")).toEqual(["50+ posts"]);
  expect(texts(other, ".profile-count")).toEqual(["1 Following", "3 Followers"]);
});

test("a site's navigation marks the page shown and counts what's new", () => {
  const host = draw(() => siteNav(siteNavOptions.decode({ items: ["home", "notifications"] }), { linkTo: (name) => `https://x.example/${name}`, current: () => "home", act: null, logo: () => null, badge: (name) => (name === "notifications" ? 3 : 0), icon, setting: () => ({ get: () => undefined, set: calls<[unknown]>().run }) }).draw());
  expect(texts(host, "[aria-current=page]")).toEqual(["Home"]);
  expect(host.textContent).toContain("3");
});

test("whom notices come from isn't shown as chosen until it's known, and choosing says so", async () => {
  const [from, setFrom] = createSignal<"everyone" | "followed" | undefined>();
  const choose = calls<[string, string]>();
  const o = notifyFromOptions.decode({ rows: [{ label: "All", why: "*", choices: [{ label: "Everyone", from: "everyone" }, { label: "Followed", from: "followed" }] }] });
  const host = draw(() => notifyFrom(o, { from, choose: choose.run }).draw());
  expect(host.querySelectorAll("input:checked").length).toBe(0);
  setFrom("everyone");
  expect(one<HTMLInputElement>(host, "input[value=everyone]").checked).toBe(true);
  one<HTMLInputElement>(host, "input[value=followed]").click();
  await settled();
  expect(choose.of).toEqual([["*", "followed"]]);
});

test("what's trending is what more than one person wrote, a phrase in place of its words, and any tag", () => {
  const said = (by: string, text: string) => ({ by, text });
  expect(trending([said("a", "the reservoir walk was lovely"), said("b", "who's in for another reservoir walk"), said("a", "newts newts newts"), said("a", "#pondwatch at dawn")]))
    .toEqual([{ term: "reservoir walk", posts: 2 }, { term: "#pondwatch", posts: 1 }]);
});

test("reposting is expected to count and to be one's own mark; keeping on a list only the latter", () => {
  const around = { me: "me", at: 0, nth: 0, item: () => undefined, newest: () => 0 } as unknown as Parameters<NonNullable<(typeof EXPECTED_LISTS)["put"]>>[1];
  const after = (place: string) => {
    let item = post("a", { repost: 1 }).item;
    for (const e of EXPECTED_LISTS.put?.({ thing: "a", place, shares: false }, around) ?? []) if ("alter" in e && item !== undefined) item = e.alter(item);
    return [item?.counts?.repost, item?.mine?.map((m) => m.place)];
  };
  expect(after("me")).toEqual([2, ["me"]]);
  expect(after("list")).toEqual([1, ["list"]]);
});
