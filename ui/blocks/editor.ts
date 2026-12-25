/**
 * An editor over a page's blocks (`blocks.ts`): the editor's text is the page's, so both say the same
 * places, and beside it is kept where each block starts and what it is. What's written here goes
 * into the page as it's written, and what others write comes into the editor as they do, without
 * moving where one is writing and without becoming something one can undo.
 */
import { invertedEffects, isolateHistory } from "@codemirror/commands";
import { Annotation, EditorSelection, EditorState, StateEffect, StateField, Transaction, type ChangeSpec, type Extension, type TransactionSpec } from "@codemirror/state";
import { EditorView, ViewPlugin } from "@codemirror/view";
import type * as Y from "yjs";
import { bodyOf, breaksIn, firstOf, isLine, LINE, onFirst, pieces, PLAIN, saidAnew, saidOf, sameShown, setFirst, shownBy, TEXT, type Piece, type Said, type Shown } from "./blocks.ts";

/** A block where it is in the text: its words are from `from` to `to`. Its key is this editor's own. */
export interface Segment extends Shown {
  readonly key: string;
  readonly from: number;
  readonly to: number;
}

/** Where a block starts: the line break before it, -1 for the first. */
interface Mark extends Shown {
  readonly key: string;
  readonly at: number;
}

/** A line break deleted here, kept for when it's brought back; without a key, one inside a block. */
interface Gone extends Shown {
  readonly key: string | null;
  readonly at: number;
  readonly turn: number;
}

interface Marks {
  readonly marks: readonly Mark[];
  readonly gone: readonly Gone[];
  readonly turn: number;
}

/** How many deleted line breaks are kept. */
const KEPT = 5_000;

const elsewhere = Annotation.define<boolean>();
/** A line break that starts a block, where it is in the text after the change; or one that no longer does. */
const starts = StateEffect.define<Mark>({ map: (m, changes) => ({ ...m, at: m.at < 0 ? m.at : changes.mapPos(m.at, 1) }) });
const says = StateEffect.define<{ at: number; said: Said }>({ map: (m, changes) => ({ ...m, at: m.at < 0 ? m.at : changes.mapPos(m.at, 1) }) });
/** A block becomes something else, or takes another's place. */
const becomes = StateEffect.define<{ key: string; to: Omit<Mark, "at"> }>();
/** All blocks as they are after a change that put them in another order. */
const arranged = StateEffect.define<readonly Mark[]>();

let made = 0;
const newKey = () => `b${String(++made)}`;

/** The mark at a place among marks in order, or where it would go. */
function find(marks: readonly Mark[], at: number): { i: number; is: boolean } {
  let low = 0;
  let high = marks.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((marks[mid]?.at ?? 0) < at) low = mid + 1;
    else high = mid;
  }
  return { i: low, is: marks[low]?.at === at };
}

function breaksOf(text: string, from: number): number[] {
  const out: number[] = [];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(from + i);
  return out;
}

function update(value: Marks, tr: Transaction): Marks {
  if (!tr.docChanged && !tr.effects.some((e) => e.is(starts) || e.is(says) || e.is(becomes) || e.is(arranged))) return value;
  const turn = value.turn + 1;
  let marks = value.marks as Mark[];
  let gone = value.gone as Gone[];
  const back: { from: number; to: number; at: number[] }[] = [];
  if (tr.docChanged) {
    const ours = tr.annotation(elsewhere) !== true;
    const again = tr.isUserEvent("undo") || tr.isUserEvent("redo");
    const next: Mark[] = [];
    const lost: { at: number; gone: Omit<Gone, "at"> }[] = [];
    let i = 0;
    let by = 0;
    const until = (end: number) => {
      for (; i < marks.length; i++) {
        const m = marks[i];
        if (m === undefined || m.at >= end) return;
        next.push(by === 0 || m.at < 0 ? m : { ...m, at: m.at + by });
      }
    };
    tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
      until(fromA);
      if (toA > fromA && tr.startState.doc.lineAt(fromA).to < toA) {
        for (const at of breaksOf(tr.startState.sliceDoc(fromA, toA), fromA)) {
          const m = marks[i]?.at === at ? marks[i++] : undefined;
          if (ours) lost.push({ at, gone: m === undefined ? { key: null, ...PLAIN, turn } : { key: m.key, type: m.type, checked: m.checked, turn } });
        }
      }
      by = toB - toA;
      if (again && inserted.lines > 1) back.push({ from: fromB, to: toB, at: breaksOf(inserted.sliceString(0, inserted.length, "\n"), fromB) });
    });
    until(Infinity);
    marks = next;
    if (gone.length > 0 || lost.length > 0) {
      // In the order they'd be in if none were deleted, so that several brought back together each get what was theirs.
      gone = [...gone.map((g) => ({ at: g.at - 0.5, gone: g })), ...lost].sort((a, b) => a.at - b.at).map((x) => ({ ...x.gone, at: tr.changes.mapPos(Math.ceil(x.at), -1) })).slice(-KEPT);
    }
  }
  for (const e of tr.effects) {
    if (!e.is(becomes)) continue;
    const { key, to } = e.value;
    marks = marks.map((m) => (m.key === key ? { ...to, at: m.at } : m));
  }
  for (const b of back) {
    const there = gone.filter((g) => g.at >= b.from && g.at <= b.to);
    const newest = new Set(there.toSorted((x, y) => y.turn - x.turn).slice(0, b.at.length));
    there.filter((g) => newest.has(g)).forEach((g, n) => {
      const at = b.at[n];
      if (at !== undefined && g.key !== null) marks = put(marks, { key: g.key, type: g.type, checked: g.checked, at });
    });
    gone = gone.filter((g) => !newest.has(g));
  }
  for (const e of tr.effects) {
    if (e.is(arranged)) marks = [...e.value];
    else if (e.is(starts)) marks = put(marks, e.value);
    else if (e.is(says)) {
      const { at, said } = e.value;
      const { i, is } = find(marks, at);
      const was = is ? marks[i] : undefined;
      if (said.line === true) marks = was === undefined || at < 0 ? marks : marks.toSpliced(i, 1);
      else if (was !== undefined || said.line === null) {
        const type = said.type === undefined ? (was?.type ?? TEXT) : typeof said.type === "string" ? said.type : TEXT;
        marks = put(marks, { key: was?.key ?? newKey(), at, type, checked: said.checked === undefined ? (was?.checked ?? false) : said.checked === true });
      }
    }
  }
  return { marks: tr.effects.length > 0 || back.length > 0 ? distinct(marks) : marks, gone, turn };
}

/** What's taken back can bring a block's key to where others' changes since have left it elsewhere; the later one gets another. */
function distinct(marks: Mark[]): Mark[] {
  const keys = new Set<string>();
  let twice = false;
  for (const m of marks) {
    if (keys.has(m.key)) twice = true;
    keys.add(m.key);
  }
  if (!twice) return marks;
  keys.clear();
  return marks.map((m) => {
    const own = keys.has(m.key) ? { ...m, key: newKey() } : m;
    keys.add(own.key);
    return own;
  });
}

function put(marks: Mark[], m: Mark): Mark[] {
  const { i, is } = find(marks, m.at);
  return marks.toSpliced(i, is ? 1 : 0, m);
}

const field = StateField.define<Marks>({ create: () => ({ marks: [{ key: newKey(), at: -1, ...PLAIN }], gone: [], turn: 0 }), update });

const segments = new WeakMap<Marks, readonly Segment[]>();
/** The blocks, in order. There's always one. */
export function segmentsOf(state: EditorState): readonly Segment[] {
  const value = state.field(field);
  let all = segments.get(value);
  if (all === undefined) {
    const { marks } = value;
    all = marks.map((m, i) => ({ key: m.key, type: m.type, checked: m.checked, from: m.at + 1, to: marks[i + 1]?.at ?? state.doc.length }));
    segments.set(value, all);
  }
  return all;
}
/** Which block, counted from 0, a place in the text is in. */
export function indexAt(state: EditorState, pos: number): number {
  return Math.max(0, find(state.field(field).marks, pos).i - 1);
}
export const segmentAt = (state: EditorState, pos: number): Segment => segmentsOf(state)[indexAt(state, pos)] ?? { key: "", from: 0, to: state.doc.length, ...PLAIN };
export const segmentOf = (state: EditorState, key: string): Segment | undefined => segmentsOf(state).find((s) => s.key === key);
/** Whether the blocks, or what they are, differ between two states. */
export const sameBlocks = (a: EditorState, b: EditorState): boolean => a.field(field) === b.field(field);

/** A block becoming `to`, for a change of one's own. */
export const turned = (s: Segment, to: Shown): StateEffect<unknown> => becomes.of({ key: s.key, to: { key: s.key, type: to.type, checked: to.checked } });

/** Splits the block that holds the selection, or takes the selection out and splits what's left: what comes after is a block that's `next`. */
export function split(state: EditorState, next: (was: Shown) => Shown): TransactionSpec {
  const { from, to, empty } = state.selection.main;
  const s = segmentAt(state, from);
  const fresh = { key: newKey(), ...next(s) };
  const same = { key: s.key, type: s.type, checked: s.checked };
  // At a block's start, the new one is the empty one before it.
  const before = empty && from === s.from && s.to > s.from;
  return {
    changes: { from, to, insert: "\n" },
    effects: before ? [becomes.of({ key: s.key, to: fresh }), starts.of({ ...same, at: from })] : [starts.of({ ...fresh, at: from })],
    selection: EditorSelection.cursor(from + 1),
    scrollIntoView: true,
    userEvent: "input",
  };
}

/** Puts a block after another, and gives its key. */
export function insertAfter(view: EditorView, key: string, block: Shown, text: string): Segment | undefined {
  const s = segmentOf(view.state, key);
  if (s === undefined) return undefined;
  const mark = { key: newKey(), type: block.type, checked: block.checked, at: s.to };
  view.dispatch({ changes: { from: s.to, insert: `\n${text}` }, effects: starts.of(mark), annotations: isolateHistory.of("full"), userEvent: "input" });
  return segmentOf(view.state, mark.key);
}

/** Takes a block out; the last one is emptied. */
export function removeBlock(view: EditorView, key: string): void {
  const all = segmentsOf(view.state);
  const i = all.findIndex((s) => s.key === key);
  const s = all[i];
  if (s === undefined) return;
  const next = all[1];
  if (i > 0) view.dispatch({ changes: { from: s.from - 1, to: s.to }, userEvent: "delete" });
  else if (next === undefined) view.dispatch({ changes: { from: s.from, to: s.to }, effects: turned(s, PLAIN), userEvent: "delete" });
  else view.dispatch({ changes: { from: s.from, to: next.from }, effects: becomes.of({ key, to: { key: next.key, type: next.type, checked: next.checked } }), userEvent: "delete" });
}

/** Puts a block before or after another, a selection in it going with it. */
export function moveBlock(view: EditorView, key: string, target: string, after: boolean): void {
  const { state } = view;
  const all = segmentsOf(state);
  const i = all.findIndex((s) => s.key === key);
  const moving = all[i];
  const onto = all.find((s) => s.key === target);
  if (moving === undefined || onto === undefined || key === target) return;
  const order = all.filter((s) => s.key !== key);
  order.splice(order.indexOf(onto) + (after ? 1 : 0), 0, moving);
  if (order.every((s, n) => s === all[n])) return;
  const text = state.sliceDoc(moving.from, moving.to);
  const spec: ChangeSpec = [
    i === 0 ? { from: moving.from, to: moving.to + 1 } : { from: moving.from - 1, to: moving.to },
    after ? { from: onto.to, insert: `\n${text}` } : { from: onto.from, insert: `${text}\n` },
  ];
  const changes = state.changes(spec);
  let at = -1;
  const marks = order.map((s): Mark => {
    const m = { key: s.key, type: s.type, checked: s.checked, at };
    at += s.to - s.from + 1;
    return m;
  });
  const landed = (marks.find((m) => m.key === key)?.at ?? -1) + 1;
  const place = (pos: number, side: number) => (pos >= moving.from && pos <= moving.to ? landed + pos - moving.from : changes.mapPos(pos, side));
  view.dispatch({
    changes,
    effects: arranged.of(marks),
    selection: EditorSelection.create(state.selection.ranges.map((r) => EditorSelection.range(place(r.anchor, -1), place(r.head, 1))), state.selection.mainIndex),
    annotations: Transaction.addToHistory.of(false),
    userEvent: "move",
  });
}

/** What was written here, as the page takes it. */
function given(doc: Y.Doc, origin: unknown, tr: Transaction): void {
  const { marks } = tr.state.field(field);
  const was = tr.startState.field(field).marks;
  doc.transact(() => {
    const body = bodyOf(doc);
    const fresh = new Set<number>();
    if (tr.docChanged) {
      const ops: ({ retain: number } | { delete: number } | Piece)[] = [];
      let at = 0;
      tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
        if (fromA > at) ops.push({ retain: fromA - at });
        if (inserted.length > 0) {
          ops.push(...pieces(inserted.sliceString(0, inserted.length, "\n"), (i) => {
            fresh.add(fromB + i);
            const { i: n, is } = find(marks, fromB + i);
            const m = marks[n];
            return is && m !== undefined ? saidOf(m) : LINE;
          }));
        }
        if (toA > fromA) ops.push({ delete: toA - fromA });
        at = toA;
      });
      body.applyDelta(ops);
    }
    const [first] = marks;
    const [wasFirst] = was;
    if (first !== undefined && wasFirst !== undefined && !sameShown(first, wasFirst)) setFirst(doc, first);
    if (!tr.effects.some((e) => e.is(becomes) || e.is(arranged) || e.is(starts))) return;
    const before = new Map(was.map((m) => [m.at < 0 ? m.at : tr.changes.mapPos(m.at, 1), m]));
    for (const m of marks) {
      const w = before.get(m.at);
      if (m.at >= 0 && !fresh.has(m.at) && (w === undefined || !sameShown(w, m))) body.format(m.at, 1, saidAnew(m));
    }
  }, origin);
}

/** What was changed in the page by somebody else, as the editor takes it. */
function taken(delta: readonly { insert?: unknown; delete?: number; retain?: number; attributes?: Said }[], state: EditorState): TransactionSpec {
  const changes: { from: number; to?: number; insert?: string }[] = [];
  const effects: StateEffect<unknown>[] = [];
  const kept: { from: number; to: number; at: number; said: Said }[] = [];
  let from = 0;
  let at = 0;
  for (const op of delta) {
    if (op.retain !== undefined) {
      if (op.attributes !== undefined) kept.push({ from, to: from + op.retain, at, said: op.attributes });
      from += op.retain;
      at += op.retain;
    } else if (op.delete !== undefined) {
      changes.push({ from, to: from + op.delete });
      from += op.delete;
    } else if (typeof op.insert === "string") {
      changes.push({ from, insert: op.insert });
      if (!isLine(op.attributes)) for (const b of breaksOf(op.insert, at)) effects.push(starts.of({ key: newKey(), at: b, ...shownBy(op.attributes) }));
      at += op.insert.length;
    }
  }
  for (const k of kept) for (const b of breaksOf(state.sliceDoc(k.from, k.to), k.at)) effects.push(says.of({ at: b, said: k.said }));
  return { changes, effects, annotations: [elsewhere.of(true), Transaction.addToHistory.of(false)] };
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

/** The page's text, and the extension that keeps an editor starting with it and the page the same. */
export function blocksEditor(doc: Y.Doc): { doc: string; extension: Extension } {
  const body = bodyOf(doc);
  const origin = {};
  const sync = ViewPlugin.define((view) => {
    const heard = (e: Y.YTextEvent, t: Y.Transaction) => { if (t.origin !== origin) view.dispatch(taken(e.delta, view.state)); };
    const stop = onFirst(doc, (by) => {
      const [first] = segmentsOf(view.state);
      const now = firstOf(doc);
      if (by !== origin && first !== undefined && !sameShown(first, now)) view.dispatch({ effects: turned(first, now), annotations: [elsewhere.of(true), Transaction.addToHistory.of(false)] });
    });
    body.observe(heard);
    return {
      update: (u) => {
        for (const tr of u.transactions) if (tr.annotation(elsewhere) !== true && (tr.docChanged || !sameBlocks(tr.startState, tr.state))) given(doc, origin, tr);
      },
      destroy: () => {
        body.unobserve(heard);
        stop();
      },
    };
  });
  return {
    doc: body.toJSON(),
    extension: [
      field.init(() => ({ marks: breaksIn(doc).map((b) => ({ key: newKey(), ...b })), gone: [], turn: 0 })),
      sync,
      hearsOnFocus,
      // What's a line break in the page is one in the editor, and nothing else is.
      EditorState.lineSeparator.of("\n"),
      EditorView.clipboardInputFilter.of((text) => text.replace(/\r\n?/g, "\n")),
      invertedEffects.of((tr) => {
        const now = segmentsOf(tr.startState);
        return tr.effects.flatMap((e) => {
          if (!e.is(becomes)) return [];
          const s = now.find((x) => x.key === e.value.key);
          return s === undefined ? [] : [becomes.of({ key: e.value.to.key, to: { key: s.key, type: s.type, checked: s.checked } })];
        });
      }),
    ],
  };
}
