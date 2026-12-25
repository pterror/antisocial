/** A page's blocks in an editor, against the page they're in: what one writes, what others write at the same time, and taking it back. */
import { expect, test } from "bun:test";
import "./draw.ts";
import { history, redo, undo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import type { EditorView as View } from "@codemirror/view";
import * as Y from "yjs";
import { addBlocks, blocksIn, type Block } from "../../ui/blocks/blocks.ts";

const { EditorView } = await import("@codemirror/view");
const { blocksEditor, insertAfter, moveBlock, removeBlock, segmentAt, segmentsOf, split, turned } = await import("../../ui/blocks/editor.ts");

const block = (text: string, type = "text", checked = false): Block => ({ type, text, checked });
interface Writer { doc: Y.Doc; view: View }
const writer = (from?: Y.Doc): Writer => {
  const doc = new Y.Doc();
  if (from !== undefined) Y.applyUpdate(doc, Y.encodeStateAsUpdate(from));
  const at = blocksEditor(doc);
  return { doc, view: new EditorView({ state: EditorState.create({ doc: at.doc, extensions: [at.extension, history({ newGroupDelay: 0 })] }) }) };
};
const page = (...blocks: Block[]): Y.Doc => {
  const doc = new Y.Doc();
  addBlocks(doc, blocks);
  return doc;
};
const seen = (w: Writer): Block[] => segmentsOf(w.view.state).map((s) => block(w.view.state.sliceDoc(s.from, s.to), s.type, s.checked));
const same = (w: Writer): Block[] => {
  const there = blocksIn(w.doc);
  expect(seen(w)).toEqual(there);
  return there;
};
const meet = (a: Writer, b: Writer): void => {
  const [toA, toB] = [Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc)), Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc))];
  Y.applyUpdate(a.doc, toA);
  Y.applyUpdate(b.doc, toB);
};
const seg = (w: Writer, i: number) => { const s = segmentsOf(w.view.state)[i]; if (s === undefined) throw new Error(`no block ${String(i)}`); return s; };
const cursor = (w: Writer, i: number, by = 0) => { w.view.dispatch({ selection: { anchor: seg(w, i).from + by } }); };

test("a page's blocks are what was put in it, and the editor starts with them", () => {
  const blocks = [block("Papers", "heading-2"), block("one", "to-do", true), block("a\nb", "code"), block(""), block("end", "quote")];
  const w = writer(page(...blocks));
  expect(same(w)).toEqual(blocks);
  addBlocks(w.doc, [block("more", "numbered")]);
  expect(same(w)).toEqual([...blocks, block("more", "numbered")]);
});

test("splitting, joining, turning, checking, adding, removing and moving", () => {
  const w = writer(page(block("Frogs", "heading-1"), block("green and small", "to-do"), block("pond")));
  cursor(w, 1, 5);
  w.view.dispatch(split(w.view.state, (s) => ({ type: s.type, checked: false })));
  expect(same(w)).toEqual([block("Frogs", "heading-1"), block("green", "to-do"), block(" and small", "to-do"), block("pond")]);
  expect(segmentAt(w.view.state, w.view.state.selection.main.head)).toEqual(seg(w, 2));
  w.view.dispatch({ effects: turned(seg(w, 1), { type: "to-do", checked: true }) });
  w.view.dispatch({ effects: turned(seg(w, 0), { type: "quote", checked: false }) });
  expect(same(w).slice(0, 2)).toEqual([block("Frogs", "quote"), block("green", "to-do", true)]);
  w.view.dispatch({ changes: { from: seg(w, 1).to, to: seg(w, 2).from } });
  expect(same(w)).toEqual([block("Frogs", "quote"), block("green and small", "to-do", true), block("pond")]);
  insertAfter(w.view, seg(w, 1).key, { type: "code", checked: false }, "x\ny");
  expect(same(w)[2]).toEqual(block("x\ny", "code"));
  const key = seg(w, 2).key;
  moveBlock(w.view, key, seg(w, 0).key, false);
  expect(same(w).map((b) => b.text)).toEqual(["x\ny", "Frogs", "green and small", "pond"]);
  expect(same(w)[0]?.type).toBe("code");
  expect(seg(w, 0).key).toBe(key);
  moveBlock(w.view, key, seg(w, 3).key, true);
  expect(same(w).map((b) => [b.type, b.text])).toEqual([["quote", "Frogs"], ["to-do", "green and small"], ["text", "pond"], ["code", "x\ny"]]);
  removeBlock(w.view, seg(w, 0).key);
  removeBlock(w.view, key);
  expect(same(w).map((b) => [b.type, b.text])).toEqual([["to-do", "green and small"], ["text", "pond"]]);
  removeBlock(w.view, seg(w, 0).key);
  removeBlock(w.view, seg(w, 0).key);
  expect(same(w)).toEqual([block("")]);
});

test("splitting at a block's start puts an empty one before it", () => {
  const w = writer(page(block("one"), block("two", "to-do", true)));
  const key = seg(w, 1).key;
  cursor(w, 1);
  w.view.dispatch(split(w.view.state, (s) => ({ type: s.type, checked: false })));
  expect(same(w)).toEqual([block("one"), block("", "to-do"), block("two", "to-do", true)]);
  expect(seg(w, 2).key).toBe(key);
});

test("undo brings back blocks as they were, and leaves what others wrote", () => {
  const w = writer(page(block("a"), block("b", "to-do", true), block("c", "code"), block("d")));
  const was = same(w);
  w.view.dispatch({ changes: { from: 0, to: seg(w, 3).from }, userEvent: "delete" });
  expect(same(w)).toEqual([block("d")]);
  undo(w.view);
  expect(same(w)).toEqual(was);
  redo(w.view);
  expect(same(w)).toEqual([block("d")]);
  undo(w.view);
  cursor(w, 1, 1);
  w.view.dispatch(split(w.view.state, () => ({ type: "text", checked: false })));
  w.view.dispatch({ effects: turned(seg(w, 0), { type: "heading-1", checked: false }) });
  const other = writer(w.doc);
  other.view.dispatch({ changes: { from: 0, insert: "hi " } });
  meet(w, other);
  undo(w.view);
  undo(w.view);
  expect(same(w)).toEqual([block("hi a"), ...was.slice(1)]);
});

test("two writing in one paragraph, and splitting it at once", () => {
  const a = writer(page(block("the frog sat")));
  const b = writer(a.doc);
  a.view.dispatch({ changes: { from: 4, insert: "green " } });
  cursor(b, 0, 8);
  b.view.dispatch(split(b.view.state, () => ({ type: "to-do", checked: false })));
  b.view.dispatch({ changes: { from: b.view.state.doc.length, insert: " down" } });
  meet(a, b);
  expect(same(a)).toEqual([block("the green frog"), block(" sat down", "to-do")]);
  expect(same(b)).toEqual(same(a));
});

const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
test("whatever two people do at once, both see the same, and the editor what's in the page", () => {
  const types = ["text", "to-do", "code", "heading-1"];
  for (let seed = 1; seed <= 400; seed++) {
    const r = random(seed);
    const n = (to: number) => Math.floor(r() * to);
    const a = writer(page(block("one"), block("two", "to-do"), block("x\ny", "code")));
    const b = writer(a.doc);
    // What Yjs does about two edits in one place rests on these, which are random otherwise.
    [a.doc.clientID, b.doc.clientID] = r() < 0.5 ? [1, 2] : [2, 1];
    for (let step = 0; step < 40; step++) {
      const w = r() < 0.5 ? a : b;
      const { state } = w.view;
      const all = segmentsOf(state);
      const s = seg(w, n(all.length));
      const t = seg(w, n(all.length));
      const type = types[n(types.length)] ?? "text";
      const at = n(state.doc.length + 1);
      const to = Math.min(state.doc.length, at + n(6));
      switch (n(10)) {
        case 0: w.view.dispatch({ selection: { anchor: at, head: to } }); w.view.dispatch(split(w.view.state, () => ({ type, checked: r() < 0.3 }))); break;
        case 1: w.view.dispatch({ effects: turned(s, { type, checked: r() < 0.5 }) }); break;
        case 2: moveBlock(w.view, s.key, t.key, r() < 0.5); break;
        case 3: removeBlock(w.view, s.key); break;
        case 4: insertAfter(w.view, s.key, { type, checked: false }, "new\nline"); break;
        case 5: undo(w.view); break;
        case 6: redo(w.view); break;
        case 7: w.view.dispatch({ changes: { from: at, to, insert: "p\nq" } }); break;
        default: w.view.dispatch({ changes: { from: at, to, insert: r() < 0.6 ? "ab" : "" } });
      }
      try {
        same(w);
        if (r() < 0.3) {
          meet(a, b);
          expect(same(a)).toEqual(same(b));
        }
      } catch (e) {
        throw new Error(`seed ${String(seed)}, step ${String(step)}`, { cause: e });
      }
    }
    meet(a, b);
    expect(same(a)).toEqual(same(b));
  }
});
