/**
 * The document module over real devices and the relay: a page open on one device follows a reorder
 * made on another while it's open, and a drag on the open one reaches the other, with both reorders
 * kept in the page's movable list; a to-do ticked on one device is ticked on the other; and a block
 * stored with its type in its text is stored typed once it's changed.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { make } from "../src/inputs.ts";
import { perform } from "../src/actions.ts";
import { items, view } from "../src/views.ts";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { createRoot } = await import("solid-js");
const { render } = await import("solid-js/web");
const { EditorView } = await import("@codemirror/view");
const { document: documentModule, decodeDocument } = await import("../public/space/modules/document.tsx");
const { createLoaded } = await import("../public/space/read.ts");
type Thing = import("../public/things.ts").Thing;

let n: Net;
let alice: Person, bob: Person;
let page = "";
const blocks: string[] = [];
beforeAll(async () => {
  n = await net("alice", "bob");
  ({ alice, bob } = n.people as Record<"alice" | "bob", Person>);
  const vault = await ok(alice, make("vault", { name: "alice's notes" }));
  page = await ok(alice, make("page", { in: vault, props: { title: "shared" }, readers: [`read@${vault}`, bob.id], writers: [bob.id] }));
  for (const text of ["one", "two", "three"]) blocks.push(await ok(alice, make("block", { in: page, props: { text }, readers: [`read@${page}`] })));
  await ok(alice, { do: "change", scope: page, prop: "order", changes: blocks.map((b) => ({ movableList: "ids", push: b })) });
  await n.settle();
  await fetch(bob, page);
  await n.settle();
});
afterAll(() => n.stop());

/** Alice's page as her device shows it, read again on each change there into one store, as the app reads it. */
function opened(on = page) {
  const host = window.document.createElement("div") as unknown as HTMLDivElement;
  window.document.body.append(host as unknown as Node as never);
  const done = createRoot((dispose) => {
    const loaded = createLoaded<Thing>();
    const read = () => { loaded.set({ state: "ready", value: view(alice.device, alice.who, on, 2) }); };
    read();
    const stopHearing = alice.device.onChange(read);
    const shown = () => {
      const l = loaded.loaded();
      return l.state === "ready" ? l.value : null;
    };
    const stop = render(() => documentModule(decodeDocument({ wait: 5, handles: true }), {
      act: (a) => perform(alice.device, alice.id, a),
      editor: { provide: () => () => undefined, keysOf: () => undefined },
      shown,
      suggest: [],
      turnings: () => [],
      pages: () => Promise.resolve([]),
      go: () => undefined,
      icon: () => null,
    }).draw(), host);
    return () => { stop(); stopHearing(); dispose(); };
  });
  const editor = host.querySelector(".cm-editor");
  const v = editor === null ? null : EditorView.findFromDOM(editor as HTMLElement);
  if (v === null) throw new Error("no editor");
  return { host, view: v, close: done };
}

const lines = (host: HTMLElement) => [...host.querySelectorAll(".cm-line")].map((l) => l.textContent);
const settled = async () => {
  await n.settle();
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

test("a reorder made on another device moves the blocks of the document open here", async () => {
  const doc = opened();
  expect(lines(doc.host)).toEqual(["one", "two", "three"]);
  await ok(bob, { do: "change", scope: page, prop: "order", changes: [{ movableList: "ids", move: 2, to: 0 }] });
  await settled();
  expect(lines(doc.host)).toEqual(["three", "one", "two"]);
  doc.close();
});

test("reorders made at once here and there both stay, merged by the page's movable list", async () => {
  const doc = opened();
  expect(lines(doc.host)).toEqual(["three", "one", "two"]);
  const [b1, b2, b3] = blocks as [string, string, string];
  // Bob moves "one" first; alice, not having heard yet, puts "three" last. Both are moves in the one list.
  await perform(bob.device, bob.id, { do: "change", scope: page, prop: "order", changes: [{ movableList: "ids", move: 1, to: 0 }] });
  await perform(alice.device, alice.id, { do: "change", scope: page, prop: "order", changes: [{ movableList: "ids", move: 0, to: 2 }] });
  await settled();
  const there = items(bob.device, bob.who, page);
  expect(items(alice.device, alice.who, page)).toEqual(there);
  expect(new Set(there)).toEqual(new Set([b1, b2, b3]));
  const words = new Map([[b1, "one"], [b2, "two"], [b3, "three"]]);
  expect(lines(doc.host)).toEqual(there.map((id) => words.get(id) ?? ""));
  doc.close();
});

test("a to-do ticked in the open document is ticked on another device, and one ticked there is ticked here", async () => {
  const list = await ok(alice, make("page", { in: page, props: { title: "list" }, readers: [`read@${page}`], writers: [bob.id] }));
  const milk = await ok(alice, make("block", { in: list, props: { type: "to-do", text: "milk" }, readers: [`read@${list}`], writers: [bob.id] }));
  await settled();
  await fetch(bob, list);
  await settled();
  const doc = opened(list);
  const box = () => doc.host.querySelector<HTMLInputElement>("input.block-check");
  expect(box()?.checked).toBe(false);
  box()?.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true, cancelable: true }) as unknown as Event);
  doc.view.contentDOM.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }) as unknown as Event);
  await settled();
  await Bun.sleep(30);
  await settled();
  expect(bob.device.world.state(milk)?.props.checked).toBe(true);
  expect(bob.device.world.state(milk)?.props.text).toBe("milk");
  await ok(bob, { do: "set", scope: milk, prop: "checked", value: false });
  await settled();
  expect(box()?.checked).toBe(false);
  doc.close();
});

test("a block stored with its type as markdown is drawn typed, and stored typed once someone changes it", async () => {
  const old = await ok(alice, make("page", { in: page, props: { title: "old" }, readers: [`read@${page}`] }));
  const heading = await ok(alice, make("block", { in: old, props: { text: "# Old title" }, readers: [`read@${old}`] }));
  const todo = await ok(alice, make("block", { in: old, props: { text: "- [x] done before" }, readers: [`read@${old}`] }));
  await settled();
  const doc = opened(old);
  expect(lines(doc.host)).toEqual(["Old title", "done before"]);
  doc.view.dispatch({ changes: { from: 9, insert: "!" }, userEvent: "input.type" });
  doc.view.contentDOM.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }) as unknown as Event);
  await settled();
  await Bun.sleep(30);
  await settled();
  expect(alice.device.world.state(heading)?.props).toMatchObject({ type: "heading-1", text: "Old title!" });
  expect(alice.device.world.state(todo)?.props).toEqual({ text: "- [x] done before" });
  expect(lines(doc.host)).toEqual(["Old title!", "done before"]);
  doc.close();
});
