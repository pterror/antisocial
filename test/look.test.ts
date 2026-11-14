/**
 * The look editor's logic outside the browser: colour conversion and contrast, the kept history,
 * and theme settings read back from what they write.
 */
import { expect, test } from "bun:test";
import { apcaLc, formatColour, gamutOf, oklchToRgb, parseColour, rgbToOklch, wcagRatio } from "../public/style/colour.ts";
import { history, type Keep } from "../public/style/history.ts";
import { rulesOf } from "../public/style/model.ts";
import { declarationsOf, PRESETS, readBackdrop, readTheme, setAll, backdropCss, PATTERN_NAMES } from "../public/style/theme.ts";

const must = <T>(v: T | null): T => {
  if (v === null) throw new Error("expected a value");
  return v;
};

test("colours round-trip through OKLCH in every format", () => {
  for (const hex of ["#2f6fdb", "#000000", "#ffffff", "#ff0066", "#12345680"]) {
    const c = must(parseColour(hex));
    expect(formatColour(c, "hex")).toBe(hex);
    expect(formatColour(must(parseColour(formatColour(c, "rgb"))), "hex")).toBe(hex);
    expect(formatColour(must(parseColour(formatColour(c, "oklch"))), "hex")).toBe(hex);
  }
  expect(formatColour(must(parseColour("rgb(255, 0, 102)")), "hex")).toBe("#ff0066");
  expect(formatColour(must(parseColour("hsl(0 100% 50%)")), "hex")).toBe("#ff0000");
  const rgb = oklchToRgb(rgbToOklch({ r: 0.2, g: 0.4, b: 0.6 }));
  expect(rgb.g).toBeCloseTo(0.4, 5);
});

test("gamut: sRGB, P3 only, beyond both; out of sRGB is written as oklch", () => {
  expect(gamutOf(must(parseColour("#ff0000")))).toBe("srgb");
  const p3 = { l: 0.65, c: 0.27, h: 29, alpha: 1 };
  expect(gamutOf(p3)).toBe("p3");
  expect(gamutOf({ l: 0.5, c: 0.4, h: 150, alpha: 1 })).toBe("beyond");
  expect(formatColour(p3, "hex")).toStartWith("oklch(");
});

test("contrast: WCAG 2 and APCA against known values", () => {
  const black = must(parseColour("#000"));
  const white = must(parseColour("#fff"));
  expect(wcagRatio(black, white)).toBeCloseTo(21, 3);
  expect(wcagRatio(must(parseColour("#777")), white)).toBeCloseTo(4.48, 1);
  // SAPC-APCA 0.0.98G-4g: black on white is Lc 106.04, white on black −107.88.
  expect(apcaLc(black, white)).toBeCloseTo(106.04, 1);
  expect(apcaLc(white, black)).toBeCloseTo(-107.88, 1);
  // Half-transparent black over white is seen as mid grey.
  expect(wcagRatio({ ...black, alpha: 0.5 }, white)).toBeLessThan(5);
});

const memory = (): Keep & { items: Map<string, string> } => {
  const items = new Map<string, string>();
  return { items, getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
};

test("history: groups join, undo and redo, and it is all there again when reopened", () => {
  const keep = memory();
  const h = history(keep, "s", "a");
  h.change("ab", "drag");
  h.change("abc", "drag");
  h.close();
  h.change("abcd");
  h.undo();
  expect(h.get().present).toBe("abc");
  h.undo();
  expect(h.get().present).toBe("a");
  h.redo();
  const again = history(keep, "s", "a");
  expect(again.get().present).toBe("abc");
  again.redo();
  expect(again.get().present).toBe("abcd");
  again.undo();
  again.undo();
  expect(again.get().present).toBe("a");
});

test("history: a sheet published elsewhere since becomes a new step over the old draft", () => {
  const keep = memory();
  const h = history(keep, "s", "old");
  h.change("draft");
  const reopened = history(keep, "s", "theirs");
  expect(reopened.get().present).toBe("theirs");
  reopened.undo();
  expect(reopened.get().present).toBe("draft");
});

test("theme settings read back from what they write; presets too", () => {
  for (const p of PRESETS) {
    const text = setAll("", ":host", declarationsOf(p.settings));
    expect(readTheme(rulesOf(text), ":host")).toEqual(p.settings);
  }
  expect(setAll(":host {\n  --accent: red;\n}\n", ":host", declarationsOf({ accent: null }))).toBe("");
  for (const pattern of PATTERN_NAMES) {
    const b = { kind: "pattern" as const, pattern, ink: "color-mix(in oklch, var(--text) 10%, transparent)", size: 17 };
    expect(readBackdrop(backdropCss(b) ?? "")).toEqual(b);
  }
  expect(readBackdrop("linear-gradient(90deg, red, color-mix(in oklch, blue 20%, white))")).toEqual({ kind: "gradient", angle: 90, from: "red", to: "color-mix(in oklch, blue 20%, white)" });
});
