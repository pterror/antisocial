/** A space's own emoji: suggested while writing, drawn over the words, and managed. */
import { expect, test } from "bun:test";
import { calls, draw, icon, press, texts, who } from "./draw.ts";
import type { CustomEmoji } from "../../public/emoji/emoji.ts";

const { createSignal } = await import("solid-js");
const { findEmoji } = await import("../../public/emoji/emoji.ts");
const { emoji, emojiOptions, emojiSettings, emojiSuggest, nameFromFile, renameEmoji, uploadEmoji } = await import("../../ui/modules/emoji.tsx");

const read = (text: string) => (from: number, to: number) => text.slice(from, to);
const frog: CustomEmoji = { id: "e", name: "frog_dance", src: "/f.png" };

test("every Unicode emoji is found by name and shortcode, a space's own first", () => {
  const found = findEmoji("frog", [frog]);
  expect(found.custom.map((e) => e.name)).toEqual(["frog_dance"]);
  expect(found.unicode.map((e) => e[0])).toContain("🐸");
  expect(findEmoji("thumbsup", []).unicode.map((e) => e[0])).toContain("👍");
});

test("after a colon and two letters, emoji are suggested and chosen in their place", async () => {
  const suggest = emojiSuggest(() => [frog]);
  const answer = await suggest(read("so :frog"), 8, false);
  expect(answer?.from).toBe(3);
  expect(answer?.options[0]?.label).toBe(":frog_dance:");
  expect(answer?.options.some((x) => x.detail === "🐸" && x.label === ":frog:")).toBe(true);
  expect(await suggest(read("12:30"), 5, false)).toBeUndefined();
});

test("a space's own emoji are drawn as pictures over their names", async () => {
  const text = "lol :frog_dance: :unknown:";
  const drawn = await emoji({ custom: () => [frog] }).text.ranges(0, text.length, { read: read(text), tree: null as never });
  expect(drawn.map((r) => text.slice(r.from, r.to))).toEqual([":frog_dance:"]);
  expect(drawn[0]?.attributes?.style).toContain("/f.png");
});

test("the emoji page uploads a picture named from its file, renames, removes, and counts slots", async () => {
  expect(nameFromFile("Frog Dance!.png", [])).toBe("Frog_Dance");
  expect(nameFromFile("a.gif", [])).toBe("emojia");
  expect(nameFromFile("frog.png", ["frog", "frog_2"])).toBe("frog_3");
  const wave = { id: "e1", name: "frogwave", src: "/e1", by: { id: "pri", name: "priya" } };
  const [custom, setCustom] = createSignal<CustomEmoji[]>([wave]);
  const add = calls<[string, File]>();
  const rename = calls<[string, string]>();
  const remove = calls<[string]>();
  const n = { custom, add: add.run, rename: rename.run, remove: remove.run, who, icon };
  const o = emojiOptions.decode({ most: 2, maxBytes: 10 });
  const png = (bytes: string, name: string) => new File([bytes], name, { type: "image/png" });
  expect((await uploadEmoji(o, n, png("0123456789x", "big.png"))).ok).toBe(false);
  expect((await uploadEmoji(o, n, new File(["x"], "notes.txt", { type: "text/plain" }))).ok).toBe(false);
  expect(add.of.length).toBe(0);
  expect((await uploadEmoji(o, n, png("png", "heron wave.png"))).ok).toBe(true);
  expect(add.of[0]?.[0]).toBe("heron_wave");
  expect((await renameEmoji(n, wave, "frogwave")).ok).toBe(true);
  expect((await renameEmoji(n, wave, "no spaces")).ok).toBe(false);
  expect(rename.of).toEqual([]);
  expect((await renameEmoji(n, wave, ":frog_wave:")).ok).toBe(true);
  expect(rename.of).toEqual([["e1", "frog_wave"]]);
  const host = draw(emojiSettings(o, n));
  expect(texts(host, ".emoji-slots")[0]).toContain("1 slots available");
  await press(host, ".emoji-remove");
  expect(remove.of).toEqual([["e1"]]);
  setCustom([...custom(), { ...wave, id: "e2", name: "heron_wave" }]);
  expect(host.querySelector<HTMLButtonElement>(".emoji-upload")?.disabled).toBe(true);
  expect((await uploadEmoji(o, n, png("png", "third.png"))).ok).toBe(false);
});
