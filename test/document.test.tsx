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
const pageOf = (blocks: Thing[]): Thing => ({ id: "page", held: true, kind: "page", typed: { kind: "page", title: "A page", body: "", day: null }, contains: blocks });

/** An answer the test gives when it says, to each action in turn. */
function node() {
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
        next(a?.do === "make" ? { ok: true, made: `new${String(++made)}` } : { ok: true });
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
  const stop = render(() => documentModule(decodeDocument({ wait: 5 }), { act: n.act, editor: { provide: () => () => undefined, keysOf: () => undefined }, shown: page }).draw(), host);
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

test("Enter makes a new block after the one it splits, and the page's order says where", async () => {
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
    { do: "set", scope: "page", prop: "order", value: ["a", "new1"] },
  ]);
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
  expect(n.acted[3]).toEqual({ do: "set", scope: "page", prop: "order", value: ["a"] });
  await n.answer();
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
  expect(n.acted[1]).toEqual({ do: "set", scope: "page", prop: "order", value: ["new1"] });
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
