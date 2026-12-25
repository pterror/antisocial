/**
 * A notebook as the world keeps it. It's a list, its keeper's own, and a page in it is a place, in the
 * notebook or in another page, with a style that says which: a page, a journal of them, a database
 * of them. What's written on a page is a thing in it that the page refers to, so that the lists
 * pages are in stay as they are while somebody writes.
 */
import * as Y from "yjs";
import { newKey, type Args, type Item, type Key } from "../../client/index.ts";
import { editOf } from "../../client/text.ts";
import { addBlocks, type Block } from "./blocks.ts";

/** The setting that holds a person's notebook. */
export const NOTEBOOK = "notes";
export const PAGE = "page";
export const JOURNAL = "journal";
export const DATABASE = "database";
/** How a page refers to what's written on it, and to a page it links to. */
const WORDS = "text";
export const LINK = "link";
/** What a day's page in a journal says of itself: the day, as `2026-12-24`. */
export const DAY = "day";

export type Act = readonly [name: string, args: Args];

/** What's written on a page, if anything ever was. Two people may have begun it at once; everybody goes by the older. */
export const wordsOf = (page: Item | undefined): Key | null => page?.refers?.filter((r) => r.how === WORDS).map((r) => r.to).sort()[0] ?? null;

/** The acts that begin what's written on a page. */
export const beginWords = (page: Key, words: Key): Act[] => [
  ["say", { place: page, text: "", quiet: true, key: words }],
  ["refer_to", { thing: page, target: words, how: WORDS }],
];

/** How many characters are written in one edit, which is well under the longest message. */
const AT_ONCE = 100_000;

/** The acts that write blocks in words that are still empty. */
export function writeBlocks(words: Key, blocks: readonly Block[]): Act[] {
  const doc = new Y.Doc();
  const acts: Act[] = [];
  let before = Y.encodeStateVector(doc);
  let some: Block[] = [];
  let size = 0;
  const write = () => {
    if (some.length === 0) return;
    addBlocks(doc, some);
    acts.push(["merge", { thing: words, edit: editOf(doc, before) }]);
    before = Y.encodeStateVector(doc);
    some = [];
    size = 0;
  };
  for (const b of blocks) {
    if (size > 0 && size + b.text.length > AT_ONCE) write();
    some.push(b);
    size += b.text.length + 1;
  }
  write();
  return acts;
}

/** The acts that make a page in a notebook or in another page, and its key. */
export function makePage(place: Key, name: string, o: { style?: string; blocks?: readonly Block[] } = {}): { page: Key; acts: Act[] } {
  const page = newKey();
  const style = o.style ?? PAGE;
  const words = newKey();
  return { page, acts: [["create_channel", { place, name, style, key: page }], ...(style === DATABASE ? [] : [...beginWords(page, words), ...writeBlocks(words, o.blocks ?? [])])] };
}
