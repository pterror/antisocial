/** A page's blocks in an editor, against the page they're in: what one writes, what others write at the same time, and taking it back. */
import { expect, test } from "bun:test";
import "./draw.ts";
import { EditorState } from "@codemirror/state";
import type { EditorView as View } from "@codemirror/view";
import * as Y from "yjs";
import { addBlocks, blocksIn, readPage, rewritten, type Block } from "../../ui/blocks/blocks.ts";

const { EditorView } = await import("@codemirror/view");
const { blocksEditor, insertAfter, moveBlock, removeBlock, redo, segmentAt, segmentsOf, split, turn, undo } = await import("../../ui/blocks/editor.ts");

const block = (text: string, type = "text", checked = false): Block => ({ type, text, checked });
interface Writer { doc: Y.Doc; view: View }
const writer = (from?: Y.Doc): Writer => {
  const doc = new Y.Doc();
  if (from !== undefined) Y.applyUpdate(doc, Y.encodeStateAsUpdate(from));
  const at = blocksEditor(doc);
  return { doc, view: new EditorView({ state: EditorState.create({ doc: at.doc, extensions: [at.extension] }) }) };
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
  split(w.view, (s) => ({ type: s.type, checked: false }));
  expect(same(w)).toEqual([block("Frogs", "heading-1"), block("green", "to-do"), block(" and small", "to-do"), block("pond")]);
  expect(segmentAt(w.view.state, w.view.state.selection.main.head)).toEqual(seg(w, 2));
  turn(w.view, seg(w, 1).key, { type: "to-do", checked: true });
  turn(w.view, seg(w, 0).key, { type: "quote", checked: false });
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
  split(w.view, (s) => ({ type: s.type, checked: false }));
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
  split(w.view, () => ({ type: "text", checked: false }));
  turn(w.view, seg(w, 0).key, { type: "heading-1", checked: false });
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
  split(b.view, () => ({ type: "to-do", checked: false }));
  b.view.dispatch({ changes: { from: b.view.state.doc.length, insert: " down" } });
  meet(a, b);
  expect(same(a)).toEqual([block("the green frog"), block(" sat down", "to-do")]);
  expect(same(b)).toEqual(same(a));
});

test("a block moved while somebody writes in it has what they wrote, and of two moves one counts", () => {
  const a = writer(page(block("one"), block("two", "to-do"), block("three"), block("four")));
  const b = writer(a.doc);
  const c = writer(a.doc);
  moveBlock(a.view, seg(a, 1).key, seg(a, 3).key, true);
  cursor(b, 1, 3);
  b.view.dispatch({ changes: { from: seg(b, 1).to, insert: " frogs" }, selection: { anchor: seg(b, 1).to + 6 } });
  turn(b.view, seg(b, 1).key, { type: "to-do", checked: true });
  moveBlock(c.view, seg(c, 1).key, seg(c, 0).key, false);
  meet(a, b);
  expect(same(b)).toEqual([block("one"), block("three"), block("four"), block("two frogs", "to-do", true)]);
  // The cursor went along.
  expect(b.view.state.selection.main.head).toBe(seg(b, 3).to);
  for (const [x, y] of [[a, c], [b, c], [a, b]] as const) meet(x, y);
  for (const w of [a, b, c]) {
    expect(same(w)).toEqual(same(a));
    expect(same(w).filter((x) => x.text === "two frogs").length).toBe(1);
  }
});

test("a moved block splits, joins and is moved back, also by taking it back", () => {
  const w = writer(page(block("one"), block("two"), block("three")));
  const was = same(w);
  moveBlock(w.view, seg(w, 0).key, seg(w, 2).key, true);
  expect(same(w).map((b) => b.text)).toEqual(["two", "three", "one"]);
  cursor(w, 2, 1);
  split(w.view, (s) => s);
  expect(same(w).map((b) => b.text)).toEqual(["two", "three", "o", "ne"]);
  // Blocks that are apart in the text.
  w.view.dispatch({ changes: { from: seg(w, 1).to, to: seg(w, 2).from } });
  expect(same(w).map((b) => b.text)).toEqual(["two", "threeo", "ne"]);
  cursor(w, 1, 6);
  split(w.view, (s) => s);
  expect(same(w).map((b) => b.text)).toEqual(["two", "threeo", "", "ne"]);
  for (let i = 0; i < 4; i++) undo(w.view);
  expect(same(w)).toEqual(was);
  for (let i = 0; i < 4; i++) redo(w.view);
  expect(same(w).map((b) => b.text)).toEqual(["two", "threeo", "", "ne"]);
});

test("a block brought back is what it had become, and where it had been moved", () => {
  const w = writer(page(block("one"), block("two"), block("three")));
  turn(w.view, seg(w, 1).key, { type: "to-do", checked: true });
  moveBlock(w.view, seg(w, 1).key, seg(w, 0).key, false);
  const was = same(w);
  expect(was).toEqual([block("two", "to-do", true), block("one"), block("three")]);
  removeBlock(w.view, seg(w, 2).key);
  w.view.dispatch({ changes: { from: 0, to: w.view.state.doc.length } });
  expect(same(w).length).toBe(1);
  undo(w.view);
  undo(w.view);
  expect(same(w)).toEqual(was);
  // What it was before it became that, too, and what somebody else makes of it meanwhile.
  const o = writer(w.doc);
  removeBlock(w.view, seg(w, 0).key);
  turn(o.view, seg(o, 0).key, { type: "code", checked: true });
  meet(w, o);
  undo(w.view);
  expect(same(w)[0]).toEqual(block("two", "code", true));
  meet(w, o);
  turn(o.view, seg(o, 0).key, { type: "to-do", checked: true });
  meet(w, o);
  expect(same(w)).toEqual(was);
  turn(w.view, seg(w, 2).key, { type: "quote", checked: false });
  removeBlock(w.view, seg(w, 2).key);
  undo(w.view);
  undo(w.view);
  expect(same(w)).toEqual(was);
  redo(w.view);
  expect(same(w)[2]).toEqual(block("three", "quote"));
  moveBlock(w.view, seg(w, 1).key, seg(w, 2).key, true);
  turn(w.view, seg(w, 1).key, { type: "quote", checked: false });
  const then = same(w);
  w.view.dispatch({ changes: { from: 1, to: seg(w, 2).from + 1 } });
  undo(w.view);
  expect(same(w)).toEqual(then);
});

const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const FROM = Number(process.env.FROM ?? 1);
const SEEDS = Number(process.env.SEEDS ?? 150);
/** An error that says what it was caused by itself, as bun prints no `cause`. */
const because = (where: string, e: unknown): Error => new Error(`${where}: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
const TYPES = ["text", "to-do", "code", "heading-1"];
/**
 * Three people write at once, each going without the others for a while now and then. Every letter
 * they write is another one, so that it's known of each what became of it.
 */
function together(seed: number, does: (r: () => number, w: Writer, letters: (n: number) => string) => void, check: (all: Writer[], took: Map<string, Set<Writer>>) => void): void {
  const r = random(seed);
  let next = 0x4e00;
  const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(next++)).join("");
  const a = writer(page(block(letters(3)), block(letters(3), "to-do"), block(`${letters(1)}\n${letters(1)}`, "code"), block(letters(2)), block(letters(3))));
  const all = [a, writer(a.doc), writer(a.doc)];
  // What Yjs does about two edits in one place rests on these, which are random otherwise.
  const ids = [1, 2, 3].sort(() => r() - 0.5);
  all.forEach((w, i) => { w.doc.clientID = ids[i] ?? 0; });
  wrote.clear();
  /** Who took a letter out, by deleting it or taking back writing it. */
  const took = new Map<string, Set<Writer>>();
  let step = 0;
  try {
    for (; step < 45; step++) {
      const w = all[Math.floor(r() * 3)] ?? a;
      const before = w.view.state.doc.toString();
      does(r, w, (n) => {
        const out = letters(n);
        for (const l of out) wrote.set(l, w);
        return out;
      });
      const after = new Set(w.view.state.doc.toString());
      for (const l of before) if (l !== "\n" && !after.has(l)) took.set(l, (took.get(l) ?? new Set()).add(w));
      same(w);
      if (r() < 0.25) {
        const [x, y] = [Math.floor(r() * 3), Math.floor(r() * 3)].map((i) => all[i] ?? a);
        if (x !== undefined && y !== undefined && x !== y) {
          meet(x, y);
          same(x);
          same(y);
        }
      }
    }
    for (const [x, y] of [[0, 1], [1, 2], [0, 1], [0, 2]] as const) meet(all[x] ?? a, all[y] ?? a);
    for (const w of all) {
      expect(same(w)).toEqual(same(a));
      const { blocks, parts } = readPage(w.doc);
      expect(blocks.flatMap((b) => b.parts.map((p) => p.id)).sort()).toEqual(parts.map((p) => p.id).sort());
    }
    const text = a.view.state.doc.toString();
    for (let l = 0x4e00; l < next; l++) {
      const letter = String.fromCharCode(l);
      const times = text.split(letter).length - 1;
      const by = took.get(letter)?.size ?? 0;
      // One that two took out, and both brought back, is there twice.
      if (times > 1 ? by < 2 : times === 0 && by === 0) throw new Error(`${letter} is there ${String(times)} times, and ${String(by)} took it out`);
    }
    check(all, took);
  } catch (e) {
    throw because(`seed ${String(seed)}, step ${String(step)}`, e);
  }
}

/** Who wrote each letter, in `together`. */
const wrote = new Map<string, Writer>();
/** Takes back what one did, which takes out no letter of anybody else's. */
const takeBack = (w: Writer): void => {
  const before = w.view.state.doc.toString();
  undo(w.view);
  const after = new Set(w.view.state.doc.toString());
  for (const l of before) if (!after.has(l) && (wrote.get(l) ?? w) !== w) throw new Error(`taking back took out ${l}, which somebody else wrote`);
};
/** Anything one can do, by chance. */
const anything = (r: () => number, w: Writer, letters: (n: number) => string): void => {
  const n = (to: number) => Math.floor(r() * to);
  const { state } = w.view;
  const count = segmentsOf(state).length;
  const s = seg(w, n(count));
  const type = TYPES[n(TYPES.length)] ?? "text";
  const at = n(state.doc.length + 1);
  const to = Math.min(state.doc.length, at + n(5));
  switch (n(14)) {
    case 0: case 1:
      w.view.dispatch({ selection: { anchor: at, head: r() < 0.7 ? at : to } });
      split(w.view, () => ({ type, checked: r() < 0.3 }));
      break;
    case 2: turn(w.view, s.key, { type, checked: r() < 0.5 }); break;
    case 3: case 4: case 5: moveBlock(w.view, s.key, seg(w, n(count)).key, r() < 0.5); break;
    case 6: removeBlock(w.view, s.key); break;
    case 7: insertAfter(w.view, s.key, { type, checked: false }, `${letters(1)}\n${letters(1)}`); break;
    case 8: takeBack(w); break;
    case 9: redo(w.view); break;
    case 10: if (s.from > 0) w.view.dispatch({ changes: { from: s.from - 1, to: s.from } }); break;
    case 11: w.view.dispatch({ changes: { from: at, to, insert: `${letters(1)}\n${letters(1)}` } }); break;
    default: w.view.dispatch({ changes: { from: at, to: r() < 0.6 ? at : to, insert: letters(1 + n(3)) } });
  }
};

test("whatever three do at once, all see the same, and nothing is lost that nobody took out", () => {
  for (let seed = FROM; seed <= SEEDS; seed++) together(seed, (r, w, letters) => { anything(r, w, letters); }, () => undefined);
}, 120_000);

test("words put in or taken out make of the page what reading it again would", () => {
  let quick = 0;
  for (let seed = FROM; seed <= SEEDS; seed++) {
    together(seed, (r, w, letters) => { anything(r, w, letters); }, ([w]) => {
      if (w === undefined) return;
      const r = random(seed);
      const body = w.doc.getText("body");
      for (let i = 0; i < 12; i++) {
        const before = readPage(w.doc);
        const at = Math.floor(r() * (body.length + 1));
        const gone = Math.min(body.length - at, Math.floor(r() * 4));
        const words = ["", "x", "yz"][Math.floor(r() * 3)] ?? "";
        const said = rewritten(before, at, gone, words);
        const plain = body.toDelta() as { insert: unknown }[];
        body.applyDelta([...(at > 0 ? [{ retain: at }] : []), ...(gone > 0 ? [{ delete: gone }] : []), ...(words === "" ? [] : [{ insert: words, attributes: {} }])]);
        if (said === undefined) continue;
        quick++;
        const now = readPage(w.doc);
        try {
          expect(said.page).toEqual(now);
          const text = (p: typeof now) => p.blocks.map((b) => b.parts.map((p) => p.runs.map((x) => x.text).join("")).join("")).join("\n");
          expect(text(now)).toBe(text(before).slice(0, said.from) + words + text(before).slice(said.from + gone));
        } catch (e) {
          throw because(`${String(at)} -${String(gone)} +${words} in ${JSON.stringify(plain)}`, e);
        }
      }
    });
  }
  expect(quick).toBeGreaterThan(SEEDS - FROM);
}, 120_000);

test("a line break that two brought back is two, and what's done to one isn't to the other", () => {
  const a = writer(page(block("one"), block("two", "to-do"), block("three")));
  const b = writer(a.doc);
  turn(a.view, seg(a, 1).key, { type: "code", checked: false });
  meet(a, b);
  for (const w of [a, b]) w.view.dispatch({ changes: { from: seg(w, 1).from - 1, to: seg(w, 1).from } });
  meet(a, b);
  undo(a.view);
  undo(b.view);
  meet(a, b);
  expect(same(a)).toEqual(same(b));
  expect(same(a).map((x) => x.type)).toEqual(["text", "code", "code", "text"]);
  turn(a.view, seg(a, 1).key, { type: "quote", checked: false });
  expect(same(a).map((x) => x.type)).toEqual(["text", "quote", "code", "text"]);
  // Nor does either become the other when that one goes.
  a.view.dispatch({ changes: { from: seg(a, 1).from - 1, to: seg(a, 1).from } });
  expect(same(a).map((x) => x.type)).toEqual(["text", "code", "text"]);
  meet(a, b);
  expect(same(a)).toEqual(same(b));
});

test("seed 600135, where two had brought back one line break and one of them joined it", () => {
  together(600135, (r, w, letters) => { anything(r, w, letters); }, () => undefined);
});

test("who takes back all they did has the page they began with, and again what they made of it", () => {
  for (let seed = FROM; seed <= SEEDS; seed++) {
    const r = random(seed);
    let next = 0x4e00;
    const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(next++)).join("");
    wrote.clear();
    const w = writer(page(block(letters(3)), block(letters(3), "to-do"), block(`${letters(1)}\n${letters(1)}`, "code"), block(letters(2))));
    const was = same(w);
    for (let i = 0; i < 25; i++) anything(r, w, letters);
    const are = (want: Block[]) => { expect(same(w)).toEqual(want); };
    // What was taken back by then can be done again until one does something else.
    insertAfter(w.view, seg(w, 0).key, { type: "text", checked: false }, letters(1));
    const made = same(w);
    try {
      for (let i = 0; i < 40; i++) undo(w.view);
      are(was);
      for (let i = 0; i < 40; i++) redo(w.view);
      are(made);
      for (let i = 0; i < 40; i++) undo(w.view);
      are(was);
    } catch (e) {
      throw because(`seed ${String(seed)}`, e);
    }
  }
}, 120_000);

test("what's written in a block stays in it, whoever moves it, ticks it or takes that back", () => {
  for (let seed = FROM; seed <= SEEDS; seed++) {
    const home = new Map<string, string>();
    together(seed, (r, w, letters) => {
      const n = (to: number) => Math.floor(r() * to);
      const all = segmentsOf(w.view.state);
      if (home.size === 0) for (const s of all) for (const l of w.view.state.sliceDoc(s.from, s.to)) if (l !== "\n") home.set(l, s.key);
      const s = seg(w, n(all.length));
      switch (n(8)) {
        case 0: case 1: case 2: moveBlock(w.view, s.key, seg(w, n(all.length)).key, r() < 0.5); break;
        case 3: turn(w.view, s.key, { type: s.type, checked: !s.checked }); break;
        case 4: if (r() < 0.6) takeBack(w); else redo(w.view); break;
        default: {
          const insert = letters(1 + n(3));
          for (const l of insert) home.set(l, s.key);
          w.view.dispatch({ changes: { from: s.from + n(s.to - s.from + 1), insert } });
        }
      }
    }, ([a]) => {
      if (a === undefined) return;
      expect(segmentsOf(a.view.state).length).toBe(5);
      for (const s of segmentsOf(a.view.state)) for (const l of a.view.state.sliceDoc(s.from, s.to)) if (l !== "\n" && home.get(l) !== s.key) throw new Error(`${l} was written in ${String(home.get(l))} and is in ${s.key}`);
    });
  }
}, 120_000);
