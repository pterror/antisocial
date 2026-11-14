/**
 * The theme level: a few settings, each one or two declarations in the sheet's token rule, read
 * back from the text so the source stays the one truth. The base styles derive every other token
 * from these (see the token blocks in `public/chrome.css` and `public/space.css`).
 *
 * Fonts are system stacks only, since the owner CSS policy allows no `@font-face`; the stacks are
 * after Modern Font Stacks (https://modernfontstacks.com). Backgrounds are gradients only, since
 * the policy allows no URL or image.
 */
import { declared, sameSelector, setDeclaration, removeDeclaration, rulesOf, type Rule } from "./model.ts";

export type Scheme = "light" | "dark" | "auto";

export const SCHEMES: readonly { key: Scheme; label: string; css: string }[] = [
  { key: "light", label: "Light", css: "light" },
  { key: "dark", label: "Dark", css: "dark" },
  { key: "auto", label: "Follow device", css: "light dark" },
];

export const DENSITIES: readonly { key: number; label: string }[] = [
  { key: 0.7, label: "Compact" },
  { key: 1, label: "Cosy" },
  { key: 1.35, label: "Roomy" },
];

export const MOTIONS: readonly { key: number; label: string }[] = [
  { key: 0, label: "None" },
  { key: 0.5, label: "Subtle" },
  { key: 1, label: "Normal" },
  { key: 1.8, label: "Lively" },
];

export interface FontPair {
  key: string;
  label: string;
  heading: string;
  body: string;
}

const SYSTEM = `system-ui, -apple-system, "Segoe UI", sans-serif`;
const HUMANIST = `Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif`;
const GEOMETRIC = `Avenir, Montserrat, Corbel, "URW Gothic", source-sans-pro, sans-serif`;
const TRANSITIONAL = `Charter, "Bitstream Charter", "Sitka Text", Cambria, serif`;
const OLD_STYLE = `"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif`;
const DIDONE = `Didot, "Bodoni MT", "Noto Serif Display", "URW Palladio L", P052, Sylfaen, serif`;
const SLAB = `Rockwell, "Rockwell Nova", "Roboto Slab", "DejaVu Serif", "Sitka Small", serif`;
const ROUNDED = `ui-rounded, "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT", Calibri, source-sans-pro, sans-serif`;
const MONO = `ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace`;

export const FONT_PAIRS: readonly FontPair[] = [
  { key: "system", label: "System", heading: SYSTEM, body: SYSTEM },
  { key: "humanist", label: "Humanist", heading: HUMANIST, body: HUMANIST },
  { key: "geometric", label: "Geometric", heading: GEOMETRIC, body: SYSTEM },
  { key: "editorial", label: "Editorial", heading: TRANSITIONAL, body: SYSTEM },
  { key: "bookish", label: "Bookish", heading: OLD_STYLE, body: OLD_STYLE },
  { key: "fashion", label: "Fashion", heading: DIDONE, body: HUMANIST },
  { key: "slab", label: "Slab", heading: SLAB, body: HUMANIST },
  { key: "rounded", label: "Rounded", heading: ROUNDED, body: ROUNDED },
  { key: "code", label: "Code", heading: MONO, body: MONO },
];

export type PatternName = "dots" | "grid" | "stripes" | "checks";

/** Each pattern as a `background` value; `INK` and `S` (its size in px) are filled in. */
const PATTERNS: Record<PatternName, string> = {
  dots: "radial-gradient(circle, INK 1.5px, transparent 2px) 0 0 / Spx Spx, var(--bg)",
  grid: "linear-gradient(INK 1px, transparent 1px) 0 0 / Spx Spx, linear-gradient(90deg, INK 1px, transparent 1px) 0 0 / Spx Spx, var(--bg)",
  stripes: "repeating-linear-gradient(45deg, INK 0 2px, transparent 2px Spx), var(--bg)",
  checks: "repeating-conic-gradient(INK 0 25%, transparent 0 50%) 0 0 / Spx Spx, var(--bg)",
};
export const PATTERN_NAMES = Object.keys(PATTERNS) as PatternName[];

export const DEFAULT_INK = "color-mix(in oklch, var(--text) 10%, transparent)";

export type Backdrop =
  | { kind: "plain" }
  | { kind: "gradient"; from: string; to: string; angle: number }
  | { kind: "pattern"; pattern: PatternName; ink: string; size: number }
  | { kind: "custom"; css: string };

/** Splits at commas outside parentheses. */
function topLevel(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      out.push(s.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(s.slice(from).trim());
  return out;
}

export function backdropCss(b: Backdrop): string | null {
  switch (b.kind) {
    case "plain":
      return null;
    case "gradient":
      return `linear-gradient(${String(b.angle)}deg, ${b.from}, ${b.to})`;
    case "pattern":
      return PATTERNS[b.pattern].replace(/INK|Spx/g, (m) => (m === "INK" ? b.ink : `${String(b.size)}px`));
    case "custom":
      return b.css;
  }
}

export function readBackdrop(css: string | undefined): Backdrop {
  if (css === undefined || css.trim() === "" || css.trim() === "var(--bg)") return { kind: "plain" };
  const s = css.trim().replace(/\s+/g, " ");
  const g = /^linear-gradient\((-?\d+(?:\.\d+)?)deg,(.*)\)$/.exec(s);
  if (g?.[1] !== undefined && g[2] !== undefined) {
    const stops = topLevel(g[2]);
    const [from, to] = stops;
    if (stops.length === 2 && from !== undefined && to !== undefined) return { kind: "gradient", angle: Number(g[1]), from, to };
  }
  for (const name of PATTERN_NAMES) {
    const m = patternMatch(name, s);
    if (m !== null) return m;
  }
  return { kind: "custom", css: css.trim() };
}

/**
 * The pattern `s` was made as, if it was: the ink is what stands where the template's first INK is,
 * and the size is whichever of the text's px lengths makes exactly `s` again.
 */
function patternMatch(name: PatternName, s: string): Backdrop | null {
  const [head = "", tail = ""] = PATTERNS[name].split("INK");
  if (!s.startsWith(head)) return null;
  const end = s.indexOf(` ${tail.trimStart().split(" ")[0] ?? ""}`, head.length);
  if (end < 0) return null;
  const ink = s.slice(head.length, end);
  for (const px of s.match(/\d+(?:\.\d+)?px/g) ?? []) {
    const b: Backdrop = { kind: "pattern", pattern: name, ink, size: Number(px.slice(0, -2)) };
    if (backdropCss(b) === s) return b;
  }
  return null;
}

export interface ThemeSettings {
  accent: string | null;
  base: string | null;
  scheme: Scheme | null;
  density: number | null;
  /** px */
  radius: number | null;
  fonts: string | null;
  backdrop: Backdrop | null;
  motion: number | null;
}

export const UNSET: ThemeSettings = { accent: null, base: null, scheme: null, density: null, radius: null, fonts: null, backdrop: null, motion: null };

const norm = (s: string) => s.replace(/\s+/g, " ").replace(/'/g, '"').trim();

/** What the sheet's token rule says for each setting; null for not set. A font pair that matches none of the pairs reads as `custom`. */
export function readTheme(rules: Rule[], selector: string): ThemeSettings {
  const v = (p: string) => declared(rules, selector, p)?.value;
  const num = (p: string) => {
    const s = v(p);
    const n = s === undefined ? NaN : parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };
  const scheme = v("color-scheme");
  const font = v("--font");
  const heading = v("--font-heading");
  const pair = font === undefined ? null : (FONT_PAIRS.find((f) => norm(f.body) === norm(font) && (heading === undefined ? f.heading === f.body : norm(f.heading) === norm(heading)))?.key ?? "custom");
  const backdrop = v("--backdrop");
  return {
    accent: v("--accent") ?? null,
    base: v("--base") ?? null,
    scheme: scheme === undefined ? null : (SCHEMES.find((s) => norm(s.css) === norm(scheme))?.key ?? null),
    density: num("--density"),
    radius: num("--radius"),
    fonts: pair,
    backdrop: backdrop === undefined ? null : readBackdrop(backdrop),
    motion: num("--motion"),
  };
}

/** The declarations a setting is written as; null removes one. */
export function declarationsOf(s: Partial<ThemeSettings>): [string, string | null][] {
  const out: [string, string | null][] = [];
  if ("accent" in s) out.push(["--accent", s.accent ?? null]);
  if ("base" in s) out.push(["--base", s.base ?? null]);
  if ("scheme" in s) out.push(["color-scheme", s.scheme == null ? null : (SCHEMES.find((x) => x.key === s.scheme)?.css ?? null)]);
  if ("density" in s) out.push(["--density", s.density == null ? null : String(s.density)]);
  if ("radius" in s) out.push(["--radius", s.radius == null ? null : `${String(s.radius)}px`]);
  if ("fonts" in s) {
    const pair = FONT_PAIRS.find((f) => f.key === s.fonts);
    out.push(["--font", pair?.body ?? null], ["--font-heading", pair === undefined ? null : pair.heading === pair.body ? null : pair.heading]);
  }
  if ("backdrop" in s) out.push(["--backdrop", s.backdrop == null ? null : backdropCss(s.backdrop)]);
  if ("motion" in s) out.push(["--motion", s.motion == null ? null : String(s.motion)]);
  return out;
}

/** The text with each declaration set on `selector` (or removed, for null), in order. */
export function setAll(text: string, selector: string, decls: readonly (readonly [string, string | null])[]): string {
  let t = text;
  for (const [p, value] of decls) {
    const c = value === null ? removeDeclaration(t, selector, p) : setDeclaration(t, selector, p, value);
    if (c !== null) t = t.slice(0, c.from) + c.insert + t.slice(c.to);
  }
  const empty = rulesOf(t).find((r) => sameSelector(r.selector, selector) && t.slice(t.indexOf("{", r.from) + 1, r.close).trim() === "");
  if (empty !== undefined) t = (t.slice(0, empty.from) + t.slice(empty.to)).replace(/^\n+/, "").replace(/\n{3,}/g, "\n\n");
  return t;
}

export interface Preset {
  name: string;
  settings: ThemeSettings;
}

const preset = (name: string, s: Partial<ThemeSettings>): Preset => ({ name, settings: { ...UNSET, ...s } });

export const PRESETS: readonly Preset[] = [
  preset("Daylight", {}),
  preset("Night", { scheme: "dark", base: "oklch(0.6 0.03 260)", accent: "#8ab4ff" }),
  preset("Moss", { base: "oklch(0.62 0.05 125)", accent: "#4f7a3a", radius: 14, fonts: "bookish" }),
  preset("Ember", { scheme: "dark", base: "oklch(0.55 0.05 40)", accent: "#ff7a45", fonts: "slab", backdrop: { kind: "gradient", angle: 160, from: "var(--bg)", to: "color-mix(in oklch, var(--accent) 22%, var(--bg))" } }),
  preset("Ocean", { base: "oklch(0.65 0.05 230)", accent: "#0b7fab", fonts: "humanist", density: 1.35, backdrop: { kind: "gradient", angle: 180, from: "var(--bg)", to: "color-mix(in oklch, var(--accent) 18%, var(--bg))" } }),
  preset("Paper", { base: "oklch(0.7 0.035 80)", accent: "#b5462f", radius: 2, fonts: "editorial", motion: 0.5 }),
  preset("Terminal", { scheme: "dark", base: "oklch(0.5 0.04 150)", accent: "#3ddc84", radius: 0, fonts: "code", density: 0.7, motion: 0, backdrop: { kind: "pattern", pattern: "grid", ink: DEFAULT_INK, size: 24 } }),
  preset("Bubblegum", { base: "oklch(0.75 0.07 340)", accent: "#e0479e", radius: 20, fonts: "rounded", motion: 1.8, backdrop: { kind: "pattern", pattern: "dots", ink: "color-mix(in oklch, var(--accent) 25%, transparent)", size: 18 } }),
];

/** Inline custom properties that make a `[data-theme-scope]` element draw with a preset's tokens. */
export function previewVars(s: ThemeSettings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, v] of declarationsOf(s)) if (v !== null) out[p] = v;
  return out;
}
