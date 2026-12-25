/** Mentions as words in text: found, reaching somebody, suggested while writing, and drawn over the words. */
import { expect, test } from "bun:test";
import type { Item } from "../../client/index.ts";
import { mentionOf, mentions, mentionsIn, mentionsOptions, mentionSuggest, named, type RoleName } from "../../ui/modules/mentions.tsx";

const o = mentionsOptions.decode({});
const read = (text: string) => (from: number, to: number) => text.slice(from, to);
const role = (id: string, name: string, more: Partial<RoleName> = {}): RoleName => ({ id, name, color: null, mine: false, offered: true, ...more });
const roles = [role("r1", "Pier Crew", { mine: true, color: "#e8590c" }), role("r2", "Pier"), role("r3", "mods", { offered: false })];
const reading = { me: "me", myHandle: () => "pri.ya", roles: () => roles, everyone: () => "space" };
const item = (...to: string[]): Item => ({ author: "them", made_at: "2026-11-01T00:00:00Z", refers: to.map((t) => ({ how: "mention", to: t })) });
const writing = { people: (p: string) => Promise.resolve([{ handle: `${p}ek_ponds`, name: "tomek" }]), whose: (h: string) => Promise.resolve(h === "tomek" ? "t" : null), roles: () => roles, everyone: () => "space", mayCall: () => true };

test("mentions are words after @, not addresses, without a sentence's last dot; a role's whole name is one, the longest first", () => {
  expect(mentionsIn("hi @Pri.Ya and @tomek. mail me@x.org", []).map((m) => m.word)).toEqual(["pri.ya", "tomek"]);
  expect(mentionsIn("@pier crew, @Pier and @pierce", roles).map((m) => m.role?.id ?? m.word)).toEqual(["r1", "r2", "pierce"]);
});

test("an item reaches the viewer by name, by a role they have, or as everyone", () => {
  expect(mentionOf(o, reading, item("me"))).toBe("you");
  expect(mentionOf(o, reading, item("r1"))).toBe("role");
  expect(mentionOf(o, reading, item("space"))).toBe("everyone");
  expect(mentionOf(o, reading, item("r2", "t"))).toBeNull();
  expect(mentionOf(mentionsOptions.decode({ roles: false }), reading, item("r1"))).toBeNull();
});

test("mentions are drawn over the words, each saying whom it reaches, a role in its color", async () => {
  const text = "ok @pri.ya and @tomek, @pier crew @everyone";
  const drawn = await mentions(o, reading).text.ranges(0, text.length, { read: read(text), tree: null as never });
  expect(drawn.map((r) => [text.slice(r.from, r.to), r.attributes?.["data-mention"]])).toEqual([["@pri.ya", "you"], ["@tomek", "other"], ["@pier crew", "role"], ["@everyone", "everyone"]]);
  expect(drawn[2]?.attributes?.style).toContain("#e8590c");
});

test("what's said names each once, by key; nobody's handle, a role that may not be mentioned, and calling everyone without the right name nobody", async () => {
  expect(await named(o, writing, "@tomek @tomek @nobody @mods @pier @everyone")).toEqual({ mentions: ["t", "r2", "space"], here: false });
  expect(await named(o, writing, "@here")).toEqual({ mentions: [], here: true });
  expect(await named(o, { ...writing, mayCall: () => false }, "@here @everyone")).toEqual({ mentions: [], here: false });
});

test("after @, people, roles and the words for everyone are suggested, as far as the writer may use them; nothing elsewhere", async () => {
  const suggest = mentionSuggest(o, writing);
  const text = "hey @tom";
  const answer = await suggest(read(text), text.length, false);
  expect(answer?.from).toBe(4);
  expect(answer?.options.map((x) => x.label)).toEqual(["@tomek_ponds"]);
  const labels = async (n: typeof writing) => (await mentionSuggest(o, n)(read("@"), 1, false))?.options.map((x) => x.label);
  expect(await labels(writing)).toEqual(["@ek_ponds", "@Pier Crew", "@Pier", "@everyone", "@here"]);
  expect(await labels({ ...writing, mayCall: () => false })).toEqual(["@ek_ponds", "@Pier Crew", "@Pier"]);
  expect(await suggest(read("mail me@x"), 9, false)).toBeUndefined();
});
