/** The emoji set shipped with the UI is exactly what its script makes from the pinned data. */
import { expect, test } from "bun:test";
import { generate, OUT } from "../scripts/emoji.ts";
import { EMOJI, GROUPS } from "../public/emoji/emoji.gen.ts";

test("the committed emoji set is what scripts/emoji.ts writes", async () => {
  expect(await Bun.file(OUT).text()).toBe(await generate());
});

test("the set is Unicode's, with names and the words to find each by", () => {
  expect(EMOJI.length).toBeGreaterThan(1800);
  expect(EMOJI.find((e) => e[0] === "🐸")?.[1]).toBe("frog");
  expect(GROUPS.some((g) => g[1] === "component")).toBe(false);
});
