/**
 * A page's text as typed blocks. The page is one text that everyone writes in (`body`), so what's
 * typed, split, joined and deleted at once by several people merges as it does in any text. A line
 * break starts a block, and what the block is (its type, whether it's done) is said on that line
 * break as formatting, so the text holds only words. One inside a block says `line`. The first block
 * has no line break before it; what it is stands in the map `first`.
 */
import type * as Y from "yjs";

export const TEXT = "text";

/** What a block shows beside its words: its type, an open name, and whether it's done. */
export interface Shown {
  readonly type: string;
  readonly checked: boolean;
}
export interface Block extends Shown {
  readonly text: string;
}

export const PLAIN: Shown = { type: TEXT, checked: false };
export const sameShown = (a: Shown, b: Shown): boolean => a.type === b.type && a.checked === b.checked;

/** What a line break says. */
export type Said = Readonly<Record<string, unknown>>;
export const LINE: Said = { line: true };
export const saidOf = (s: Shown): Said => ({ ...(s.type === TEXT ? {} : { type: s.type }), ...(s.checked ? { checked: true } : {}) });
/** The same for one that said something else before: what it no longer says is taken back. */
export const saidAnew = (s: Shown): Said => ({ type: s.type === TEXT ? null : s.type, checked: s.checked ? true : null, line: null });
export const isLine = (said: Said | undefined): boolean => said?.line === true;
export const shownBy = (said: Said | undefined): Shown => ({ type: typeof said?.type === "string" ? said.type : TEXT, checked: said?.checked === true });

export const bodyOf = (doc: Y.Doc): Y.Text => doc.getText("body");
const firstMap = (doc: Y.Doc): Y.Map<unknown> => doc.getMap("first");
export const firstOf = (doc: Y.Doc): Shown => shownBy({ type: firstMap(doc).get("type"), checked: firstMap(doc).get("checked") });
export function setFirst(doc: Y.Doc, s: Shown): void {
  const m = firstMap(doc);
  const was = firstOf(doc);
  if (was.type !== s.type) m.set("type", s.type);
  if (was.checked !== s.checked) m.set("checked", s.checked);
}
/** Hears the first block becoming something else. */
export function onFirst(doc: Y.Doc, fn: (origin: unknown) => void): () => void {
  const m = firstMap(doc);
  const heard = (_: unknown, t: Y.Transaction) => { fn(t.origin); };
  m.observe(heard);
  return () => { m.unobserve(heard); };
}

/** A piece of what's inserted: words, or a line break with what it says. */
export interface Piece {
  insert: string;
  attributes: Said;
}
export const pieces = (text: string, breakAt: (index: number) => Said): Piece[] => {
  const out: Piece[] = [];
  let from = 0;
  for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", from)) {
    if (at > from) out.push({ insert: text.slice(from, at), attributes: {} });
    out.push({ insert: "\n", attributes: breakAt(at) });
    from = at + 1;
  }
  if (from < text.length) out.push({ insert: text.slice(from), attributes: {} });
  return out;
};

export interface Break extends Shown {
  /** Where the line break is that starts the block; -1 for the first, which has none. */
  readonly at: number;
}

/** Where each block starts and what it is, in order. There's always a first. */
export function breaksIn(doc: Y.Doc): Break[] {
  const out: Break[] = [{ at: -1, ...firstOf(doc) }];
  let at = 0;
  for (const op of bodyOf(doc).toDelta() as { insert: unknown; attributes?: Said }[]) {
    if (typeof op.insert !== "string") {
      at += 1;
      continue;
    }
    if (!isLine(op.attributes)) for (let i = op.insert.indexOf("\n"); i >= 0; i = op.insert.indexOf("\n", i + 1)) out.push({ at: at + i, ...shownBy(op.attributes) });
    at += op.insert.length;
  }
  return out;
}

export function blocksIn(doc: Y.Doc): Block[] {
  const text = bodyOf(doc).toJSON();
  return breaksIn(doc).map((b, i, all) => ({ type: b.type, checked: b.checked, text: text.slice(b.at + 1, all[i + 1]?.at ?? text.length) }));
}

/** Puts blocks after those there are. A page with nothing on it begins with them. */
export function addBlocks(doc: Y.Doc, blocks: readonly Block[]): void {
  const body = bodyOf(doc);
  const empty = body.length === 0 && sameShown(firstOf(doc), PLAIN);
  doc.transact(() => {
    const ops: ({ retain: number } | Piece)[] = body.length === 0 ? [] : [{ retain: body.length }];
    blocks.forEach((b, i) => {
      if (i === 0 && empty) setFirst(doc, b);
      else ops.push({ insert: "\n", attributes: saidOf(b) });
      ops.push(...pieces(b.text, () => LINE));
    });
    body.applyDelta(ops);
  });
}
