/**
 * Reduced motion reaches every animation and transition because each one takes its duration from
 * a motion token, and every token is scaled by `--motion-allowed`, which the person's setting and
 * the system's set. A duration written as a literal would keep moving with motion reduced.
 */
import { expect, test } from "bun:test";

const sheets = ["public/chrome.css", "public/space.css"];
const TOKEN = /var\(--(motion-|duration\b|tab-anim\b)/;
const TIME = /(?<![\w-])(\d*\.?\d+)(ms|s)\b/;

/** Splits a value at its top-level commas. */
function items(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let at = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      out.push(value.slice(at, i));
      at = i + 1;
    }
  }
  out.push(value.slice(at));
  return out.map((s) => s.trim());
}

/** Every animation and transition whose duration isn't a motion token or zero, as `file: item`. */
async function literal(): Promise<string[]> {
  const found: string[] = [];
  for (const file of sheets) {
    const css = (await Bun.file(file).text()).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/(?<![\w-])(animation|transition)(-duration)?\s*:\s*([^;}]+)/g)) {
      for (const item of items(m[3] ?? "")) {
        if (item === "none" || TOKEN.test(item)) continue;
        // A story's bar is how long it has left, timed by the viewer's own clock: the time is the content, not motion.
        if (item.startsWith("story-fill var(--story-ms")) continue;
        const t = TIME.exec(item);
        if (t !== null && Number(t[1]) === 0) continue;
        found.push(`${file}: ${item}`);
      }
    }
  }
  return found;
}

test("every animation and transition takes its duration from a motion token", async () => {
  expect(await literal()).toEqual([]);
});

test("every duration token is scaled by the one switch the setting and the system set", async () => {
  const css = (await Bun.file("public/chrome.css").text()).replace(/\/\*[\s\S]*?\*\//g, "");
  const tokens = [...css.matchAll(/(--motion-[\w-]*duration|--motion-(?:instant|quick|base|slow|page|loop)|--duration)\s*:\s*([^;]+);/g)];
  expect(tokens.length).toBeGreaterThan(8);
  for (const [, name, value] of tokens) expect(`${name ?? ""}: ${value ?? ""}`).toContain("var(--motion-allowed");
  expect(css).toMatch(/:root\[data-motion="reduced"\]\s*{\s*--motion-allowed:\s*0;/);
  expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*{\s*:root:not\(\[data-motion="full"\]\)\s*{\s*--motion-allowed:\s*0;/);
});
