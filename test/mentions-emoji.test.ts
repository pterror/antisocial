/** Mentions and emoji as words in text: found, suggested while writing, and drawn over the words. */
import { expect, test } from "bun:test";
import { mentioned, mentionOf, mentionSuggest, mentions, mentionsOptions } from "../public/space/modules/mentions.tsx";
import { customIn, emoji, emojiOptions, emojiSuggest } from "../public/space/modules/emoji.tsx";
import { findEmoji } from "../public/emoji/emoji.ts";
import type { Thing } from "../public/things.ts";

const message = (text: string): Thing => ({ id: "m", held: true, kind: "message", owner: { id: "them", name: "them" }, typed: { kind: "message", text, title: null, image: null, attachments: [], published: null, replyTo: null } });
const read = (text: string) => (from: number, to: number) => text.slice(from, to);
const o = mentionsOptions.decode({});

test("mentions are words after @, not addresses, without a sentence's last dot", () => {
  expect(mentioned("hi @Pri.Ya and @tomek. mail me@x.org")).toEqual(["pri.ya", "tomek"]);
});

test("an item reaches the viewer by handle, by a role they hold, or by a word for everyone", () => {
  const n = { myHandle: () => "pri.ya", myRoles: () => ["mod"] };
  expect(mentionOf(o, n, message("@pri.ya look"))).toBe("you");
  expect(mentionOf(o, n, message("@mod help"))).toBe("role");
  expect(mentionOf(o, n, message("@everyone dinner"))).toBe("everyone");
  expect(mentionOf(o, n, message("@tomek hi"))).toBeNull();
  expect(mentionOf(mentionsOptions.decode({ broadcast: [] }), n, message("@everyone"))).toBeNull();
});

test("mentions are drawn over the words, each saying whom it reaches", async () => {
  const text = "ok @pri.ya and @tomek";
  const drawn = await mentions(o, { myHandle: () => "pri.ya", myRoles: () => [] }).text.ranges(0, text.length, { read: read(text), tree: null as never });
  expect(drawn.map((r) => [text.slice(r.from, r.to), r.attributes?.["data-mention"]])).toEqual([["@pri.ya", "you"], ["@tomek", "other"]]);
});

test("after @, people, roles and the words for everyone are suggested; nothing elsewhere", async () => {
  const suggest = mentionSuggest(o, { people: (p) => Promise.resolve([{ handle: `${p}ek_ponds`, name: "tomek" }]), roles: () => ["mod", "artist"] });
  const text = "hey @tom";
  const answer = await suggest(read(text), text.length, false);
  expect(answer?.from).toBe(4);
  expect(answer?.options.map((x) => x.label)).toEqual(["@tomek_ponds"]);
  const all = await suggest(read("@"), 1, false);
  expect(all?.options.map((x) => x.label)).toEqual(["@ek_ponds", "@mod", "@artist", "@everyone", "@here"]);
  expect(await suggest(read("mail me@x"), 9, false)).toBeUndefined();
});

test("every Unicode emoji is found by name and shortcode, a space's own first", () => {
  const custom = [{ id: "e", name: "frog_dance", src: "/f.png" }];
  const found = findEmoji("frog", custom);
  expect(found.custom.map((e) => e.name)).toEqual(["frog_dance"]);
  expect(found.unicode.map((e) => e[0])).toContain("🐸");
  expect(findEmoji("thumbsup", []).unicode.map((e) => e[0])).toContain("👍");
});

test("after a colon and two letters, emoji are suggested and chosen in their place", async () => {
  const suggest = emojiSuggest(() => [{ id: "e", name: "frog_dance", src: "/f.png" }]);
  const answer = await suggest(read("so :frog"), 8, false);
  expect(answer?.from).toBe(3);
  expect(answer?.options[0]?.label).toBe(":frog_dance:");
  expect(answer?.options.some((x) => x.detail === "🐸" && x.label === ":frog:")).toBe(true);
  expect(await suggest(read("12:30"), 5, false)).toBeUndefined();
});

test("a space's own emoji are its items of kind emoji with a name and a picture, drawn as pictures over their names", async () => {
  const item = (id: string, name: string, image: boolean): Thing => ({ id, held: true, kind: "emoji", typed: { kind: "emoji", name, image: image ? { blob: "b", type: "image/png" } : null } });
  const custom = customIn([item("a", "frog_dance", true), item("b", "no_picture", false), item("c", "bad name", true)], (s, p) => `/blob/${s}/${p}`);
  expect(custom).toEqual([{ id: "a", name: "frog_dance", src: "/blob/a/image" }]);
  const made = emoji(emojiOptions.decode({}), { custom: () => custom, space: () => "s", act: () => Promise.resolve({ ok: true }), isOpen: () => false, close: () => undefined, icon: () => null });
  const text = "lol :frog_dance: :unknown:";
  const drawn = await made.text.ranges(0, text.length, { read: read(text), tree: null as never });
  expect(drawn.map((r) => text.slice(r.from, r.to))).toEqual([":frog_dance:"]);
  expect(drawn[0]?.attributes?.style).toContain("/blob/a/image");
});
