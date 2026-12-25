/**
 * A page's text as typed blocks. The page is one text that everyone writes in (`body`), so what's
 * typed, split, joined and deleted at once by several people merges as it does in any text. A line
 * break starts a block, and carries what the block is as formatting, so the text holds only words.
 * One inside a block says `line`. The first block has no line break before it; what it is stands in
 * the map `first`.
 *
 * A line break is only formatted as it's written. What a block becomes later stands in the map
 * `blocks`, by its line break, as others writing beside it would otherwise get the formatting too.
 *
 * Blocks are drawn in the order they have in the text, except for those that were moved. A moved
 * block's words stay where they are, so that whoever is typing in it goes on doing so: where it's
 * drawn is marked by a slot, an embed in the text, and the block says which slot is its. Of two who
 * move it at once, one has the last say. A slot is a place in the text like any other, so what's
 * written, split or put beside it at the same time stays beside it.
 *
 * Two blocks that are drawn one after the other, but aren't neighbors in the text, are joined by the
 * second saying that it goes on from whatever is drawn before it (`+`).
 */
import * as Y from "yjs";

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

type Said = Readonly<Record<string, unknown>>;
const LINE: Said = { line: true };
const saidOf = (s: Shown): Said => ({ ...(s.type === TEXT ? {} : { type: s.type }), ...(s.checked ? { checked: true } : {}) });

const bodyOf = (doc: Y.Doc): Y.Text => doc.getText("body");
const firstOf = (doc: Y.Doc): Y.Map<unknown> => doc.getMap("first");
/**
 * By a line break's id and one of `type`, `checked` and `at`, with a space between. One that was taken
 * out and brought back is another to Yjs: `as` says of it which one it stands for, and `by` says of
 * that one which it is now. Two people may each bring back the same one. Then `by` has the say, and
 * the other is a block of its own, which begins as it was then: `was`.
 */
const saidLater = (doc: Y.Doc): Y.Map<unknown> => doc.getMap("blocks");
/** All that a page is kept in. */
export const pageIn = (doc: Y.Doc) => [bodyOf(doc), firstOf(doc), saidLater(doc)] as const;

/** Letters that stand together in the text, `at` where in it. */
export interface Run {
  readonly at: number;
  readonly text: string;
}

/** What's between two line breaks that start blocks. */
export interface Part extends Shown {
  /** The id of the line break before it, or of the one that stands for; `first` for the first, which has none. */
  readonly id: string;
  /** The id Yjs has for the line break that's there. */
  readonly br: string;
  /** Where that line break is in the text; -1 for the first. */
  readonly at: number;
  /** Which it is among the parts in the text, from 0. */
  readonly nth: number;
  /** Where it says it's drawn: a slot, or nothing for where it stands in the text; after a `+` where it goes on from what's before. */
  readonly place: string;
  readonly runs: readonly Run[];
  readonly size: number;
}

interface Slot {
  readonly id: string;
  readonly at: number;
  /** Whether what's in it is drawn before everything that stands in the text. */
  readonly top: boolean;
}

/** A block as it's drawn: `from` and `to` are of its words among all that's drawn, with a line break between blocks. */
export interface Drawn extends Shown {
  readonly id: string;
  readonly parts: readonly [Part, ...Part[]];
  readonly from: number;
  readonly to: number;
}

export interface Page {
  readonly blocks: readonly Drawn[];
  /** In the order of the text. */
  readonly parts: readonly Part[];
  readonly slots: ReadonlyMap<string, Slot>;
  /** The slots that stand in each part, by which it is. */
  readonly within: ReadonlyMap<number, readonly Slot[]>;
  readonly length: number;
}

const slotOf = (p: Part): string => (p.place.startsWith("+") ? p.place.slice(1) : p.place);
const text = (runs: readonly Run[]): string => (runs.length === 1 ? (runs[0]?.text ?? "") : runs.map((r) => r.text).join(""));
export const textOf = (b: Drawn): string => b.parts.map((p) => text(p.runs)).join("");

type Kind = "type" | "checked" | "at";
/** The one a line break stands for, or itself. */
function standing(later: Y.Map<unknown>, br: string): string {
  const as = later.get(`${br} as`);
  return typeof as === "string" && later.get(`${as} by`) === br ? as : br;
}
const saidOfIt = (later: Y.Map<unknown>, id: string, what: Kind): unknown => later.get(`${id} ${what}`) ?? (later.get(`${id} was`) as Said | undefined)?.[what];

export function readPage(doc: Y.Doc): Page {
  const [body, first, later] = pageIn(doc);
  const parts: Part[] = [];
  const slots = new Map<string, Slot>();
  const within = new Map<number, Slot[]>();
  let begun = { id: "first", br: "first", at: -1, type: first.get("type"), checked: first.get("checked"), place: first.get("at") };
  let runs: Run[] = [];
  let size = 0;
  const end = () => {
    const { id, br, at, type, checked, place } = begun;
    parts.push({ id, br, at, nth: parts.length, type: typeof type === "string" ? type : TEXT, checked: checked === true, place: typeof place === "string" ? place : "", runs, size });
  };
  const write = (at: number, words: string) => {
    if (words === "") return;
    size += words.length;
    const last = runs.at(-1);
    if (last !== undefined && last.at + last.text.length === at) runs[runs.length - 1] = { at: last.at, text: last.text + words };
    else runs.push({ at, text: words });
  };
  const said: Record<string, unknown> = {};
  let at = 0;
  for (let item = body._start; item !== null; item = item.right) {
    if (item.deleted) continue;
    const { content } = item;
    if (content instanceof Y.ContentFormat) {
      said[content.key] = content.value;
    } else if (content instanceof Y.ContentString) {
      const { str } = content;
      let from = 0;
      if (said.line !== true) {
        for (let i = str.indexOf("\n"); i >= 0; i = str.indexOf("\n", from)) {
          write(at + from, str.slice(from, i));
          end();
          const br = `${String(item.id.client)}:${String(item.id.clock + i)}`;
          const id = later.size === 0 ? br : standing(later, br);
          const now = (what: Kind) => (later.size === 0 ? undefined : saidOfIt(later, id, what)) ?? said[what];
          begun = { id, br, at: at + i, type: now("type"), checked: now("checked"), place: now("at") };
          runs = [];
          size = 0;
          from = i + 1;
        }
      }
      write(at + from, from === 0 ? str : str.slice(from));
      at += str.length;
    } else {
      if (content instanceof Y.ContentEmbed) {
        const { slot, top } = content.embed as { slot?: unknown; top?: unknown };
        if (typeof slot === "string") {
          const s = { id: slot, at, top: top === true };
          slots.set(slot, s);
          within.set(parts.length, [...(within.get(parts.length) ?? []), s]);
        }
      }
      at += item.length;
    }
  }
  end();

  const drawn: Part[] = [];
  if (slots.size === 0) drawn.push(...parts);
  else {
    const moved = new Map<string, Part[]>();
    for (const p of parts) if (slots.has(slotOf(p))) moved.set(slotOf(p), [...(moved.get(slotOf(p)) ?? []), p]);
    for (const s of slots.values()) if (s.top) drawn.push(...(moved.get(s.id) ?? []));
    for (const p of parts) {
      if (!slots.has(slotOf(p))) drawn.push(p);
      for (const s of within.get(p.nth) ?? []) if (!s.top) drawn.push(...(moved.get(s.id) ?? []));
    }
  }
  const blocks: Drawn[] = [];
  let from = 0;
  for (let i = 0; i < drawn.length; ) {
    const head = drawn[i++];
    if (head === undefined) break;
    const all: [Part, ...Part[]] = [head];
    let to = from + head.size;
    for (let p = drawn[i]; p?.place.startsWith("+") === true; p = drawn[++i]) {
      all.push(p);
      to += p.size;
    }
    blocks.push({ id: head.id, type: head.type, checked: head.checked, parts: all, from, to });
    from = to + 1;
  }
  return { blocks, parts, slots, within, length: at };
}

/**
 * The page after `gone` letters at a place in the text were taken out and others put there, and where
 * that is among what's drawn. This is what `readPage` would give, without reading it all, for words
 * within one block; undefined where it's more than that.
 */
export function rewritten(page: Page, at: number, gone: number, words: string): { page: Page; from: number } | undefined {
  if (words.includes("\n")) return undefined;
  let low = 0;
  let high = page.parts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((page.parts[mid]?.at ?? 0) < at) low = mid;
    else high = mid - 1;
  }
  const part = page.parts[low];
  if (part === undefined) return undefined;
  const by = words.length - gone;
  const shifted = (r: Run): Run => ({ at: r.at + by, text: r.text });
  let before = 0;
  let n = 0;
  for (let r = part.runs[n]; r !== undefined && r.at + r.text.length < at; r = part.runs[++n]) before += r.text.length;
  const run = part.runs[n];
  let runs: Run[];
  if (run !== undefined && run.at <= at && at + gone <= run.at + run.text.length) {
    const into = at - run.at;
    before += into;
    const text = run.text.slice(0, into) + words + run.text.slice(into + gone);
    runs = [...part.runs.slice(0, n), ...(text === "" ? [] : [{ at: run.at, text }]), ...part.runs.slice(n + 1).map(shifted)];
  } else if (gone === 0 && at === part.at + 1) {
    runs = [...(words === "" ? [] : [{ at, text: words }]), ...part.runs.map(shifted)];
  } else return undefined;
  const parts = by === 0 ? page.parts.slice() : page.parts.map((p) => (p.nth <= low ? p : { ...p, at: p.at + by, runs: p.runs.map(shifted) }));
  parts[low] = { ...part, runs, size: part.size + by };
  let { slots, within } = page;
  if (slots.size > 0 && by !== 0) {
    const moved = new Map([...slots].map(([id, s]) => [id, s.at < at + gone ? s : { ...s, at: s.at + by }]));
    slots = moved;
    within = new Map([...within].map(([i, all]) => [i, all.map((s) => moved.get(s.id) ?? s)]));
  }
  let from = 0;
  let start = 0;
  const blocks = page.blocks.map((b) => {
    const size = b.to - b.from;
    const i = b.parts.findIndex((p) => p.nth === low);
    if (i >= 0) start = b.from + b.parts.slice(0, i).reduce((sum, p) => sum + p.size, 0);
    // Neither it nor where it stands is another.
    const same = i < 0 && from === b.from && b.parts.every((p) => p.nth < low);
    const [head, ...rest] = b.parts;
    const now = (p: Part): Part => parts[p.nth] ?? p;
    const out = same ? b : { ...b, parts: [now(head), ...rest.map(now)] as const, from, to: from + size + (i < 0 ? 0 : by) };
    from = out.to + 1;
    return out;
  });
  return { page: { blocks, parts, slots, within, length: page.length + by }, from: start + before };
}

/** Which block a place among what's drawn is in. */
export function blockAt(page: Page, pos: number): number {
  let low = 0;
  let high = page.blocks.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((page.blocks[mid]?.from ?? 0) <= pos) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** Where in the text a place so far into a block is, and in which of its parts: between two, at the end of the earlier. */
export function placeIn(b: Drawn, offset: number): { part: Part; at: number } {
  let left = offset;
  let part: Part = b.parts[0];
  for (const p of b.parts) {
    part = p;
    if (left <= p.size) break;
    left -= p.size;
  }
  return { part, at: placeInPart(part, left) };
}
function placeInPart(p: Part, offset: number): number {
  let left = Math.min(offset, p.size);
  for (const r of left === 0 ? [] : p.runs) {
    if (left <= r.text.length) return r.at + left;
    left -= r.text.length;
  }
  return p.at + 1;
}

/** Where a place in the text is among what's drawn. */
export function drawnAt(page: Page, at: number): number {
  for (const b of page.blocks) {
    let from = b.from;
    for (const p of b.parts) {
      let into = from;
      if (at === p.at + 1) return from;
      for (const r of p.runs) {
        if (at > r.at && at <= r.at + r.text.length) return into + at - r.at;
        into += r.text.length;
      }
      from += p.size;
    }
  }
  return 0;
}

// --- Changing it. Each of these is to be done in a transaction of the document, on the page as it is. ---

const newSlot = (): string => Math.random().toString(36).slice(2, 12);

function setPlace(doc: Y.Doc, p: Part, place: string): void {
  if (p.id === "first") firstOf(doc).set("at", place);
  else saidLater(doc).set(`${p.id} at`, place);
}

/** Says of a block what it is now. */
export function setShown(doc: Y.Doc, p: Part, to: Shown): void {
  const [map, by] = p.id === "first" ? [firstOf(doc), ""] : [saidLater(doc), `${p.id} `];
  if (p.type !== to.type) map.set(`${by}type`, to.type);
  if (p.checked !== to.checked) map.set(`${by}checked`, to.checked);
}

/** Says of a line break that was brought back which one it stands for. */
export function standsFor(doc: Y.Doc, br: string, id: string): void {
  const later = saidLater(doc);
  const was: Record<string, unknown> = {};
  for (const what of ["type", "checked", "at"] as const) {
    const v = saidOfIt(later, id, what);
    if (v !== undefined) was[what] = v;
  }
  later.set(`${br} as`, id);
  later.set(`${id} by`, br);
  later.set(`${br} was`, was);
}

interface Spot {
  readonly at: number;
  readonly top: boolean;
}
/** Where a slot has to be for what's in it to be drawn right after a part. */
function after(page: Page, p: Part): Spot {
  const own = page.slots.get(slotOf(p));
  if (own !== undefined) return { at: own.at + 1, top: own.top };
  const next = page.within.get(p.nth)?.find((s) => !s.top);
  return { at: next?.at ?? page.parts[p.nth + 1]?.at ?? page.length, top: false };
}
/** The same for right before the part that's drawn first. */
function before(page: Page, p: Part): Spot {
  const own = page.slots.get(slotOf(p));
  if (own !== undefined) return { at: own.at, top: own.top };
  return p.id === "first" ? { at: 0, top: true } : { at: p.at, top: false };
}
const addSlot = (doc: Y.Doc, id: string, spot: Spot): void => { bodyOf(doc).insertEmbed(spot.at, { slot: id, ...(spot.top ? { top: true } : {}) }, {}); };

/** Writes words into the text; a line break in them is one inside a block. */
export function write(doc: Y.Doc, at: number, words: string): void {
  const body = bodyOf(doc);
  let to = at;
  words.split("\n").forEach((line, i) => {
    if (i > 0) body.insert(to++, "\n", LINE);
    if (line !== "") body.insert(to, line, {});
    to += line.length;
  });
}

/** Takes out what's drawn from one place to another, joining the blocks at its ends. */
export function cut(doc: Y.Doc, page: Page, from: number, to: number): void {
  const [start, end] = [blockAt(page, from), blockAt(page, to)];
  const gone: { at: number; length: number }[] = [];
  let last: Part | undefined;
  for (const b of page.blocks.slice(start, end + 1)) {
    const [head] = b.parts;
    if (last !== undefined) {
      if (head.nth === last.nth + 1) gone.push({ at: head.at, length: 1 });
      else setPlace(doc, head, `+${slotOf(head)}`);
    }
    last = b.parts.at(-1) ?? head;
    let into = b.from;
    for (const p of b.parts) {
      for (const r of p.runs) {
        const [a, z] = [Math.max(from, into), Math.min(to, into + r.text.length)];
        if (z > a) gone.push({ at: r.at + a - into, length: z - a });
        into += r.text.length;
      }
    }
  }
  // Not with Yjs's `delete`, which doesn't know what formatting it's in, and may take out where a line break's ends.
  const ops: ({ retain: number } | { delete: number })[] = [];
  let at = 0;
  for (const g of gone.sort((a, b) => a.at - b.at)) {
    if (g.at > at) ops.push({ retain: g.at - at });
    ops.push({ delete: g.length });
    at = g.at + g.length;
  }
  if (ops.length > 0) bodyOf(doc).applyDelta(ops);
}

/** Starts a block so far into another, which what comes after goes to. Gives where its line break is in the text. */
export function splitAt(doc: Y.Doc, page: Page, b: Drawn, offset: number, shown: Shown): number {
  // At the end, after all its parts, also those without words.
  const last = b.parts.at(-1) ?? b.parts[0];
  const { part, at } = offset === b.to - b.from ? { part: last, at: placeInPart(last, last.size) } : placeIn(b, offset);
  const spot = after(page, part);
  // It's drawn after the part it's split from as it is, where that one is drawn where it stands and nothing is drawn between.
  if (!page.slots.has(slotOf(part)) && spot.at >= at) {
    bodyOf(doc).insert(at, "\n", saidOf(shown));
    return at;
  }
  const id = newSlot();
  bodyOf(doc).insert(at, "\n", { ...saidOf(shown), at: id });
  addSlot(doc, id, { ...spot, at: spot.at > at ? spot.at + 1 : spot.at });
  return spot.at > at ? at : at + 1;
}

/** Puts an empty block before another, which keeps its line break, so that whoever writes in it or moves it still has that one. */
export function splitBefore(doc: Y.Doc, page: Page, b: Drawn, shown: Shown): void {
  const [head] = b.parts;
  if (head.id === "first") {
    splitAt(doc, page, b, 0, b);
    setShown(doc, head, shown);
    return;
  }
  const own = page.slots.get(slotOf(head));
  if (own === undefined) {
    bodyOf(doc).insert(head.at, "\n", saidOf(shown));
    return;
  }
  const id = newSlot();
  bodyOf(doc).insert(head.at, "\n", { ...saidOf(shown), at: id });
  addSlot(doc, id, { top: own.top, at: own.at >= head.at ? own.at + 1 : own.at });
}

/** Draws parts right after another, the first as a block unless it's to go on from there. */
function putParts(doc: Y.Doc, parts: readonly Part[], spot: Spot, joined: boolean): void {
  parts.forEach((p, i) => {
    const id = newSlot();
    addSlot(doc, id, { ...spot, at: spot.at + i });
    setPlace(doc, p, `${i > 0 || joined ? "+" : ""}${id}`);
  });
}

/** Draws a block right before or after another. */
export function move(doc: Y.Doc, page: Page, moving: Drawn, target: Drawn, below: boolean): void {
  const others = page.blocks.filter((b) => b !== moving);
  const above = below ? target : others[others.indexOf(target) - 1];
  const last = above?.parts.at(-1);
  putParts(doc, moving.parts, last === undefined ? before(page, target.parts[0]) : after(page, last), false);
}

/** Takes a block out; the last one is emptied. */
export function remove(doc: Y.Doc, page: Page, i: number): void {
  const [b, next] = [page.blocks[i], page.blocks[i + 1]];
  if (b === undefined) return;
  if (i > 0) {
    cut(doc, page, b.from - 1, b.to);
    return;
  }
  const [head] = b.parts;
  const follows = next?.parts[0];
  if (next !== undefined && follows !== undefined && (b.parts.length > 1 || follows.nth !== head.nth + 1)) {
    // What others write in it meanwhile is then at the end of the next.
    putParts(doc, b.parts, after(page, next.parts.at(-1) ?? follows), true);
    cut(doc, page, b.from, b.to);
    return;
  }
  setShown(doc, head, follows ?? PLAIN);
  cut(doc, page, b.from, next?.from ?? b.to);
}

/** The first that's drawn may say that it goes on from what was before it when there was something. Nothing is put before it as long as it does. */
export function stand(doc: Y.Doc, page: Page): boolean {
  const head = page.blocks[0]?.parts[0];
  if (head?.place.startsWith("+") !== true) return false;
  setPlace(doc, head, slotOf(head));
  return true;
}

/** What's on a page, in the order it's drawn. */
export const blocksIn = (doc: Y.Doc): Block[] => readPage(doc).blocks.map((b) => ({ type: b.type, checked: b.checked, text: textOf(b) }));

/** Puts blocks after those there are. A page with nothing on it begins with them. */
export function addBlocks(doc: Y.Doc, blocks: readonly Block[]): void {
  doc.transact(() => {
    const body = bodyOf(doc);
    const { blocks: there } = readPage(doc);
    const [only] = there;
    const empty = there.length === 1 && only !== undefined && only.from === only.to && sameShown(only, PLAIN) ? only : undefined;
    const ops: ({ retain: number } | { insert: string; attributes: Said })[] = [];
    const put = (words: string) => {
      words.split("\n").forEach((line, i) => {
        if (i > 0) ops.push({ insert: "\n", attributes: LINE });
        if (line !== "") ops.push({ insert: line, attributes: {} });
      });
    };
    const rest = empty === undefined ? blocks : blocks.slice(1);
    const [begins] = blocks;
    if (empty !== undefined && begins !== undefined) {
      setShown(doc, empty.parts[0], begins);
      write(doc, placeIn(empty, 0).at, begins.text);
    }
    if (body.length > 0) ops.push({ retain: body.length });
    for (const b of rest) {
      ops.push({ insert: "\n", attributes: saidOf(b) });
      put(b.text);
    }
    if (rest.length > 0) body.applyDelta(ops);
  });
}
