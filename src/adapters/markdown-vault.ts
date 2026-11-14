/**
 * A folder of markdown notes with `[[wiki-links]]`, `#tags` and optional front matter, given as
 * relative path -> text, imported; and pages written back as such a folder (`folderOf`).
 *
 * What crosses:
 * - each note becomes a page born in the vault (`title` from the file name), and each markdown block
 *   of its text a block in the page, typed by its markdown (`fromMarkdown`): the type is the block's
 *   prop and its text holds only its words; written back, each block's type is its markdown again
 * - `[[Name]]` and `[[Name|label]]` become `links` relations to that note, resolved by file name
 *   within this import (the edge turns names into ids, never the core)
 * - `#tag` becomes one `tag` thing per name and a `tagged` relation
 * - `key: value` front matter becomes string props
 *
 * What doesn't: see `losses`.
 */
import { blocksOf, blockProps, documentOf, fromMarkdown, type Block } from "../blocks.ts";
import { make } from "../inputs.ts";
import type { Adapter, Loss, Step, Translation } from "./adapter.ts";

export type Vault = Record<string, string>;

const LINK = /(!?)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const TAG = /(?:^|\s)#([\p{L}\p{N}_/-]+)/gu;

function noteName(path: string): string {
  const file = path.split("/").pop() ?? path;
  return file.replace(/\.md$/i, "");
}

function frontMatter(text: string): { props: Record<string, string>; body: string; bad: string[] } {
  if (!text.startsWith("---\n")) return { props: {}, body: text, bad: [] };
  const end = text.indexOf("\n---", 4);
  if (end < 0) return { props: {}, body: text, bad: [] };
  const props: Record<string, string> = {};
  const bad: string[] = [];
  for (const line of text.slice(4, end).split("\n")) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined && m[2] !== "") props[m[1]] = m[2];
    else if (line.trim() !== "") bad.push(line.trim());
  }
  return { props, body: text.slice(end + 4).replace(/^\n/, ""), bad };
}

export const markdownVault: Adapter<Vault> = {
  name: "markdown folder",
  translate(vault: Vault, into: string): Translation {
    const notes: Step[] = [];
    const steps: Step[] = [];
    const losses: Loss[] = [];
    const byName = new Map<string, string>();
    for (const path of Object.keys(vault).sort()) {
      if (!/\.md$/i.test(path)) {
        losses.push({ source: path, field: "file", kind: "dropped", why: "only markdown notes are imported; attachments aren't" });
        continue;
      }
      const name = noteName(path);
      if (byName.has(name)) {
        losses.push({ source: path, field: "file", kind: "dropped", why: `another note is also named ${name}, and links resolve by name` });
        continue;
      }
      byName.set(name, path);
      if (path.includes("/")) losses.push({ source: path, field: "folder", kind: "dropped", why: "folders aren't kept; notes go flat into the vault" });
    }

    const tags = new Set<string>();
    for (const [name, path] of byName) {
      const { props, body, bad } = frontMatter(vault[path] ?? "");
      for (const line of bad) losses.push({ source: path, field: "front matter", kind: "dropped", why: `not a simple key: value line: ${line}` });
      notes.push({ ref: `note:${name}`, action: () => make("page", { in: into, props: { ...props, title: name }, readers: [`read@${into}`] }) });
      blocksOf(body).forEach((source, i) => {
        const b = fromMarkdown(source);
        if (b.type === "heading-3" && /^ {0,3}#{4,6}[ \t]/.test(source)) losses.push({ source: path, field: source.split(" ")[0] ?? "", kind: "dropped", why: "headings deeper than 3 become heading 3" });
        const fence = /^ {0,3}(?:`{3,}|~{3,})([^\n]+)/.exec(source)?.[1]?.trim();
        if (b.type === "code" && fence !== undefined && fence !== "") losses.push({ source: path, field: `\`\`\`${fence}`, kind: "dropped", why: "a code block's language isn't kept" });
        steps.push({ ref: `block:${name}:${String(i)}`, action: (m) => make("block", { in: m(`note:${name}`), props: blockProps(b), readers: [`read@${m(`note:${name}`)}`] }) });
      });
      for (const match of body.matchAll(LINK)) {
        const [, embed, target] = match;
        if (target === undefined) continue;
        const to = target.trim();
        if (embed === "!") losses.push({ source: path, field: `![[${to}]]`, kind: "import-only", why: "an embed is kept as a link; nothing renders it inline" });
        if (!byName.has(to)) {
          losses.push({ source: path, field: `[[${to}]]`, kind: "dropped", why: "links to a note that isn't in the folder" });
          continue;
        }
        steps.push({ ref: `link:${name}->${to}:${String(match.index)}`, action: (m) => ({ do: "relate", scope: m(`note:${name}`), rel: "links", to: m(`note:${to}`) }) });
      }
      for (const [, tag] of body.matchAll(TAG)) {
        if (tag === undefined) continue;
        tags.add(tag);
        steps.push({ ref: `tagged:${name}#${tag}`, action: (m) => ({ do: "relate", scope: m(`note:${name}`), rel: "tagged", to: m(`tag:${tag}`) }) });
      }
    }
    // Every note and tag is made before anything refers to it: links can point forward.
    const tagSteps: Step[] = [...tags].sort().map((tag) => ({ ref: `tag:${tag}`, action: () => make("tag", { in: into, props: { name: tag }, readers: [`read@${into}`] }) }));
    return { steps: [...tagSteps, ...notes, ...steps], losses };
  },
};

/** Pages as a markdown folder: one note per page, named by its title, its blocks in order as markdown. Titles that come out the same are told apart by a number. */
export function folderOf(pages: readonly { title: string; blocks: readonly Block[] }[]): Vault {
  const out: Vault = {};
  for (const p of pages) {
    const base = p.title.replace(/[\\/:*?"<>|\n]/g, "_").trim() || "Untitled";
    let name = base;
    for (let i = 2; `${name}.md` in out; i++) name = `${base} ${String(i)}`;
    out[`${name}.md`] = `${documentOf(p.blocks)}\n`;
  }
  return out;
}
