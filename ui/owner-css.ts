/**
 * The policy for a stylesheet an owner gives their space, which everyone who views the space runs.
 * Scoping is not done here: the sheet is only ever adopted into the space's own shadow root, inside
 * a frame that clips and contains it (see `public/space-frame.tsx`). This removes what scoping can't
 * stop:
 *
 * - fetching anything (exfiltration, tracking): no `@import`, `@font-face`, or any function that
 *   takes a URL or an image (`url()`, `image()`, `image-set()`, `cross-fade()`, `element()`,
 *   `src()`, `paint()`); no `attr()`, which could feed attribute values to one
 * - text the owner didn't write in the page (spoofing what someone else said): no non-empty string
 *   values, so `content`, `quotes`, string list markers and `hyphenate-character` can't add words,
 *   and those properties may not use `var()` either, so strings in custom properties (a font token)
 *   can't reach them;
 *   font family and grid area names are the exceptions, since they're never drawn
 * - hiding any of the above from this reader: no backslash escapes anywhere in a declaration, and a
 *   declaration the grammar can't parse is dropped whole
 *
 * Only `@media`, `@supports`, `@container`, `@layer` and `@keyframes` are kept as at-rules.
 * What's dropped is removed from the text by range, so the rest keeps its formatting.
 */
import { parser } from "@lezer/css";
import type { SyntaxNode } from "@lezer/common";

export interface Dropped {
  from: number;
  to: number;
  reason: string;
}

export interface Sanitised {
  css: string;
  dropped: Dropped[];
}

const FETCHING = /\b(url|image|image-set|-webkit-image-set|cross-fade|-webkit-cross-fade|element|-moz-element|src|paint|attr|expression)\s*\(/i;
const STRING_NAMES = new Set(["font-family", "font", "grid-template-areas", "grid-template", "grid", "font-feature-settings", "font-variation-settings"]);
/** Properties that draw text of their own; they may name no string, and no variable that could hold one. */
const TEXT_DRAWING = new Set(["content", "quotes", "list-style", "list-style-type", "hyphenate-character", "text-emphasis", "text-emphasis-style", "text-overflow"]);
const KEPT_AT = new Set(["MediaStatement", "SupportsStatement", "KeyframesStatement"]);
const KEPT_AT_KEYWORDS = new Set(["@container", "@layer"]);

function hasError(node: SyntaxNode): boolean {
  const c = node.cursor();
  do if (c.type.isError) return true;
  while (c.next() && c.from < node.to);
  return false;
}

function nonEmptyString(node: SyntaxNode, read: (n: SyntaxNode) => string): boolean {
  const c = node.cursor();
  do if (c.name === "StringLiteral" && c.from >= node.from && c.to <= node.to && read(c.node).length > 2) return true;
  while (c.next() && c.from < node.to);
  return false;
}

export function sanitise(source: string): Sanitised {
  const tree = parser.parse(source);
  const dropped: Dropped[] = [];
  const read = (n: SyntaxNode) => source.slice(n.from, n.to);
  const drop = (n: SyntaxNode, reason: string) => {
    // The `;` after a declaration goes with it.
    const end = n.nextSibling?.name === ";" ? n.nextSibling.to : n.to;
    dropped.push({ from: n.from, to: end, reason });
  };

  const declaration = (d: SyntaxNode) => {
    const name = d.firstChild;
    const property = name === null ? "" : read(name).toLowerCase();
    const text = read(d);
    if (hasError(d)) drop(d, "isn't valid CSS");
    else if (text.includes("\\")) drop(d, "uses an escape");
    else if (FETCHING.test(text)) drop(d, "would load something from elsewhere");
    else if (TEXT_DRAWING.has(property) && /\bvar\s*\(/i.test(text)) drop(d, "could add text to the page");
    else if (!STRING_NAMES.has(property) && !property.startsWith("--") && nonEmptyString(d, read)) drop(d, "adds text to the page");
  };

  const block = (b: SyntaxNode) => {
    for (let c = b.firstChild; c !== null; c = c.nextSibling) {
      if (c.name === "Declaration") declaration(c);
      else if (c.name === "RuleSet") rule(c);
      else if (KEPT_AT.has(c.name) || c.name === "AtRule") atRule(c);
      else if (c.type.isError) drop(c, "isn't valid CSS");
    }
  };

  const rule = (r: SyntaxNode) => {
    const body = r.getChild("Block");
    if (body === null) {
      drop(r, "isn't a complete rule");
      return;
    }
    const selector = source.slice(r.from, body.from);
    if (selector.includes("\\")) drop(r, "its selector uses an escape");
    else block(body);
  };

  const atRule = (a: SyntaxNode) => {
    const keyword = a.firstChild === null ? "" : read(a.firstChild).toLowerCase();
    if (!KEPT_AT.has(a.name) && !KEPT_AT_KEYWORDS.has(keyword)) {
      drop(a, `${keyword || "this at-rule"} isn't allowed here`);
      return;
    }
    if (source.slice(a.from, a.getChild("Block")?.from ?? a.to).includes("\\")) {
      drop(a, "its condition uses an escape");
      return;
    }
    if (a.name === "KeyframesStatement") {
      const frames = a.getChild("KeyframeList");
      if (frames !== null) for (let c = frames.firstChild; c !== null; c = c.nextSibling) if (c.name === "Block") block(c);
      return;
    }
    const body = a.getChild("Block");
    if (body !== null) block(body);
  };

  for (let c = tree.topNode.firstChild; c !== null; c = c.nextSibling) {
    if (c.name === "RuleSet") rule(c);
    else if (KEPT_AT.has(c.name) || c.name === "AtRule") atRule(c);
    else if (c.name !== "Comment") drop(c, c.type.isError ? "isn't valid CSS" : `${read(c).split(/[\s;{]/)[0] ?? "this"} isn't allowed here`);
  }

  dropped.sort((a, b) => a.from - b.from);
  let css = "";
  let at = 0;
  for (const d of dropped) {
    if (d.from < at) continue;
    css += source.slice(at, d.from);
    at = d.to;
  }
  css += source.slice(at);
  return { css, dropped };
}
