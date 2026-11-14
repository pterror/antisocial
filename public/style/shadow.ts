/** `box-shadow` read as layers and written back. */

export interface Shadow {
  inset: boolean;
  /** px */
  x: number;
  y: number;
  blur: number;
  spread: number;
  colour: string;
}

function splitTop(s: string, by: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === by && depth === 0) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  out.push(s.slice(from));
  return out.map((x) => x.trim()).filter((x) => x !== "");
}

/** The layers of a `box-shadow` value, declared or computed; null if it can't be read as layers (a `var()` for the whole). */
export function readShadows(value: string): Shadow[] | null {
  const v = value.trim();
  if (v === "" || v === "none") return [];
  const out: Shadow[] = [];
  for (const layer of splitTop(v, ",")) {
    const parts = splitTop(layer, " ");
    const lengths: number[] = [];
    let colour = "currentColor";
    let inset = false;
    for (const part of parts) {
      if (part === "inset") inset = true;
      else if (/^-?\d*\.?\d+(px)?$/.test(part)) lengths.push(parseFloat(part));
      else if (/^-?\d*\.?\d+[a-z]+$/.test(part)) return null;
      else colour = part;
    }
    if (lengths.length < 2) return null;
    out.push({ inset, x: lengths[0] ?? 0, y: lengths[1] ?? 0, blur: lengths[2] ?? 0, spread: lengths[3] ?? 0, colour });
  }
  return out;
}

export const writeShadows = (layers: readonly Shadow[]): string =>
  layers.length === 0 ? "none" : layers.map((l) => `${l.inset ? "inset " : ""}${String(l.x)}px ${String(l.y)}px ${String(l.blur)}px ${String(l.spread)}px ${l.colour}`).join(", ");

export const SHADOW_PRESETS: readonly { name: string; layers: Shadow[] }[] = [
  { name: "None", layers: [] },
  { name: "Soft", layers: [{ inset: false, x: 0, y: 1, blur: 3, spread: 0, colour: "var(--shadow-ink)" }] },
  { name: "Raised", layers: [{ inset: false, x: 0, y: 4, blur: 14, spread: 0, colour: "var(--shadow-ink)" }] },
  { name: "Floating", layers: [{ inset: false, x: 0, y: 12, blur: 32, spread: -6, colour: "var(--shadow-ink)" }, { inset: false, x: 0, y: 2, blur: 6, spread: 0, colour: "var(--shadow-ink)" }] },
  { name: "Glow", layers: [{ inset: false, x: 0, y: 0, blur: 18, spread: 2, colour: "color-mix(in oklch, var(--accent) 55%, transparent)" }] },
  { name: "Inset", layers: [{ inset: true, x: 0, y: 2, blur: 6, spread: 0, colour: "var(--shadow-ink)" }] },
];
