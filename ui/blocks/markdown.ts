/**
 * One block of a notes page to and from CommonMark and GFM: headings, lists, task items, quotes, fences and
 * rules. A block's type is an open name (`text`, `heading-1`, `to-do`…), and one that markdown has no form for is its text.
 */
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
