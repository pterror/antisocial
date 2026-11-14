/**
 * A notes block as every reader reads it: its type, its text and whether it is done. The type is the
 * block's `type` prop, an open name (`text`, `heading-1`, `to-do`…); a to-do's state is its
 * `checked` prop. Neither is in the text.
 *
 * Blocks stored before Round 21 have no `type` and carry their type as markdown at the start of
 * their text (`# `, `- [x] `, a fence). They are read here as typed blocks, the one decoder the
 * document, search, the reader and export go through, and stored in the typed form the next time
 * someone saves them.
 *
 * Markdown is an edge: `fromMarkdown` and `toMarkdown` map one block to and from CommonMark and GFM
 * (ATX headings, lists, task items, quotes, fences, thematic breaks), for blocks stored before, the
 * markdown-folder adapter, export and readers that draw markdown.
 */
import type { Json } from "./actions.ts";

export interface Block {
  type: string;
  text: string;
  checked: boolean;
}

export const TEXT = "text";

const FENCE = /^(`{3,}|~{3,})[^\n]*\n([\s\S]*?)\n?\1[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const PREFIXES: readonly { re: RegExp; type: (m: RegExpExecArray) => string; checked?: (m: RegExpExecArray) => boolean }[] = [
  { re: /^ {0,3}(#{1,6})[ \t]+/, type: (m) => `heading-${String(Math.min(3, m[1]?.length ?? 1))}` },
  { re: /^ {0,3}[-*+][ \t]+\[([ xX])\][ \t]+/, type: () => "to-do", checked: (m) => m[1] !== " " },
  { re: /^ {0,3}[-*+][ \t]+/, type: () => "bulleted" },
  { re: /^ {0,3}\d{1,9}[.)][ \t]+/, type: () => "numbered" },
  { re: /^ {0,3}>[ \t]?/, type: () => "quote" },
];

/** One markdown block as a typed block. A heading deeper than 3 is a heading 3. */
export function fromMarkdown(source: string): Block {
  const fenced = FENCE.exec(source);
  if (fenced !== null) return { type: "code", text: fenced[2] ?? "", checked: false };
  if (RULE.test(source)) return { type: "divider", text: "", checked: false };
  for (const p of PREFIXES) {
    const m = p.re.exec(source);
    if (m === null) continue;
    const rest = source.slice(m[0].length);
    return { type: p.type(m), text: p.type(m) === "quote" ? rest.replace(/\n {0,3}>[ \t]?/g, "\n") : rest, checked: p.checked?.(m) ?? false };
  }
  return { type: TEXT, text: source, checked: false };
}

/**
 * A typed block as markdown. A numbered item is written with `number`; a type markdown has no form
 * for is written as its text.
 */
export function toMarkdown(b: Block, number = 1): string {
  switch (b.type) {
    case "heading-1":
      return `# ${b.text}`;
    case "heading-2":
      return `## ${b.text}`;
    case "heading-3":
      return `### ${b.text}`;
    case "bulleted":
      return `- ${b.text}`;
    case "numbered":
      return `${String(number)}. ${b.text}`;
    case "to-do":
      return `- [${b.checked ? "x" : " "}] ${b.text}`;
    case "quote":
      return b.text.split("\n").map((l) => `> ${l}`).join("\n");
    case "code": {
      const fence = "`".repeat(Math.max(3, ...[...b.text.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
      return `${fence}\n${b.text}\n${fence}`;
    }
    case "divider":
      return "---";
    default:
      return b.text;
  }
}

const listed = new Set(["bulleted", "numbered", "to-do"]);

/** Blocks as one markdown document: list items of a run on consecutive lines, numbered from 1, other blocks apart. */
export function documentOf(blocks: readonly Block[]): string {
  let out = "";
  let number = 0;
  let prior: Block | undefined;
  for (const b of blocks) {
    number = b.type === "numbered" ? (prior?.type === "numbered" ? number + 1 : 1) : 0;
    const tight = prior !== undefined && listed.has(prior.type) && prior.type === b.type;
    out += prior === undefined ? "" : tight ? "\n" : "\n\n";
    out += toMarkdown(b, number);
    prior = b;
  }
  return out;
}

/**
 * A markdown document's blocks, each as markdown: a fence to its close, a heading, a rule and each
 * list item on its own, consecutive quote lines together, and other consecutive lines as one
 * paragraph.
 */
export function blocksOf(markdown: string): string[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let paragraph: string[] = [];
  let quoting = false;
  const end = () => {
    if (paragraph.length > 0) out.push(paragraph.join("\n"));
    paragraph = [];
    quoting = false;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (open !== null) {
      end();
      const fence = open[1] ?? "```";
      const body = [line];
      for (i++; i < lines.length; i++) {
        const l = lines[i] ?? "";
        body.push(l);
        if (l.trim().startsWith(fence) && l.trim().replace(/[`~]/g, "") === "") break;
      }
      out.push(body.join("\n"));
      continue;
    }
    if (line.trim() === "") {
      end();
      continue;
    }
    const kind = fromMarkdown(line).type;
    if (kind === "quote") {
      if (!quoting) end();
      quoting = true;
      paragraph.push(line);
      continue;
    }
    if (quoting || kind !== TEXT) end();
    if (kind === TEXT) paragraph.push(line);
    else out.push(line);
  }
  end();
  return out;
}

const str = (v: Json | undefined): string | null => (typeof v === "string" ? v : null);

/** A block from its props: its `type` and `checked` where it has a type, its text's markdown where it has none (stored before Round 21). */
export function blockOf(props: Readonly<Record<string, Json>> | undefined): Block {
  const text = str(props?.text) ?? "";
  const type = str(props?.type);
  if (type === null) return fromMarkdown(text);
  return { type, text, checked: props?.checked === true };
}

/** Whether a block's props hold its type, as blocks stored since Round 21 do. */
export const typed = (props: Readonly<Record<string, Json>> | undefined): boolean => str(props?.type) !== null;

/** The props a block is made with. */
export function blockProps(b: Block): Record<string, Json> {
  return { type: b.type, text: b.text, ...(b.checked ? { checked: true } : {}) };
}
