/**
 * Writes `public/icons/glyphs.gen.ts`: for every meaning the UI names at a call site
 * (`icon("reply")`, `icon("reply", "Reply")`), each set's glyph from the pinned packages, and
 * nothing else. Run after adding or removing an icon: `nix develop -c bun run icons`.
 * `test/icons.test.ts` fails when the committed file differs from what this would write.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Glyph } from "../public/icons/glyph.ts";
import { MAP, type SetName, type Source } from "./icon-map.ts";

const ROOT = join(import.meta.dir, "..");
const MODULES = join(ROOT, "node_modules");
const OUT = join(ROOT, "public/icons/glyphs.gen.ts");

const ROOTS: Record<SetName, string> = {
  lucide: join(MODULES, "lucide-static/icons"),
  tabler: join(MODULES, "@tabler/icons/icons"),
  phosphor: join(MODULES, "@phosphor-icons/core/assets"),
  material: join(MODULES, "@material-symbols/svg-400/outlined"),
  remix: join(MODULES, "remixicon/icons"),
};

export const SET_ORDER: readonly SetName[] = ["lucide", "tabler", "phosphor", "material", "remix"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

let remixFiles: Map<string, string> | null = null;
function remixFile(name: string): string | undefined {
  remixFiles ??= new Map(files(ROOTS.remix).map((p) => [p.slice(p.lastIndexOf("/") + 1, -".svg".length), p]));
  return remixFiles.get(name);
}

const SHAPES = new Set(["path", "circle", "rect", "line", "polyline", "polygon", "ellipse"]);
const KEPT = new Set(["d", "cx", "cy", "r", "rx", "ry", "x", "y", "width", "height", "x1", "y1", "x2", "y2", "points", "transform", "fill-rule", "clip-rule", "opacity", "fill"]);

function attrs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/([a-zA-Z0-9:-]+)="([^"]*)"/g)) {
    const [, k, v] = m;
    if (k !== undefined && v !== undefined) out[k] = v;
  }
  return out;
}

export function parse(svg: string, filled: boolean): Glyph {
  const open = /<svg\b([^>]*)>/.exec(svg);
  if (open?.[1] === undefined) throw new Error("not an svg");
  const root = attrs(open[1]);
  const stroked = root.stroke === "currentColor" && !filled;
  const parts: [string, Record<string, string>][] = [];
  for (const m of svg.slice(open.index + open[0].length).matchAll(/<([a-z]+)\b([^>]*?)\/?>/g)) {
    const [, tag, rest] = m;
    if (tag === undefined || rest === undefined || !SHAPES.has(tag)) continue;
    const a = attrs(rest);
    // Tabler draws a transparent 24×24 square first, for editors' bounding boxes.
    if (a.stroke === "none" && a.fill === "none") continue;
    const kept: Record<string, string> = {};
    for (const [k, v] of Object.entries(a)) if (KEPT.has(k) && !(k === "fill" && v !== "none")) kept[k] = v;
    parts.push([tag, kept]);
  }
  if (parts.length === 0) throw new Error("no shapes");
  const width = root["stroke-width"];
  return { box: root.viewBox ?? "0 0 24 24", paint: stroked ? "stroke" : "fill", ...(stroked && width !== undefined ? { width: Number(width) } : {}), parts };
}

function load(set: SetName, source: Source): Glyph {
  const name = typeof source === "string" ? source : source.fill;
  const path = set === "remix" ? remixFile(name) : join(ROOTS[set], `${name}.svg`);
  if (path === undefined) throw new Error(`${set} has no ${name}`);
  const glyph = parse(readFileSync(path, "utf8"), typeof source !== "string");
  return typeof source === "string" ? glyph : { ...glyph, paint: "fill" };
}

const CALL = /\bicon\(\s*["']([a-z][a-z0-9-]*)["']/g;
/** An option or table naming an icon by meaning, for a module to draw: `icon: "members"`. */
const NAMED = /\bicon:\s*["']([a-z][a-z0-9-]*)["']/g;

/** Every meaning named at a call site in the UI's sources. */
export function usedMeanings(): string[] {
  const used = new Set<string>();
  for (const f of [...files(join(ROOT, "public")), ...files(join(ROOT, "ui")), join(ROOT, "src/composition.ts")]) {
    if (!/\.tsx?$/.test(f) || f.endsWith(".gen.ts")) continue;
    const text = readFileSync(f, "utf8");
    for (const m of [...text.matchAll(CALL), ...text.matchAll(NAMED)]) if (m[1] !== undefined) used.add(m[1]);
  }
  return [...used].sort();
}

export function generate(): string {
  const used = usedMeanings();
  const unknown = used.filter((m) => !Object.hasOwn(MAP, m));
  if (unknown.length > 0) throw new Error(`no set maps ${unknown.join(", ")}; add them to scripts/icon-map.ts`);
  const sets: Record<string, Record<string, Glyph>> = {};
  for (const set of SET_ORDER) {
    const glyphs: Record<string, Glyph> = {};
    for (const meaning of used) {
      const source = MAP[meaning]?.[set];
      if (source !== undefined) glyphs[meaning] = load(set, source);
    }
    sets[set] = glyphs;
  }
  return `// Written by scripts/icons.ts from the pinned icon packages; don't edit.\nimport type { Glyphs } from "./glyph.ts";\n\nexport const GLYPHS: Glyphs = ${JSON.stringify(sets, null, 2)};\n`;
}

if (import.meta.main) {
  await Bun.write(OUT, generate());
  console.log(`wrote ${OUT}: ${String(usedMeanings().length)} meanings`);
}

/** Every mapped glyph exists in its pinned package; returns what doesn't. */
export function missingSources(): string[] {
  const out: string[] = [];
  for (const [meaning, sets] of Object.entries(MAP)) {
    for (const set of SET_ORDER) {
      const source = sets[set];
      if (source === undefined) continue;
      try {
        load(set, source);
      } catch (e) {
        out.push(`${meaning}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
  return out;
}
