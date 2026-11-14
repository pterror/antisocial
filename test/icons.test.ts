/** Icons by meaning: the person's set order with fallthrough, labels, and the generated glyphs kept current. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { JSX } from "preact";
import { decodeOrder, DEFAULT_ORDER, makeIcon } from "../public/icons/icons.tsx";
import type { Glyphs } from "../public/icons/glyph.ts";
import { generate, missingSources } from "../scripts/icons.ts";

const glyphs: Glyphs = {
  lucide: { reply: { box: "0 0 24 24", paint: "stroke", width: 2, parts: [["path", { d: "M1 1" }]] } },
  tabler: { reply: { box: "0 0 24 24", paint: "stroke", width: 2, parts: [["path", { d: "M2 2" }]] }, gif: { box: "0 0 24 24", paint: "stroke", width: 2, parts: [["path", { d: "M3 3" }]] } },
  material: { gif: { box: "0 -960 960 960", paint: "fill", parts: [["path", { d: "M4 4" }]] } },
};

const attrs = (el: JSX.Element) => el.props as Record<string, unknown>;

test("an icon comes from the first set in the person's order that has it", () => {
  expect(attrs(makeIcon(["lucide", "tabler"], glyphs)("reply"))["data-set"]).toBe("lucide");
  expect(attrs(makeIcon(["tabler", "lucide"], glyphs)("reply"))["data-set"]).toBe("tabler");
  const gif = makeIcon(["lucide", "material", "tabler"], glyphs)("gif");
  expect(attrs(gif)["data-set"]).toBe("material");
  expect(attrs(gif).fill).toBe("currentColor");
});

test("stroked glyphs paint their stroke with currentColor, and keep their shapes", () => {
  const svg = makeIcon(["lucide"], glyphs)("reply");
  expect(svg.type).toBe("svg");
  expect(attrs(svg).stroke).toBe("currentColor");
  expect(attrs(svg).fill).toBe("none");
  const kids = [attrs(svg).children as JSX.Element | JSX.Element[]].flat();
  expect(kids.map((k) => [k.type, attrs(k).d])).toEqual([["path", "M1 1"]]);
});

test("a meaning no set in the order has is its label in hidden text, never a glyph", () => {
  const out = makeIcon(["lucide"], glyphs)("gif", "GIF");
  expect(out.type).toBe("span");
  expect(String(attrs(out).class)).toContain("visually-hidden");
  expect(attrs(out).children).toBe("GIF");
});

test("a decorative icon is hidden; a labelled one is an image with its label", () => {
  const icon = makeIcon(["lucide"], glyphs);
  expect(attrs(icon("reply"))["aria-hidden"]).toBe("true");
  const labelled = attrs(icon("reply", "Reply"));
  expect(labelled.role).toBe("img");
  expect(labelled["aria-label"]).toBe("Reply");
  expect(labelled["aria-hidden"]).toBeUndefined();
});

test("a stored order keeps known sets once; none is the default", () => {
  expect(decodeOrder(["phosphor", "nope", "phosphor", "remix"])).toEqual(["phosphor", "remix"]);
  expect(decodeOrder(null)).toEqual([...DEFAULT_ORDER]);
  expect(decodeOrder([])).toEqual([...DEFAULT_ORDER]);
});

test("every mapped glyph exists in its pinned package", () => {
  expect(missingSources()).toEqual([]);
});

test("the committed glyphs are what the build step writes from the icons the UI names", () => {
  expect(readFileSync(new URL("../public/icons/glyphs.gen.ts", import.meta.url), "utf8")).toBe(generate());
});
