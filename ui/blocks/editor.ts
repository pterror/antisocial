/**
 * An editor over a page's blocks (`blocks.ts`): its text is what the page draws, in that order. What's
 * typed goes into the page as it's typed. What's done to whole blocks is done to the page, and comes
 * into the editor as what others do does, without moving where one is writing. Taking back is the
 * page's too, as only there is it known what was one's own after others wrote or moved something.
 */
import { Annotation, EditorSelection, EditorState, Facet, Prec, StateEffect, StateField, type Extension, type SelectionRange, type Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin } from "@codemirror/view";
import * as Y from "yjs";
import { blockAt, cut, drawnAt, move, pageIn, placeIn, readPage, remove, rewritten, setShown, splitAt, splitBefore, stand, standsFor, textOf, write, type Page, type Shown } from "./blocks.ts";

/** A block where it is in the editor's text: its words are from `from` to `to`. */
export interface Segment extends Shown {
  readonly key: string;
  readonly from: number;
  readonly to: number;
}

/** Said of a change that's in the page already. */
const there = Annotation.define<boolean>();
/** The blocks as they are after a change. */
const laid = StateEffect.define<readonly Segment[]>();

const laidOut = (page: Page): readonly Segment[] => page.blocks.map((b) => ({ key: b.id, type: b.type, checked: b.checked, from: b.from, to: b.to }));

/** Typing leaves the blocks in their order: those whose line break is taken out are gone, the one before each has the rest of it. */
function typed(was: readonly Segment[], tr: Transaction): readonly Segment[] {
  const starts: Segment[] = [];
  let i = 0;
  let by = 0;
  const until = (end: number) => {
    for (let s = was[i]; s !== undefined && s.from - 1 < end; s = was[++i]) starts.push(by === 0 ? s : { ...s, from: s.from + by });
  };
  tr.changes.iterChanges((fromA, toA, _, toB) => {
    until(fromA);
    while ((was[i]?.from ?? Infinity) - 1 < toA) i++;
    by = toB - toA;
  });
  until(Infinity);
  return starts.map((s, n) => {
    const to = (starts[n + 1]?.from ?? tr.newDoc.length + 1) - 1;
    return s.to === to ? s : { ...s, to };
  });
}

const field = StateField.define<readonly Segment[]>({
  create: () => [],
  update: (was, tr) => {
    for (const e of tr.effects) if (e.is(laid)) return e.value;
    return tr.docChanged ? typed(was, tr) : was;
  },
});

/** The last of a list in order that starts at or before `at`; -1 where none does. */
function lastBy<T>(all: readonly T[], start: (x: T) => number, at: number): number {
  let low = -1;
  let high = all.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    const x = all[mid];
    if (x !== undefined && start(x) <= at) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** The blocks, in order. There's always one. */
export const segmentsOf = (state: EditorState): readonly Segment[] => state.field(field);
/** Which block, counted from 0, a place in the text is in. */
export const indexAt = (state: EditorState, pos: number): number => Math.max(0, lastBy(segmentsOf(state), (s) => s.from, pos));
export const segmentAt = (state: EditorState, pos: number): Segment => segmentsOf(state)[indexAt(state, pos)] ?? { key: "", type: "text", checked: false, from: 0, to: state.doc.length };
export const segmentOf = (state: EditorState, key: string): Segment | undefined => segmentsOf(state).find((s) => s.key === key);
/** Whether the blocks, or what they are, are the same in two states. */
export const sameBlocks = (a: EditorState, b: EditorState): boolean => a.field(field) === b.field(field);

// --- From the page into the editor ---

type Delta = readonly { insert?: unknown; delete?: number; retain?: number; attributes?: object }[];
/** Letters that stayed, `len` of them: where they were in the page's text and where they are. */
interface Stayed {
  readonly was: number;
  readonly now: number;
  readonly len: number;
}
const ALL: readonly Stayed[] = [{ was: 0, now: 0, len: Infinity }];
/** What stayed over some changes, after another one. */
function stayed(before: readonly Stayed[], delta: Delta): readonly Stayed[] {
  const out: Stayed[] = [];
  let was = 0;
  let now = 0;
  for (const op of delta) {
    if (op.retain !== undefined) {
      out.push({ was, now, len: op.retain });
      was += op.retain;
      now += op.retain;
    } else if (op.delete !== undefined) was += op.delete;
    else now += typeof op.insert === "string" ? op.insert.length : 1;
  }
  out.push({ was, now, len: Infinity });
  if (before === ALL) return out;
  return before.flatMap((a) => out.flatMap((b) => {
    const from = Math.max(a.now, b.was);
    const to = Math.min(a.now + a.len, b.was + b.len);
    return to > from ? [{ was: a.was + from - a.now, now: b.now + from - b.was, len: to - from }] : [];
  }));
}

/** A piece of what's to be in the editor: letters that are in it already, from `from`, or new ones, where that's -1. */
interface Piece {
  readonly from: number;
  len: number;
  text: string;
  /** Where it goes. */
  at: number;
  /** Whether it stays where it is while the others are put around it. */
  stays: boolean;
}
interface Edit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/** What the editor has to change to go from one page to another, and, where that moves something, where a place in it is then. */
function difference(was: Page, now: Page, kept: readonly Stayed[], state: EditorState): { changes: Edit[]; place: ((pos: number) => number) | null } {
  /** The page's letters as they were, with where the editor has them. */
  const had: { at: number; from: number; len: number }[] = [];
  const old = new Map<string, number>();
  was.blocks.forEach((b, i) => {
    if (i > 0) old.set(b.id, b.from - 1);
    let { from } = b;
    for (const p of b.parts) {
      for (const r of p.runs) {
        had.push({ at: r.at, from, len: r.text.length });
        from += r.text.length;
      }
    }
  });
  if (was.slots.size > 0) had.sort((a, b) => a.at - b.at);

  const pieces: Piece[] = [];
  const stay = (from: number, len: number) => {
    const last = pieces.at(-1);
    if (last !== undefined && last.from >= 0 && last.from + last.len === from) last.len += len;
    else pieces.push({ from, len, text: "", at: 0, stays: true });
  };
  const add = (text: string) => {
    const last = pieces.at(-1);
    if (last !== undefined && last.from < 0) {
      last.text += text;
      last.len += text.length;
    } else if (text !== "") pieces.push({ from: -1, len: text.length, text, at: 0, stays: false });
  };
  now.blocks.forEach((b, i) => {
    if (i > 0) {
      const br = old.get(b.id);
      if (br === undefined) add("\n");
      else stay(br, 1);
    }
    for (const p of b.parts) {
      for (const r of p.runs) {
        const end = r.at + r.text.length;
        for (let at = r.at; at < end; ) {
          const k = lastBy(kept, (x) => x.now, at);
          const same = kept[k];
          let to = Math.min(end, kept[k + 1]?.now ?? end);
          if (same !== undefined && at < same.now + same.len) {
            to = Math.min(end, same.now + same.len);
            const before = at - same.now + same.was;
            const n = lastBy(had, (x) => x.at, before);
            const run = had[n];
            if (run !== undefined && before < run.at + run.len) {
              const len = Math.min(to - at, run.at + run.len - before);
              stay(run.from + before - run.at, len);
              at += len;
              continue;
            }
            // It was there and wasn't drawn, as when a slot was all that stood here.
            to = Math.min(to, at + (had[n + 1]?.at ?? Infinity) - before);
          }
          add(r.text.slice(at - r.at, to - r.at));
          at = to;
        }
      }
    }
  });

  let at = 0;
  let last = -1;
  let ordered = true;
  for (const p of pieces) {
    p.at = at;
    at += p.len;
    if (p.from < 0) continue;
    if (p.from < last) ordered = false;
    last = p.from;
  }
  if (!ordered) mostInOrder(pieces);
  const changes: Edit[] = [];
  let from = 0;
  let insert = "";
  const upTo = (to: number) => {
    if (to > from || insert !== "") changes.push({ from, to, insert });
    insert = "";
  };
  for (const p of pieces) {
    if (!p.stays) {
      insert += p.from < 0 ? p.text : state.sliceDoc(p.from, p.from + p.len);
      continue;
    }
    upTo(p.from);
    from = p.from + p.len;
  }
  upTo(state.doc.length);
  if (ordered) return { changes, place: null };
  const letter = (pos: number) => {
    const p = pieces.find((x) => x.from >= 0 && x.from <= pos && pos < x.from + x.len);
    return p === undefined ? undefined : p.at + pos - p.from;
  };
  return { changes, place: (pos) => {
    // Beside the letter it was after, or else before, in its block; or in what's left of that.
    const b = was.blocks[blockAt(was, pos)];
    const left = b !== undefined && pos > b.from ? letter(pos - 1) : undefined;
    if (left !== undefined) return left + 1;
    const right = b !== undefined && pos < b.to ? letter(pos) : undefined;
    return right ?? now.blocks.find((x) => x.id === b?.id)?.from ?? state.changes(changes).mapPos(pos, 1);
  } };
}

/** Of pieces that were in another order, lets those stay that are in order and have the most letters; the others are taken out and put in again. */
function mostInOrder(pieces: readonly Piece[]): void {
  const old = pieces.filter((p) => p.from >= 0);
  const best: { len: number; before: number }[] = [];
  let end = -1;
  old.forEach((p, i) => {
    let len = 0;
    let before = -1;
    for (let j = 0; j < i; j++) {
      const b = best[j];
      if (b !== undefined && b.len > len && (old[j]?.from ?? 0) < p.from) {
        len = b.len;
        before = j;
      }
    }
    best.push({ len: len + p.len, before });
    p.stays = false;
    if (len + p.len > (best[end]?.len ?? 0)) end = i;
  });
  for (let i = end; i >= 0; i = best[i]?.before ?? -1) {
    const p = old[i];
    if (p !== undefined) p.stays = true;
  }
}

/** Somebody else's typing in one place, which is most of what comes: what it does to the page and the editor. Undefined where it's anything else. */
function typedElsewhere(was: Page, delta: Delta): { page: Page; changes: Edit[] } | undefined {
  let at = 0;
  let gone = 0;
  let words = "";
  for (const [i, op] of delta.entries()) {
    if (op.retain !== undefined && i === 0 && op.attributes === undefined) at = op.retain;
    else if (op.delete !== undefined && gone === 0) gone = op.delete;
    else if (typeof op.insert === "string" && words === "") words = op.insert;
    else return undefined;
  }
  if (gone === 0 && words === "") return undefined;
  const now = rewritten(was, at, gone, words);
  return now === undefined ? undefined : { page: now.page, changes: [{ from: now.from, to: now.from + gone, insert: words }] };
}

// --- From the editor into the page ---

/** What was so before a run of changes that's taken back together. */
interface Before {
  /** The line breaks that were taken out, by the ids Yjs has for them, and those they were or stood for. */
  readonly gone: Map<string, string>;
  readonly selection: readonly Y.RelativePosition[];
}
const BEFORE = "before";
/** How long a pause ends what's taken back together, in ms. */
const PAUSE_MS = 500;

interface Change {
  /** What it does to the page as it is. Done in a transaction. */
  readonly do: (doc: Y.Doc, page: Page) => void;
  /** Where the cursor is to be after it. */
  readonly select?: (page: Page) => number | undefined;
  readonly spec?: TransactionSpec;
  /** Whether it's taken back by itself. */
  readonly apart?: boolean;
}

interface Writing {
  readonly change: (view: EditorView, c: Change) => void;
  readonly back: (view: EditorView, how: "undo" | "redo") => void;
}
const writing = Facet.define<Writing, Writing | undefined>({ combine: (all) => all[0] });
const change = (view: EditorView, c: Change): void => { view.state.facet(writing)?.change(view, c); };

/** Takes back the last thing one did, whatever others did since. */
export const undo = (view: EditorView): boolean => {
  view.state.facet(writing)?.back(view, "undo");
  return true;
};
export const redo = (view: EditorView): boolean => {
  view.state.facet(writing)?.back(view, "redo");
  return true;
};

const drawn = (page: Page, key: string) => page.blocks.find((b) => b.id === key);

/** Makes a block something else, first taking out what's from `from` to `to` in it: what was typed for that. */
export function turn(view: EditorView, key: string, to: Shown, o: { without?: { from: number; to: number }; at?: "end"; userEvent?: string } = {}): void {
  change(view, {
    do: (doc, page) => {
      const b = drawn(page, key);
      if (b === undefined) return;
      setShown(doc, b.parts[0], to);
      if (o.without !== undefined) cut(doc, page, o.without.from, o.without.to);
    },
    select: (page) => (o.at === "end" ? drawn(page, key)?.to : undefined),
    spec: { userEvent: o.userEvent ?? "input" },
    apart: true,
  });
}

/** Splits the block that holds the selection, or takes the selection out and splits what's left: what comes after is a block that's `next`. */
export function split(view: EditorView, next: (was: Shown) => Shown): void {
  const { from, to, empty } = view.state.selection.main;
  const s = segmentAt(view.state, from);
  const shown = next(s);
  const nth = indexAt(view.state, from);
  change(view, {
    do: (doc, page) => {
      if (!empty) cut(doc, page, from, to);
      const now = empty ? page : readPage(doc);
      const b = now.blocks[nth];
      if (b === undefined) return;
      // At a block's start, the new one is the empty one before it.
      if (empty && from === s.from && s.to > s.from) splitBefore(doc, now, b, shown);
      else splitAt(doc, now, b, from - b.from, shown);
    },
    select: (page) => page.blocks[nth + 1]?.from,
    spec: { scrollIntoView: true, userEvent: "input" },
  });
}

/** Puts a block after another, and gives it. */
export function insertAfter(view: EditorView, key: string, block: Shown, text: string): Segment | undefined {
  const i = segmentsOf(view.state).findIndex((s) => s.key === key);
  if (i < 0) return undefined;
  change(view, {
    do: (doc, page) => {
      const b = page.blocks[i];
      if (b !== undefined) write(doc, splitAt(doc, page, b, b.to - b.from, block) + 1, text);
    },
    spec: { userEvent: "input" },
    apart: true,
  });
  return segmentsOf(view.state)[i + 1];
}

/** Takes a block out; the last one is emptied. */
export function removeBlock(view: EditorView, key: string): void {
  change(view, {
    do: (doc, page) => { remove(doc, page, page.blocks.findIndex((b) => b.id === key)); },
    spec: { userEvent: "delete" },
    apart: true,
  });
}

/** Puts a block before or after another, a selection in it going with it. */
export function moveBlock(view: EditorView, key: string, target: string, below: boolean): void {
  const all = segmentsOf(view.state);
  const i = all.findIndex((s) => s.key === key);
  const onto = all.findIndex((s) => s.key === target);
  // The last two: it's there already.
  if (i < 0 || onto < 0 || i === onto || i === onto + (below ? 1 : -1)) return;
  change(view, {
    do: (doc, page) => {
      const moving = drawn(page, key);
      const to = drawn(page, target);
      if (moving !== undefined && to !== undefined) move(doc, page, moving, to, below);
    },
    spec: { userEvent: "move" },
    apart: true,
  });
}

/**
 * Has the editor hear now where the cursor was put, which the browser tells it a moment later where
 * that wasn't by a mouse or a key it handles (a tap, a screen reader). Any change in between that
 * isn't the writer's would put the cursor back where the editor had it. To be called before such a
 * change, and not while the page's text is being changed.
 */
export const hearCursor = (view: EditorView): void => { view.dom.ownerDocument.dispatchEvent(new Event("selectionchange")); };
/** The editor changes itself 10 ms after it's gone into, too. */
const hearsOnFocus = EditorView.domEventObservers({ focus: (_, view) => { setTimeout(() => { hearCursor(view); }, 0); } });

/** The line break that stands for one taken out and brought back. */
function broughtBack(doc: Y.Doc, id: string): string | undefined {
  const [client = 0, clock = 0] = id.split(":").map(Number);
  let at = Y.createID(client, clock);
  for (let again = false; ; again = true) {
    const item: Y.Item | Y.GC = Y.getItem(doc.store, at);
    if (!(item instanceof Y.Item)) return undefined;
    if (item.redone === null) return again && !item.deleted ? `${String(at.client)}:${String(at.clock)}` : undefined;
    at = Y.createID(item.redone.client, item.redone.clock + at.clock - item.id.clock);
  }
}

type Letters = Y.UndoManager["undoStack"][number]["insertions"];
/**
 * What's still there of some letters, wherever they went, each run cut free of what's beside it. A
 * letter that was taken out and brought back is another one to Yjs. Its own taking back takes the
 * whole run that the first of them is in by now, which can have grown together with others', and
 * none of the runs that the rest are in (yjs 13.6.33).
 */
function whatIsLeft(tr: Y.Transaction, letters: Letters): Y.Item[] {
  const { store } = tr.doc;
  const runs: { id: Y.ID; len: number }[] = [];
  for (const [client, all] of letters.clients) {
    for (const run of all) {
      for (let clock = run.clock; clock < run.clock + run.len; ) {
        let id = Y.createID(client, clock);
        let len = run.clock + run.len - clock;
        let item: Y.Item | Y.GC;
        for (;;) {
          item = Y.getItem(store, id);
          const into = id.clock - item.id.clock;
          len = Math.min(len, item.length - into);
          if (!(item instanceof Y.Item) || item.redone === null) break;
          id = Y.createID(item.redone.client, item.redone.clock + into);
        }
        if (!item.deleted) runs.push({ id, len });
        clock += len;
      }
    }
  }
  return runs.map(({ id, len }) => {
    const item = Y.getItemCleanStart(tr, id);
    if (item.length > len) Y.getItemCleanStart(tr, Y.createID(id.client, id.clock + len));
    return item;
  });
}

/** The page's text, and the extension that keeps an editor starting with it and the page the same. */
export function blocksEditor(doc: Y.Doc): { doc: string; extension: Extension } {
  const all = pageIn(doc);
  const [body] = all;
  /** What one does here, and what's put right after taking something back, which isn't itself taken back. */
  const mine = {};
  const mending = {};
  /** The page as it is, read when it's first needed after a change. */
  let known: Page | undefined;
  const page = (): Page => (known ??= readPage(doc));
  /** While what's in the editor goes into the page, or the page isn't as it's to be yet, the editor doesn't follow. */
  let quiet = false;
  /** What stayed of the page's text since the editor last followed. */
  let kept = ALL;
  const past = new Y.UndoManager([...all], { trackedOrigins: new Set([mine]), captureTimeout: PAUSE_MS });
  /** Where the last typing was, as typing elsewhere is taken back by itself. */
  let typing: { from: number; to: number; adds: boolean } | undefined;

  const inText = (p: Page, pos: number): Y.RelativePosition => {
    const b = p.blocks[blockAt(p, pos)];
    return Y.createRelativePositionFromTypeIndex(body, b === undefined ? 0 : placeIn(b, pos - b.from).at, -1);
  };
  const selected = (p: Page, r: SelectionRange) => [inText(p, r.anchor), inText(p, r.head)];
  /** The line breaks that are in one page and not in the next. */
  const lost = (from: Page, to: Page): [string, string][] => {
    const left = new Set(to.parts.map((p) => p.br));
    return from.parts.filter((p) => !left.has(p.br)).map((p) => [p.br, p.id]);
  };

  /** Changes the page as something one did, remembering what taking it back needs. */
  const own = (state: EditorState, blocks: boolean, fn: () => void) => {
    const was = page();
    const selection = selected(was, state.selection.main);
    doc.transact(fn, mine);
    const item = past.undoStack.at(-1);
    if (item === undefined) return;
    if (!item.meta.has(BEFORE)) item.meta.set(BEFORE, { gone: new Map(), selection } satisfies Before);
    if (!blocks) return;
    const { gone } = item.meta.get(BEFORE) as Before;
    for (const [br, id] of lost(was, page())) gone.set(br, id);
  };

  /** Shows the page as it is in an editor that shows it as it was. */
  const follow = (view: EditorView, was: Page, spec: TransactionSpec = {}, select?: (page: Page) => EditorSelection | undefined) => {
    const now = page();
    const { changes, place } = difference(was, now, kept, view.state);
    kept = ALL;
    const { ranges, mainIndex } = view.state.selection;
    const selection = select?.(now) ?? (place === null ? undefined : EditorSelection.create(ranges.map((r) => EditorSelection.range(place(r.anchor), place(r.head))), mainIndex));
    view.dispatch({ ...spec, changes, effects: laid.of(laidOut(now)), ...(selection === undefined ? {} : { selection }), annotations: there.of(true) });
  };
  /** Does something to the page that the editor then follows at once, as one change. */
  const quietly = (view: EditorView, fn: () => void, spec: TransactionSpec | undefined, select: (page: Page) => EditorSelection | undefined) => {
    const was = page();
    quiet = true;
    try {
      fn();
    } finally {
      quiet = false;
    }
    typing = undefined;
    follow(view, was, spec, select);
  };

  const type = (tr: Transaction) => {
    const changes: Edit[] = [];
    tr.changes.iterChanges((from, to, _a, _b, inserted) => { changes.push({ from, to, insert: inserted.sliceString(0, inserted.length, "\n") }); });
    const at = page();
    const joins = changes.some((c) => c.to > c.from && blockAt(at, c.from) !== blockAt(at, c.to));
    const [only] = changes;
    const adds = changes.every((c) => c.insert !== "");
    const goesOn = !joins && changes.length === 1 && only !== undefined && typing?.adds === adds && only.from <= typing.to && only.to >= typing.from;
    if (!goesOn) past.stopCapturing();
    quiet = true;
    let after: Page | undefined;
    try {
      own(tr.startState, joins, () => {
        // From the last, so that those before are still where they were.
        for (const c of changes.toReversed()) {
          for (const [gone, insert] of [[c.to - c.from, ""], [0, c.insert]] as const) {
            if (gone === 0 && insert === "") continue;
            const now = page();
            const b = now.blocks[blockAt(now, c.from)];
            if (b === undefined) continue;
            const { at: place } = placeIn(b, c.from - b.from);
            if (gone > 0) cut(doc, now, c.from, c.to);
            else write(doc, place, insert);
            after = known = rewritten(now, place, gone, insert)?.page;
          }
        }
      });
      known = after;
    } finally {
      quiet = false;
      kept = ALL;
    }
    if (joins) past.stopCapturing();
    typing = joins || only === undefined ? undefined : { from: only.from, to: only.from + only.insert.length, adds };
  };

  const sync = ViewPlugin.define((view) => {
    let was: Page | undefined;
    let delta: Delta = [];
    const heard = (e: Y.YTextEvent) => {
      ({ delta } = e);
      kept = stayed(kept, delta);
    };
    const starts = () => { was = page(); };
    const ends = (t: Y.Transaction) => {
      if (t.changed.size === 0) return;
      known = undefined;
      if (quiet || was === undefined) return;
      const words = t.changed.size === 1 && [...t.changed.keys()].some((type) => Object.is(type, body)) ? typedElsewhere(was, delta) : undefined;
      if (words !== undefined) {
        known = words.page;
        kept = ALL;
        view.dispatch({ changes: words.changes, effects: laid.of(laidOut(known)), annotations: there.of(true) });
        return;
      }
      follow(view, was);
    };
    body.observe(heard);
    doc.on("beforeTransaction", starts);
    doc.on("afterTransaction", ends);
    return {
      update: (u) => {
        for (const tr of u.transactions) if (tr.docChanged && tr.annotation(there) !== true) type(tr);
      },
      destroy: () => {
        body.unobserve(heard);
        doc.off("beforeTransaction", starts);
        doc.off("afterTransaction", ends);
        past.destroy();
      },
    };
  });

  const edits: Writing = {
    change: (view, c) => {
      if (c.apart === true) past.stopCapturing();
      quietly(view, () => {
        own(view.state, true, () => {
          if (stand(doc, page())) known = undefined;
          c.do(doc, page());
          known = undefined;
        });
      }, c.spec, (now) => {
        const pos = c.select?.(now);
        return pos === undefined ? undefined : EditorSelection.single(pos);
      });
      if (c.apart === true) past.stopCapturing();
    },
    back: (view, how) => {
      const [from, to] = how === "undo" ? [past.undoStack, past.redoStack] : [past.redoStack, past.undoStack];
      if (view.state.readOnly || from.length === 0) return;
      const was = page();
      const selection = selected(was, view.state.selection.main);
      let before: Before | undefined;
      quietly(view, () => {
        const steps = [...from];
        const item = doc.transact((tr) => {
          // All of them, as it goes on to the one before where there's nothing left to take back.
          const left = steps.map((s) => whatIsLeft(tr, s.insertions));
          const done = how === "undo" ? past.undo() : past.redo();
          // It's over for Yjs, but what's taken out besides is to be of the same step.
          past[how === "undo" ? "undoing" : "redoing"] = true;
          for (const i of left.slice(from.length).flat()) if (!i.deleted) i.delete(tr);
          return done;
        }, past);
        past.undoing = past.redoing = false;
        known = undefined;
        before = item?.meta.get(BEFORE) as Before | undefined;
        to.at(-1)?.meta.set(BEFORE, { gone: new Map(lost(was, page())), selection } satisfies Before);
        const again = [...(before?.gone ?? [])].flatMap(([br, id]): [string, string][] => {
          const back = broughtBack(doc, br);
          return back === undefined ? [] : [[back, id]];
        });
        if (again.length > 0) doc.transact(() => { for (const [br, id] of again) standsFor(doc, br, id); }, mending);
        known = undefined;
      }, { scrollIntoView: true, userEvent: how }, (now) => {
        const [anchor, head] = (before?.selection ?? []).map((r) => {
          const at = Y.createAbsolutePositionFromRelativePosition(r, doc)?.index;
          return at === undefined ? undefined : drawnAt(now, at);
        });
        return anchor === undefined || head === undefined ? undefined : EditorSelection.single(anchor, head);
      });
    },
  };

  return {
    doc: page().blocks.map(textOf).join("\n"),
    extension: [
      field.init(() => laidOut(page())),
      writing.of(edits),
      sync,
      hearsOnFocus,
      // What's a line break in the page is one in the editor, and nothing else is.
      EditorState.lineSeparator.of("\n"),
      EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?/g, "\n")),
      // Ahead of the editor's own taking back, which would only half know what was done.
      Prec.highest([
        keymap.of([{ key: "Mod-z", run: undo, preventDefault: true }, { key: "Mod-y", mac: "Mod-Shift-z", run: redo, preventDefault: true }, { linux: "Ctrl-Shift-z", run: redo, preventDefault: true }]),
        EditorView.domEventHandlers({ beforeinput: (e, view) => {
          if (e.inputType !== "historyUndo" && e.inputType !== "historyRedo") return false;
          e.preventDefault();
          return e.inputType === "historyUndo" ? undo(view) : redo(view);
        } }),
      ]),
    ],
  };
}
