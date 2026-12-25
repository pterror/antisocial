/** What somebody wrote on a page that the server wouldn't take, as blocks they can put elsewhere. */
import * as Y from "yjs";
import { blocksIn, PLAIN, readPage, type Block } from "./blocks.ts";

const decode = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const same = (a: Block, b: Block | undefined): boolean => a.text === b?.text && a.type === b.type && a.checked === b.checked;

function byId(doc: Y.Doc): Map<string, Block> {
  const blocks = blocksIn(doc);
  return new Map(readPage(doc).blocks.flatMap((b, i) => { const block = blocks[i]; return block === undefined ? [] : [[b.id, block] as const]; }));
}

/** The letters some edits put in and didn't take out again, in the order they were written, for when there's nothing to put them into. */
function lettersOf(edit: Uint8Array): Block[] {
  const { structs, ds } = Y.decodeUpdate(edit);
  const words = structs.map((s) => (s instanceof Y.Item && s.content instanceof Y.ContentString && s.parentSub === null
    ? [...Array(s.length).keys()].filter((i) => !Y.isDeleted(ds, Y.createID(s.id.client, s.id.clock + i))).map((i) => s.content.getContent()[i] as string).join("")
    : "")).join("");
  return words.trim() === "" ? [] : words.split("\n").filter((l) => l !== "").map((text) => ({ ...PLAIN, text }));
}

/**
 * The blocks that `edits` made or changed, as they left them, in the page's order. `page`: the edits
 * the page is made of without theirs, or null if it can't be read any more.
 */
export function wordsRefused(page: readonly string[] | null, edits: readonly string[]): Block[] {
  if (edits.length === 0) return [];
  const theirs = Y.mergeUpdates(edits.map(decode));
  if (page !== null) {
    const doc = new Y.Doc();
    doc.transact(() => { for (const e of page) Y.applyUpdate(doc, decode(e)); });
    const before = byId(doc);
    Y.applyUpdate(doc, theirs);
    // Edits that rest on others which aren't here change nothing.
    if (doc.store.pendingStructs === null) return [...byId(doc)].filter(([id, b]) => !same(b, before.get(id)) && b.text.trim() !== "").map(([, b]) => b);
  }
  return lettersOf(theirs);
}

/** Blocks as plain text, a line for each line of them. */
export const asText = (blocks: readonly Block[]): string => blocks.map((b) => b.text).join("\n");
