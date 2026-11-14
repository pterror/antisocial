/**
 * The document module against fakes of the shapes it declares: a page's blocks as one editor, what's
 * written saved per block, a new block for Enter, a join hidden from the page, and changes made
 * elsewhere laid in over what isn't saved yet, whenever their answers come.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { createSignal } = await import("solid-js");
const { render } = await import("solid-js/web");
const { EditorView } = await import("@codemirror/view");
const { document: documentModule, decodeDocument } = await import("../public/space/modules/document.tsx");
type Thing = import("../public/things.ts").Thing;
type Action = import("../src/actions.ts").Action;
type Outcome = import("../src/actions.ts").Outcome;

const block = (id: string, text: string): Thing => ({ id, held: true, kind: "block", typed: { kind: "block", text } });
const pageOf = (blocks: Thing[], orderList: string[] | null = null): Thing => ({ id: "page", held: true, kind: "page", typed: { kind: "page", title: "A page", body: "", day: null, orderList }, contains: blocks });

/** An answer the test gives when it says, to each action in turn: no to those `refuse` picks, yes to the rest. */
function node(refuse: (a: Action) => boolean = () => false) {
  const acted: Action[] = [];
  const waiting: ((o: Outcome) => void)[] = [];
  let made = 0;
  return {
    acted,
    act: (a: Action) => {
      acted.push(a);
      return new Promise<Outcome>((resolve) => { waiting.push(resolve); });
    },
    /** Answers every action asked so far, yes. */
    answer: async () => {
      for (;;) {
        const next = waiting.shift();
        if (next === undefined) break;
        const a = acted[acted.length - waiting.length - 1];
        next(a !== undefined && refuse(a) ? { ok: false, reason: "The order can't be changed here." } : a?.do === "make" ? { ok: true, made: `new${String(++made)}` } : { ok: true });
        await settled();
      }
    },
  };
}

const settled = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

function draw(n: ReturnType<typeof node>, page: () => Thing) {
  const host = window.document.createElement("div") as unknown as HTMLDivElement;
  window.document.body.append(host as unknown as Node as never);
  const stop = render(() => documentModule(decodeDocument({ wait: 5 }), { act: n.act, editor: { provide: () => () => undefined, keysOf: () => undefined }, shown: page, suggest: [], turnings: () => [], icon: () => null }).draw(), host);
  const editor = host.querySelector(".cm-editor");
  if (editor === null) throw new Error("no editor");
  const view = EditorView.findFromDOM(editor as HTMLElement);
  if (view === null) throw new Error("no view");
  return { host, view, stop };
}

const lines = (host: HTMLElement) => [...host.querySelectorAll(".cm-line")].map((l) => l.textContent);
const blur = async (view: InstanceType<typeof EditorView>) => {
  view.contentDOM.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }) as unknown as Event);
  await settled();
};

test("a page's blocks are one document, and what's typed in one is saved as one splice of it", async () => {
  const n = node();
  const { host, view, stop } = draw(n, () => pageOf([block("a", "one"), block("b", "two")]));
  expect(lines(host)).toEqual(["one", "two"]);
  view.dispatch({ changes: { from: 3, insert: " more" } });
  await blur(view);
  expect(n.acted).toEqual([{ do: "edit", scope: "a", prop: "text", index: 3, deleteCount: 0, insert: " more" }]);
  await n.answer();
  stop();
});

test("Enter makes a new block after the one it splits, and the page's order, a movable list from then on, says where", async () => {
  const n = node();
  const { host, view, stop } = draw(n, () => pageOf([block("a", "onetwo")]));
  view.dispatch({ selection: { anchor: 3 } });
  view.contentDOM.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event);
  expect(lines(host)).toEqual(["one", "two"]);
  await blur(view);
  expect(n.acted[0]).toMatchObject({ do: "make", kind: "block", in: "page", props: { text: "two" } });
  await n.answer();
  expect(n.acted.slice(1)).toEqual([
    { do: "edit", scope: "a", prop: "text", index: 3, deleteCount: 3, insert: "" },
    { do: "set", scope: "page", prop: "order", value: null },
    { do: "change", scope: "page", prop: "order", changes: [{ movableList: "ids", push: "a" }, { movableList: "ids", push: "new1" }] },
  ]);
  stop();
});

test("Enter in a page whose order is a movable list inserts the new block's id where it goes", async () => {
  const n = node();
  const { view, stop } = draw(n, () => pageOf([block("a", "onetwo"), block("b", "three")], ["a", "b"]));
  view.dispatch({ selection: { anchor: 3 } });
  view.contentDOM.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event);
  await blur(view);
  await n.answer();
  expect(n.acted.at(-1)).toEqual({ do: "change", scope: "page", prop: "order", changes: [{ movableList: "ids", insert: 1, value: "new1" }] });
  await n.answer();
  stop();
});

test("joining two blocks empties the second and hides it from the page; undo shows it again", async () => {
  const n = node();
  const { host, view, stop } = draw(n, () => pageOf([block("a", "one"), block("b", "two")]));
  view.dispatch({ changes: { from: 3, to: 4, insert: "" }, userEvent: "delete.backward" });
  expect(lines(host)).toEqual(["onetwo"]);
  await blur(view);
  expect(n.acted).toEqual([
    { do: "edit", scope: "a", prop: "text", index: 3, deleteCount: 0, insert: "two" },
    { do: "edit", scope: "b", prop: "text", index: 0, deleteCount: 3, insert: "" },
    { do: "relate", scope: "page", rel: "hides", to: "b" },
  ]);
  await n.answer();
  expect(n.acted).toHaveLength(3);
  n.acted.length = 0;
  view.dispatch({ changes: { from: 3, insert: "\n" }, userEvent: "undo" });
  expect(lines(host)).toEqual(["one", "two"]);
  await blur(view);
  expect(n.acted).toEqual([
    { do: "edit", scope: "a", prop: "text", index: 3, deleteCount: 3, insert: "" },
    { do: "unrelate", scope: "page", rel: "hides", to: "b" },
    { do: "edit", scope: "b", prop: "text", index: 0, deleteCount: 0, insert: "two" },
  ]);
  await n.answer();
  stop();
});

test("someone else's edit is laid under what isn't saved yet, and a read answered before a save landed undoes nothing", async () => {
  const n = node();
  const [page, setPage] = createSignal(pageOf([block("a", "middle"), block("b", "two")]));
  const { host, view, stop } = draw(n, page);
  view.dispatch({ changes: { from: 6, insert: " end" } });
  setPage(pageOf([block("a", "start middle"), block("b", "two")]));
  await settled();
  expect(lines(host)).toEqual(["start middle end", "two"]);
  await blur(view);
  expect(n.acted).toEqual([{ do: "edit", scope: "a", prop: "text", index: 12, deleteCount: 0, insert: " end" }]);
  // A read made before the save landed still says what the node held then.
  setPage(pageOf([block("a", "start middle"), block("b", "two")]));
  await n.answer();
  setPage(pageOf([block("a", "start middle"), block("b", "two")]));
  await settled();
  expect(lines(host)).toEqual(["start middle end", "two"]);
  setPage(pageOf([block("a", "start middle end"), block("b", "two"), block("c", "from elsewhere")]));
  await settled();
  expect(lines(host)).toEqual(["start middle end", "two", "from elsewhere"]);
  setPage(pageOf([block("a", "start middle end"), block("c", "from elsewhere")]));
  await settled();
  expect(lines(host)).toEqual(["start middle end", "from elsewhere"]);
  stop();
});

test("an empty page is one empty paragraph, and nothing is made until something is written", async () => {
  const n = node();
  const { host, view, stop } = draw(n, () => pageOf([]));
  expect(view.state.doc.toString()).toBe("");
  expect(host.querySelector(".cm-placeholder")?.textContent).toBe("Write, or press Enter for a new block");
  await blur(view);
  expect(n.acted).toEqual([]);
  view.dispatch({ changes: { from: 0, insert: "first words" } });
  await blur(view);
  expect(n.acted[0]).toMatchObject({ do: "make", props: { text: "first words" } });
  await n.answer();
  expect(n.acted.slice(1)).toEqual([
    { do: "set", scope: "page", prop: "order", value: null },
    { do: "change", scope: "page", prop: "order", changes: [{ movableList: "ids", push: "new1" }] },
  ]);
  stop();
});

test("a save the node refuses is said under the page, and what was written stays to go with the next save", async () => {
  const acted: Action[] = [];
  const refusing = { acted, act: (a: Action) => { acted.push(a); return Promise.resolve<Outcome>({ ok: false, reason: "You aren't allowed to do that here." }); }, answer: () => Promise.resolve() };
  const { host, view, stop } = draw(refusing, () => pageOf([block("a", "one")]));
  view.dispatch({ changes: { from: 3, insert: "!" } });
  await blur(view);
  expect(host.querySelector(".page [data-failed]")?.textContent).toBe("You aren't allowed to do that here.");
  expect(lines(host)).toEqual(["one!"]);
  await blur(view);
  expect(acted).toHaveLength(2);
  expect(acted[1]).toEqual(acted[0]);
  stop();
});

const { orderChanges } = await import("../public/space/modules/document.tsx");
const { slashSuggest, decodeSlashCommands, turnings, decodeSlashCommands: decodeSlash } = await import("../public/space/modules/slash-commands.tsx");
const { acceptCompletion, currentCompletions, startCompletion } = await import("@codemirror/autocomplete");

test("an order's changes keep what's already in order and move the rest, so one block dragged is one move", () => {
  expect(orderChanges(["a", "b", "c", "d"], ["a", "d", "b", "c"]).changes).toEqual([{ movableList: "ids", move: 3, to: 1 }]);
  expect(orderChanges(["a", "b", "c"], ["c", "a", "b"]).changes).toEqual([{ movableList: "ids", move: 2, to: 0 }]);
  expect(orderChanges(["a", "b"], ["a", "new", "b"])).toEqual({ changes: [{ movableList: "ids", insert: 1, value: "new" }], result: ["a", "new", "b"] });
  // Ids it isn't asked about (a hidden block) keep their places among the rest.
  expect(orderChanges(["a", "gone", "b", "c"], ["c", "a", "b"]).result).toEqual(["c", "a", "gone", "b"]);
  expect(orderChanges(["a", "b"], ["a", "b"]).changes).toEqual([]);
});

test("a reorder made elsewhere moves the blocks of the open document, the text being written going with its block", async () => {
  const n = node();
  const a = block("a", "one");
  const b = block("b", "two");
  const c = block("c", "three");
  const [page, setPage] = createSignal(pageOf([a, b, c], ["a", "b", "c"]));
  const { host, view, stop } = draw(n, page);
  view.dispatch({ selection: { anchor: 5 } });
  setPage(pageOf([c, a, b], ["c", "a", "b"]));
  await settled();
  expect(lines(host)).toEqual(["three", "one", "two"]);
  expect(view.state.sliceDoc(view.state.selection.main.head - 1, view.state.selection.main.head + 1)).toBe("tw");
  expect(n.acted).toEqual([]);
  stop();
});

test("an order heard while a write of this document's is out waits for it, and a read from before the write undoes nothing", async () => {
  const n = node();
  const a = block("a", "one");
  const b = block("b", "two");
  const [page, setPage] = createSignal(pageOf([a, b], ["a", "b"]));
  const { host, view, stop } = draw(n, page);
  view.dispatch({ selection: { anchor: 3 } });
  view.contentDOM.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event);
  view.dispatch({ changes: { from: 4, insert: "new" } });
  await blur(view);
  // The made block isn't listed yet, and the order read still says what it did before the write.
  setPage(pageOf([b, a], ["b", "a"]));
  await settled();
  expect(lines(host)).toEqual(["one", "new", "two"]);
  await n.answer();
  setPage(pageOf([a, b], ["a", "b"]));
  await settled();
  expect(lines(host)).toEqual(["one", "new", "two"]);
  setPage(pageOf([b, a, block("new1", "new")], ["b", "a", "new1"]));
  await settled();
  expect(lines(host)).toEqual(["two", "one", "new"]);
  stop();
});

/** Slash suggestions over fakes: nothing can be made, icons are plain elements. */
const slash = (o = decodeSlash({})) => slashSuggest(o, { act: () => Promise.resolve({ ok: true }), into: () => null, linkTo: (id) => id, go: () => undefined, icon: () => window.document.createElement("i") as unknown as Element });

function drawWith(n: ReturnType<typeof node>, page: () => Thing, more: Partial<Parameters<typeof documentModule>[1]>, options = {}) {
  const host = window.document.createElement("div") as unknown as HTMLDivElement;
  window.document.body.append(host as unknown as Node as never);
  const stop = render(() => documentModule(decodeDocument({ wait: 5, ...options }), { act: n.act, editor: { provide: () => () => undefined, keysOf: () => undefined }, shown: page, suggest: [], turnings: () => [], icon: () => null, ...more }).draw(), host);
  const editor = host.querySelector(".cm-editor");
  const view = editor === null ? null : EditorView.findFromDOM(editor as HTMLElement);
  if (view === null) throw new Error("no view");
  return { host, view, stop };
}

test("'/' at a block's start opens the block menu, filtered as you type, and a pick turns the block into a heading", async () => {
  const n = node();
  const { host, view, stop } = drawWith(n, () => pageOf([block("a", "frogs"), block("b", "")], ["a", "b"]), { suggest: [slash()] });
  view.focus();
  view.dispatch({ changes: { from: 6, insert: "/" }, selection: { anchor: 7 }, userEvent: "input.type" });
  startCompletion(view);
  await Bun.sleep(250);
  const labels = () => currentCompletions(view.state).map((c) => c.label);
  expect(labels().slice(0, 4)).toEqual(["Text", "Heading 1", "Heading 2", "Heading 3"]);
  expect(labels()).not.toContain("Page");
  view.dispatch({ changes: { from: 7, insert: "head" }, selection: { anchor: 11 }, userEvent: "input.type" });
  await Bun.sleep(250);
  expect(labels()).toEqual(["Heading 1", "Heading 2", "Heading 3"]);
  view.dispatch({ changes: { from: 11, insert: "ing 2" }, selection: { anchor: 16 }, userEvent: "input.type" });
  await Bun.sleep(250);
  expect(labels()[0]).toBe("Heading 2");
  acceptCompletion(view);
  expect(lines(host)).toEqual(["frogs", "## "]);
  await blur(view);
  await n.answer();
  await blur(view);
  await n.answer();
  const saved = n.acted.filter((x) => x.do === "edit" && x.scope === "b").reduce((text, x) => (x.do === "edit" ? text.slice(0, x.index) + x.insert + text.slice(x.index + x.deleteCount) : text), "");
  expect(saved).toBe("## ");
  stop();
});

test("'/' inside a word, or after something other than a space, opens nothing", async () => {
  const s = slash();
  expect(await s((f, t) => "path/to".slice(f, t), 7, false)).toBeUndefined();
  expect(await s((f, t) => "a /".slice(f, t), 3, false)).toMatchObject({ from: 3, to: 3 });
});

test("turning a block keeps its words: a list item becomes a to-do, numbers follow the line before, code is fenced", () => {
  const all = turnings(decodeSlashCommands({}));
  const by = (label: string) => all.find((t) => t.label === label);
  expect(by("To-do list")?.turn("- milk", "").text).toBe("- [ ] milk");
  expect(by("Numbered list")?.turn("eggs", "1. milk").text).toBe("2. eggs");
  expect(by("Text")?.turn("## heading", "").text).toBe("heading");
  expect(by("Code")?.turn("> x = 1", "")).toEqual({ text: "```\nx = 1\n```", cursor: 9 });
  expect(by("Heading 1")?.turn("```\nx = 1\n```", "").text).toBe("# x = 1");
});

/** Drags the block on line `from` by its handle to past the middle of line `to`, and lets go. */
async function dragBlock(host: HTMLElement, view: InstanceType<typeof EditorView>, from: number, to: number) {
  const y = (line: number, at: number) => {
    const b = view.lineBlockAt(view.state.doc.line(line).from);
    return view.documentTop + b.top + b.height * at;
  };
  const frame = host.querySelector(".document-frame");
  const grip = host.querySelector(".block-handle-grip");
  if (frame === null || grip === null) throw new Error("no handle");
  const pointer = (type: string, clientY: number, buttons = 1) => new window.PointerEvent(type, { bubbles: true, button: 0, buttons, pointerId: 1, clientX: 10, clientY }) as unknown as Event;
  frame.dispatchEvent(pointer("pointermove", y(from, 0.5), 0));
  await settled();
  expect(host.querySelector(".block-handle")?.getAttribute("data-state")).toBe("shown");
  grip.dispatchEvent(pointer("pointerdown", y(from, 0.5)));
  grip.dispatchEvent(pointer("pointermove", y(to, 0.8)));
  await settled();
  const line = host.querySelector(".block-drop");
  const lifted = [...host.querySelectorAll(".cm-line.block-dragged")].map((l) => l.textContent);
  (window.document as unknown as Document).dispatchEvent(pointer("pointerup", y(to, 0.8), 0));
  await settled();
  return { line, lifted };
}

test("a block dragged by its handle shows where it would land, moves there, and the page's order moves it with one change", async () => {
  const n = node();
  const { host, view, stop } = drawWith(n, () => pageOf([block("a", "one"), block("b", "two"), block("c", "three")], ["a", "b", "c"]), {}, { handles: true });
  const shown = await dragBlock(host, view, 1, 3);
  expect(shown.line).not.toBeNull();
  expect(shown.lifted).toEqual(["one"]);
  expect(lines(host)).toEqual(["two", "three", "one"]);
  expect(host.querySelector(".block-drop")).toBeNull();
  expect(n.acted).toEqual([{ do: "change", scope: "page", prop: "order", changes: [{ movableList: "ids", move: 0, to: 2 }] }]);
  // The node answers late; the block stays where it was dropped meanwhile and after.
  await Bun.sleep(30);
  expect(lines(host)).toEqual(["two", "three", "one"]);
  await n.answer();
  expect(lines(host)).toEqual(["two", "three", "one"]);
  stop();
});

test("a drag the page's order refuses puts the block back, and says why", async () => {
  const n = node((a) => a.do === "change");
  const { host, view, stop } = drawWith(n, () => pageOf([block("a", "one"), block("b", "two"), block("c", "three")], ["a", "b", "c"]), {}, { handles: true });
  await dragBlock(host, view, 3, 1);
  expect(lines(host)).toEqual(["one", "three", "two"]);
  await n.answer();
  expect(lines(host)).toEqual(["one", "two", "three"]);
  expect(host.querySelector(".page [data-failed]")?.textContent).toBe("The order can't be changed here.");
  stop();
});

test("the handle's menu deletes, duplicates and turns a block into another type", async () => {
  const n = node();
  const all = turnings(decodeSlashCommands({}));
  const { host, view, stop } = drawWith(n, () => pageOf([block("a", "one"), block("b", "two")], ["a", "b"]), { turnings: () => all }, { handles: true });
  const hover = async (line: number) => {
    const b = view.lineBlockAt(view.state.doc.line(line).from);
    host.querySelector(".document-frame")?.dispatchEvent(new window.PointerEvent("pointermove", { bubbles: true, clientX: 10, clientY: view.documentTop + b.top + b.height / 2 }) as unknown as Event);
    await settled();
  };
  const choose = (selector: string) => {
    host.querySelector<HTMLButtonElement>(selector)?.click();
  };
  await hover(2);
  choose(".block-handle-grip");
  choose('[data-turn="Heading 1"]');
  expect(lines(host)).toEqual(["one", "# two"]);
  await hover(1);
  choose(".block-handle-grip");
  choose('[data-menu="duplicate"]');
  expect(lines(host)).toEqual(["one", "one", "# two"]);
  await blur(view);
  await n.answer();
  expect(n.acted.some((a) => a.do === "make" && a.in === "page" && a.props.text === "one")).toBe(true);
  await hover(3);
  choose(".block-handle-grip");
  choose('[data-menu="delete"]');
  expect(lines(host)).toEqual(["one", "one"]);
  stop();
});

test("while a plain order is replaced by a movable list, a read showing neither moves nothing", async () => {
  const n = node();
  const a = block("a", "onetwo");
  const b = block("b", "three");
  const [page, setPage] = createSignal(pageOf([a, b]));
  const { host, view, stop } = draw(n, page);
  view.dispatch({ selection: { anchor: 3 } });
  view.contentDOM.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event);
  await blur(view);
  await n.answer();
  expect(lines(host)).toEqual(["one", "two", "three"]);
  // The order cleared, before the movable list: the new block is listed where it was born, last.
  setPage(pageOf([block("a", "one"), b, block("new1", "two")]));
  await settled();
  expect(lines(host)).toEqual(["one", "two", "three"]);
  setPage(pageOf([block("a", "one"), block("new1", "two"), b], ["a", "new1", "b"]));
  await settled();
  expect(lines(host)).toEqual(["one", "two", "three"]);
  stop();
});
