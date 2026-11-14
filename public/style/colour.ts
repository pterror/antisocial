/**
 * Colour as the look editor works with it: OKLCH with alpha, read from and written to CSS text, with
 * the conversions the picker draws with, gamut checks and contrast. OKLab is Björn Ottosson's
 * (https://bottosson.github.io/posts/oklab/); WCAG 2's ratio is https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio;
 * APCA is SAPC-APCA 0.0.98G-4g (https://github.com/Myndex/SAPC-APCA).
 */

/** `l` 0–1, `c` 0–~0.4, `h` degrees 0–360, `alpha` 0–1. */
export interface Oklch {
  l: number;
  c: number;
  h: number;
  alpha: number;
}

/** sRGB channels 0–1, gamma-encoded, possibly outside 0–1 for colours sRGB can't show. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsv {
  /** Degrees. */
  h: number;
  s: number;
  v: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const toLinear = (c: number) => {
  const a = Math.abs(c);
  return Math.sign(c) * (a <= 0.04045 ? a / 12.92 : ((a + 0.055) / 1.055) ** 2.4);
};
const toGamma = (c: number) => {
  const a = Math.abs(c);
  return Math.sign(c) * (a <= 0.0031308 ? a * 12.92 : 1.055 * a ** (1 / 2.4) - 0.055);
};

export function rgbToOklch({ r, g, b }: Rgb, alpha = 1): Oklch {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(A, B);
  const h = c < 1e-6 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h, alpha };
}

/** Linear sRGB, unclamped. */
function oklchToLinear({ l: L, c, h }: Oklch): Rgb {
  const A = c * Math.cos((h * Math.PI) / 180);
  const B = c * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

export function oklchToRgb(c: Oklch): Rgb {
  const { r, g, b } = oklchToLinear(c);
  return { r: toGamma(r), g: toGamma(g), b: toGamma(b) };
}

const EPS = 1e-3;
const inUnit = (n: number) => n >= -EPS && n <= 1 + EPS;

export type Gamut = "srgb" | "p3" | "beyond";

/** The smallest of sRGB and Display P3 that holds the colour. */
export function gamutOf(c: Oklch): Gamut {
  const lin = oklchToLinear(c);
  if (inUnit(lin.r) && inUnit(lin.g) && inUnit(lin.b)) return "srgb";
  const p3 = [0.8224621 * lin.r + 0.177538 * lin.g, 0.0331941 * lin.r + 0.9668058 * lin.g, 0.0170827 * lin.r + 0.0723974 * lin.g + 0.9105199 * lin.b];
  return p3.every(inUnit) ? "p3" : "beyond";
}

export const inSrgb = (c: Oklch) => gamutOf(c) === "srgb";

/** The nearest colour sRGB can show, keeping lightness and hue and reducing chroma (CSS Color 4's gamut mapping, by bisection). */
export function toSrgbGamut(c: Oklch): Oklch {
  if (inSrgb(c)) return c;
  let lo = 0;
  let hi = c.c;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inSrgb({ ...c, c: mid })) lo = mid;
    else hi = mid;
  }
  return { ...c, c: lo, l: clamp(c.l, 0, 1) };
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return { r: f(5), g: f(3), b: f(1) };
}

const byte = (n: number) => Math.round(clamp(n, 0, 1) * 255);
const hex2 = (n: number) => byte(n).toString(16).padStart(2, "0");
const trim = (n: number, places: number) => String(Number(n.toFixed(places)));

export type Format = "hex" | "rgb" | "oklch";

/**
 * The colour as CSS in a format. A colour sRGB can't show is written as `oklch()` whatever the
 * format, so nothing is lost by clamping.
 */
export function formatColour(c: Oklch, format: Format): string {
  if (format === "oklch" || !inSrgb(c)) {
    const a = c.alpha < 1 ? ` / ${trim(c.alpha, 3)}` : "";
    return `oklch(${trim(c.l * 100, 2)}% ${trim(c.c, 4)} ${trim(c.h, 2)}${a})`;
  }
  const rgb = oklchToRgb(c);
  if (format === "hex") return `#${hex2(rgb.r)}${hex2(rgb.g)}${hex2(rgb.b)}${c.alpha < 1 ? hex2(c.alpha) : ""}`;
  const a = c.alpha < 1 ? ` / ${trim(c.alpha, 3)}` : "";
  return `rgb(${String(byte(rgb.r))} ${String(byte(rgb.g))} ${String(byte(rgb.b))}${a})`;
}

const NUM = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?`;
const channel = (s: string, scale: number) => (s.endsWith("%") ? Number(s.slice(0, -1)) / 100 : Number(s) / scale);
const alphaOf = (s: string | undefined) => (s === undefined ? 1 : clamp(channel(s, 1), 0, 1));

/**
 * Reads hex, `rgb()`/`rgba()`, `hsl()`/`hsla()` and `oklch()` (in either syntax), or null for
 * anything else (names, `var()`, `color-mix()`), which the browser has to resolve.
 */
export function parseColour(text: string): Oklch | null {
  const s = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex?.[1] !== undefined) {
    const h = hex[1];
    const full = h.length <= 4 ? h.replace(/./g, "$&$&") : h;
    const n = (i: number) => parseInt(full.slice(i, i + 2), 16) / 255;
    return rgbToOklch({ r: n(0), g: n(2), b: n(4) }, full.length === 8 ? n(6) : 1);
  }
  const fn = /^(rgba?|hsla?|oklch)\((.*)\)$/.exec(s);
  if (fn?.[1] === undefined || fn[2] === undefined) return null;
  const parts = fn[2].split(/[\s,/]+/).filter((p) => p !== "");
  const ok = parts.every((p) => new RegExp(`^${NUM}(%|deg)?$`).test(p) || p === "none");
  if (!ok || parts.length < 3 || parts.length > 4) return null;
  const [p0 = "0", p1 = "0", p2 = "0", p3] = parts.map((p) => (p === "none" ? "0" : p.replace(/deg$/, "")));
  if (fn[1].startsWith("rgb")) return rgbToOklch({ r: channel(p0, 255), g: channel(p1, 255), b: channel(p2, 255) }, alphaOf(p3));
  if (fn[1].startsWith("hsl")) {
    const h = Number(p0);
    const sat = channel(p1, 100);
    const l = channel(p2, 100);
    const v = l + sat * Math.min(l, 1 - l);
    return rgbToOklch(hsvToRgb({ h, s: v === 0 ? 0 : 2 * (1 - l / v), v }), alphaOf(p3));
  }
  return { l: channel(p0, 1), c: p1.endsWith("%") ? (Number(p1.slice(0, -1)) / 100) * 0.4 : Number(p1), h: Number(p2), alpha: alphaOf(p3) };
}

/** `fg` laid over `bg`, as seen. */
export function over(fg: Oklch, bg: Oklch): Oklch {
  if (fg.alpha >= 1) return fg;
  const a = oklchToRgb(fg);
  const b = oklchToRgb(bg);
  const mix = (x: number, y: number) => x * fg.alpha + y * (1 - fg.alpha);
  return rgbToOklch({ r: mix(a.r, b.r), g: mix(a.g, b.g), b: mix(a.b, b.b) }, 1);
}

function luminance(c: Oklch): number {
  const { r, g, b } = oklchToRgb(toSrgbGamut(c));
  return 0.2126 * toLinear(clamp(r, 0, 1)) + 0.7152 * toLinear(clamp(g, 0, 1)) + 0.0722 * toLinear(clamp(b, 0, 1));
}

/** WCAG 2 contrast ratio, 1–21, with `text` laid over an opaque `background`. */
export function wcagRatio(text: Oklch, background: Oklch): number {
  const a = luminance(over(text, background));
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** APCA lightness contrast Lc (about −108 to 106): positive is dark text on light, negative light on dark. */
export function apcaLc(text: Oklch, background: Oklch): number {
  const y = (c: Oklch) => {
    const { r, g, b } = oklchToRgb(toSrgbGamut(c));
    const lum = 0.2126729 * clamp(r, 0, 1) ** 2.4 + 0.7151522 * clamp(g, 0, 1) ** 2.4 + 0.072175 * clamp(b, 0, 1) ** 2.4;
    return lum < 0.022 ? lum + (0.022 - lum) ** 1.414 : lum;
  };
  const txt = y(over(text, background));
  const bg = y(background);
  if (Math.abs(bg - txt) < 0.0005) return 0;
  if (bg > txt) {
    const sapc = (bg ** 0.56 - txt ** 0.57) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (bg ** 0.65 - txt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

/** What a WCAG 2 ratio passes for normal text. */
export const wcagLevel = (ratio: number): "AAA" | "AA" | "fails" => (ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : "fails");

/** What an APCA Lc is enough for, from the APCA bronze simple-mode guidance (Lc 90, 75, 60, 45, 30, 15). */
export function apcaUse(lc: number): string {
  const a = Math.abs(lc);
  if (a >= 90) return "any text";
  if (a >= 75) return "body text";
  if (a >= 60) return "content text";
  if (a >= 45) return "large text";
  if (a >= 30) return "non-text, placeholders";
  if (a >= 15) return "dividers only";
  return "not readable";
}

export const sameColour = (a: Oklch, b: Oklch) => Math.abs(a.l - b.l) < 1e-3 && Math.abs(a.c - b.c) < 1e-3 && (a.c < 1e-3 || Math.abs(a.h - b.h) < 0.5) && Math.abs(a.alpha - b.alpha) < 1e-3;
