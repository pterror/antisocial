/**
 * Icons by meaning, drawn from the icon sets in the order a person chose: a meaning the first set
 * lacks comes from the next. Every icon is inline SVG painted with `currentColor`. A decorative icon
 * is hidden from assistive technology; a labelled one is an image with that label. A meaning no set
 * in the order has is drawn as its label in visually hidden text, never as a stand-in glyph.
 */
import { h, type JSX } from "preact";
import type { Glyph, Glyphs } from "./glyph.ts";
import { GLYPHS } from "./glyphs.gen.ts";

export type SetName = "lucide" | "tabler" | "phosphor" | "material" | "remix";

export interface IconSet {
  name: SetName;
  label: string;
  /** The npm package and the exact version the glyphs are taken from. */
  from: string;
  licence: string;
}

export const SETS: readonly IconSet[] = [
  { name: "lucide", label: "Lucide", from: "lucide-static@0.460.0", licence: "ISC" },
  { name: "tabler", label: "Tabler", from: "@tabler/icons@3.24.0", licence: "MIT" },
  { name: "phosphor", label: "Phosphor", from: "@phosphor-icons/core@2.1.1", licence: "MIT" },
  { name: "material", label: "Material Symbols", from: "@material-symbols/svg-400@0.26.0", licence: "Apache-2.0" },
  { name: "remix", label: "Remix Icon", from: "remixicon@4.5.0", licence: "Apache-2.0" },
];

export const DEFAULT_ORDER: readonly SetName[] = SETS.map((s) => s.name);

const isSet = (v: unknown): v is SetName => SETS.some((s) => s.name === v);

/** A stored order as sets, each once, unknown names dropped; none stored (or none left) is the default. */
export function decodeOrder(v: readonly string[] | null): SetName[] {
  const out = [...new Set((v ?? []).filter(isSet))];
  return out.length === 0 ? [...DEFAULT_ORDER] : out;
}

/** Draws an icon by meaning. With a label it stands alone and is announced; without, it's decoration beside words. */
export type IconFn = (meaning: string, label?: string) => JSX.Element;

/** The same, as a DOM element, for UI that isn't drawn by Preact (the editor's toolbar). */
export type IconElementFn = (meaning: string, label?: string) => Element;

function find(glyphs: Glyphs, order: readonly SetName[], meaning: string): { set: SetName; glyph: Glyph } | null {
  for (const set of order) {
    const glyph = glyphs[set]?.[meaning];
    if (glyph !== undefined) return { set, glyph };
  }
  return null;
}

function svgAttrs(meaning: string, set: SetName, g: Glyph, label: string | undefined): Record<string, string> {
  return {
    class: "icon",
    "data-icon": meaning,
    "data-set": set,
    viewBox: g.box,
    width: "1.25em",
    height: "1.25em",
    fill: g.paint === "fill" ? "currentColor" : "none",
    ...(g.paint === "stroke" ? { stroke: "currentColor", "stroke-width": String(g.width ?? 2), "stroke-linecap": "round", "stroke-linejoin": "round" } : {}),
    focusable: "false",
    ...(label === undefined ? { "aria-hidden": "true" } : { role: "img", "aria-label": label }),
  };
}

export function makeIcon(order: readonly SetName[], glyphs: Glyphs = GLYPHS): IconFn {
  return (meaning, label) => {
    const found = find(glyphs, order, meaning);
    if (found === null) {
      return (
        <span class="icon icon-missing visually-hidden" data-icon={meaning} aria-hidden={label === undefined ? "true" : undefined}>
          {label ?? meaning}
        </span>
      );
    }
    return h("svg", svgAttrs(meaning, found.set, found.glyph, label), ...found.glyph.parts.map(([tag, a], i) => h(tag, { key: i, ...a })));
  };
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function makeIconElement(order: readonly SetName[], glyphs: Glyphs = GLYPHS): IconElementFn {
  return (meaning, label) => {
    const found = find(glyphs, order, meaning);
    if (found === null) {
      const span = document.createElement("span");
      span.className = "icon icon-missing visually-hidden";
      span.dataset.icon = meaning;
      span.textContent = label ?? meaning;
      if (label === undefined) span.setAttribute("aria-hidden", "true");
      return span;
    }
    const svg = document.createElementNS(SVG_NS, "svg");
    for (const [k, v] of Object.entries(svgAttrs(meaning, found.set, found.glyph, label))) svg.setAttribute(k, v);
    for (const [tag, a] of found.glyph.parts) {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(a)) el.setAttribute(k, v);
      svg.appendChild(el);
    }
    return svg;
  };
}
