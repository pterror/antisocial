/** One glyph as the build step extracts it from an icon set's SVG: its box, how it's painted, and its shapes. */
export interface Glyph {
  /** The SVG `viewBox`. */
  box: string;
  /** Stroked outlines (Lucide, Tabler outline) or filled shapes (the rest, and filled variants). */
  paint: "stroke" | "fill";
  /** Stroke width in the glyph's own units, for stroked glyphs. */
  width?: number;
  /** Each shape: its element name and its geometry attributes. */
  parts: readonly (readonly [string, Readonly<Record<string, string>>])[];
}

export type Glyphs = Readonly<Record<string, Readonly<Record<string, Glyph>>>>;
