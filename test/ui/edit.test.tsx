/** Changing a message's words: who may, how a changed one says so, its versions, and saving. */
import { expect, mock, test } from "bun:test";
import { calls, draw, icon, press, settled, submit, texts } from "./draw.ts";
import { EditorView } from "@codemirror/view";
import type { Row } from "../../client/index.ts";
import type { Obj } from "../../public/space/options.ts";

const solid = await import("solid-js");
let view: EditorView | undefined;
/** The editor as a bare CodeMirror view: its own needs a layout. */
function BareEditor(props: { value: string; onChange: (text: string) => void; onView?: (view: EditorView | null) => void }) {
  let parent!: HTMLDivElement;
  solid.onMount(() => {
    const made = new EditorView({ doc: props.value, parent, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    view = made;
    props.onView?.(made);
    solid.onCleanup(() => { made.destroy(); });
  });
  return <div ref={parent} />;
}
void mock.module("../../public/text/editor.tsx", () => ({ Editor: BareEditor }));
const { edit, editOptions } = await import("../../ui/modules/edit.tsx");

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const message = (body: string, more: { author?: string; made?: number; edited?: number } = {}): Row => ({ thing: "m", pos: 1, item: { author: more.author ?? "me", made_at: ago(more.made ?? 0), is: { said: { body, ...(more.edited === undefined ? {} : { edited_at: ago(more.edited) }) } } } });
const drawn = (o: Obj, row: Row) => {
  const change = calls<[string, string]>();
  const [editing, set] = solid.createSignal<string | null>(null);
  const host = draw(() => edit(editOptions.decode(o), { change: change.run, me: "me", nameOf: (p) => p, versions: () => () => [{ until: Date.now() - 1000, body: "first" }], editing: { get: editing, set }, editor: { provide: () => () => undefined, keysOf: () => undefined }, icon }).item(row, 0));
  return { host, change };
};
const retype = async (text: string) => { view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }); await settled(); };

test("only the author may change it, while the platform lets them", () => {
  const offered = (o: Obj, row: Row) => drawn({ part: "tool", ...o }, row).host.querySelector(".edit-open") !== null;
  expect(offered({}, message("hi"))).toBe(true);
  expect(offered({}, message("hi", { author: "ben" }))).toBe(false);
  expect(offered({ within: 60 }, message("hi", { made: 61 * 60_000 }))).toBe(false);
});

test("a changed message says so as each platform writes it, and opens its versions where they're offered", async () => {
  const changed = message("now", { made: 3 * 3_600_000, edited: 2 * 3_600_000 });
  const mark = (o: Obj, row = changed) => texts(drawn({ part: "mark", ...o }, row).host, ".edited");
  expect(mark({ marker: "edited" })).toEqual(["(edited)"]);
  expect(mark({ marker: "edited-ago" })).toEqual(["Edited 2h ago"]);
  expect(mark({ marker: "none" })).toEqual([]);
  expect(mark({}, message("now"))).toEqual([]);
  const { host } = drawn({ part: "mark", marker: "last-edited", history: true }, changed);
  await press(host, "button.edited");
  expect(texts(host, ".edit-version .text")).toEqual(["now", "first"]);
});

test("saving changes the words, unless they're the same; a refusal is said in place and the words kept", async () => {
  const { host, change } = drawn({}, message("frgo"));
  await press(host, ".edit-open");
  await submit(host, "form");
  expect(change.of).toEqual([]);
  expect(host.querySelector(".edit-form")).toBeNull();
  await press(host, ".edit-open");
  await retype("frog");
  change.answer({ ok: false, reason: "You aren't allowed to do that here." });
  await submit(host, "form");
  expect(texts(host, "[data-failed]")).toEqual(["You aren't allowed to do that here."]);
  expect(texts(host, ".cm-content")).toEqual(["frog"]);
  change.answer({ ok: true });
  await submit(host, "form");
  expect(change.of.at(-1)).toEqual(["m", "frog"]);
  expect(host.querySelector(".edit-form")).toBeNull();
});
