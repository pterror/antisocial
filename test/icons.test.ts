/** Icons by meaning: the person's set order with fallthrough, labels, and the generated glyphs kept current. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { decodeOrder, DEFAULT_ORDER, makeIcon } from "../public/icons/icons.tsx";
import type { Glyphs } from "../public/icons/glyph.ts";
import { generate, missingSources } from "../scripts/icons.ts";

const glyphs: Glyphs = {
  lucide: { reply: { box: "0 0 24 24", paint: "stroke", width: 2, parts: [["path", { d: "M1 1" }]] } },
  tabler: { reply: { box: "0 0 24 24", paint: "stroke", width: 2, parts: [["path", { d: "M2 2" }]] }, gif: { box: "0 0 24 24", paint: "stroke", width: 2, parts: [["path", { d: "M3 3" }]] } },
  material: { gif: { box: "0 -960 960 960", paint: "fill", parts: [["path", { d: "M4 4" }]] } },
};

const window = new Window({ url: "http://localhost/" });
// Bun has no DOM: icons are made in happy-dom's.
const scope = globalThis as unknown as Record<string, unknown>;
scope.document ??= window.document;

const el = (v: unknown): Element => {
  if (!(v instanceof window.Element)) throw new Error("not an element");
  return v as unknown as Element;
};
const attr = (v: unknown, name: string) => el(v).getAttribute(name);

test("an icon comes from the first set in the person's order that has it", () => {
  expect(attr(makeIcon(["lucide", "tabler"], glyphs)("reply"), "data-set")).toBe("lucide");
  expect(attr(makeIcon(["tabler", "lucide"], glyphs)("reply"), "data-set")).toBe("tabler");
  const gif = makeIcon(["lucide", "material", "tabler"], glyphs)("gif");
  expect(attr(gif, "data-set")).toBe("material");
  expect(attr(gif, "fill")).toBe("currentColor");
});

test("stroked glyphs paint their stroke with currentColor, and keep their shapes", () => {
  const svg = makeIcon(["lucide"], glyphs)("reply");
  expect(el(svg).localName).toBe("svg");
  expect(attr(svg, "stroke")).toBe("currentColor");
  expect(attr(svg, "fill")).toBe("none");
  expect([...el(svg).children].map((k) => [k.localName, k.getAttribute("d")])).toEqual([["path", "M1 1"]]);
});

test("a meaning no set in the order has is its label in hidden text, never a glyph", () => {
  const out = makeIcon(["lucide"], glyphs)("gif", "GIF");
  expect(el(out).localName).toBe("span");
  expect(attr(out, "class")).toContain("visually-hidden");
  expect(el(out).textContent).toBe("GIF");
});

test("a decorative icon is hidden; a labelled one is an image with its label", () => {
  const icon = makeIcon(["lucide"], glyphs);
  expect(attr(icon("reply"), "aria-hidden")).toBe("true");
  const labelled = icon("reply", "Reply");
  expect(attr(labelled, "role")).toBe("img");
  expect(attr(labelled, "aria-label")).toBe("Reply");
  expect(attr(labelled, "aria-hidden")).toBeNull();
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
