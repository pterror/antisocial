/**
 * The thread, forum and label modules drawn against fakes of what each needs: a thread's summary,
 * starting one, the thread beside the list, its people and archiving it, the channel list's threads,
 * the threads list's groups, a forum's labels and orders, and the forecast of a thread being started.
 * Each acts only through what it's handed and says failures in place.
 */
import { expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { EditorView } from "@codemirror/view";
import type { Item, Row } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import type { NewThread } from "../../ui/modules/thread-start.tsx";
import type { Label } from "../../ui/parts/labels.tsx";
import type { Inside, Started, Thread } from "../../ui/parts/threads.ts";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const solid = await import("solid-js");
const { render } = await import("solid-js/web");
const { createSignal } = solid;

/** The editor as a bare CodeMirror view: its own needs a layout. */
function BareEditor(props: { value: string; onChange: (text: string) => void; onView?: (view: EditorView | null) => void }) {
  let parent!: HTMLDivElement;
  solid.onMount(() => {
    const view = new EditorView({ doc: props.value, parent, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    props.onView?.(view);
    solid.onCleanup(() => { view.destroy(); });
  });
  return <div ref={parent} />;
}
void mock.module("../../public/text/editor.tsx", () => ({ Editor: BareEditor }));
const { threadSummary, threadSummaryOptions } = await import("../../ui/modules/thread-summary.tsx");
const { threadStart, threadStartOptions } = await import("../../ui/modules/thread-start.tsx");
const { threadView, threadViewOptions } = await import("../../ui/modules/thread-view.tsx");
const { threadJoin, threadJoinOptions } = await import("../../ui/modules/thread-join.tsx");
const { threadArchive, threadArchiveOptions } = await import("../../ui/modules/thread-archive.tsx");
const { ThreadsUnder } = await import("../../ui/modules/channel-threads.tsx");
const { grouped } = await import("../../ui/modules/threads-browser.tsx");
const { labelFilter, labelFilterOptions } = await import("../../ui/modules/label-filter.tsx");
const { labels, labelsOptions, LabelList } = await import("../../ui/modules/labels.tsx");
const { Chooser } = await import("../../ui/parts/labels.tsx");
const { sorted } = await import("../../ui/parts/order.ts");
const { EXPECTED } = await import("../../client/expected.ts");

const settled = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
const icon = (meaning: string, label?: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};
const draw = (node: () => import("solid-js").JSX.Element): HTMLElement => {
  const host = document.createElement("div");
  document.body.append(host);
  render(node, host);
  return host;
};
const editor = { provide: () => () => undefined, keysOf: () => undefined };
const ok = (): Promise<Answered> => Promise.resolve({ ok: true });
const no = (): Promise<Answered> => Promise.resolve({ ok: false, reason: "You aren't allowed to do that here." });
const H = 3_600_000;
const row = (thing: string, item: Partial<Item>, at = Date.now() - H): Row => ({ thing, pos: at * 1000, item: { author: null, made_at: new Date(at).toISOString(), is: {}, ...item } });
const message = (id: string, text: string, by = "dae", at = Date.now() - H): Row => row(id, { author: by, is: { said: { body: text } } }, at);
const thread = (id: string, name: string, by = "tomek", at = Date.now() - 5 * H): Row => row(id, { author: by, is: { named: { name }, channel: { style: "thread" } } }, at);
const listed = (thing: string, name: string, more: Partial<Thread> = {}): Thread => ({ thing, name, last: new Date().toISOString(), closed: false, actor: "tomek", on: "general", people: 1, mine: false, ...more });
const label = (id: string, name: string, more: Partial<Label> = {}): Label => ({ label: id, name, emoji: null, background: null, color: null, most: null, ...more });
const inside = (messages: Row[], more = false): Inside => ({ ready: () => true, messages: () => messages, more: () => more });
const submit = async (host: Element) => {
  host.querySelector("form")?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event);
  await settled();
};
const typeIn = async (host: Element, text: string) => {
  const content = host.querySelector<HTMLElement>(".cm-content");
  const view = content === null ? null : EditorView.findFromDOM(content);
  view?.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  await settled();
};
const input = (el: HTMLInputElement | null, value: string) => {
  if (el === null) return;
  el.value = value;
  el.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
};

test("a thread's summary: under its message its name, count and latest; as itself who started it; a forum card's parts; pressing opens it", () => {
  const opened: string[] = [];
  const said = [message("a", "saturday works!!", "dae", Date.now() - 2 * H), message("b", "i'll bring the thermos", "priya")];
  const walk: Started = { thing: "t1", name: "saturday walk", by: "tomek", at: 0 };
  let within = inside(said);
  const n = { thread: (r: Row) => (r.thing === "m" ? null : walk), open: (id: string) => { opened.push(id); }, inside: () => within, first: () => () => message("z", "the very first"), nameOf: (id: string) => id, picture: () => null, icon };
  const drawn = (options: Record<string, string[] | number | string>, r: Row) => draw(() => threadSummary(threadSummaryOptions.decode(options), n).item(r, 0));
  const box = drawn({ parts: ["started", "name", "count", "latest"] }, message("s", "who's free saturday?"));
  expect(box.querySelector(".thread-started")).toBeNull();
  expect(box.querySelector(".thread-summary-name")?.textContent).toBe("saturday walk");
  expect(box.querySelector(".thread-summary-count")?.textContent).toBe("2 Messages");
  expect(box.querySelector(".thread-summary-latest")?.textContent).toContain("i'll bring the thermos");
  box.querySelector<HTMLButtonElement>(".thread-summary-count")?.click();
  expect(opened).toEqual(["t1"]);
  expect(drawn({ parts: ["started"] }, thread("t1", "saturday walk")).querySelector(".thread-started")?.textContent).toContain("tomek started a thread: saturday walk");
  expect(drawn({}, message("m", "hi")).textContent).toBe("");
  const card = drawn({ parts: ["first", "count"], uncounted: 1, one: "Message" }, thread("t1", "saturday walk"));
  expect(card.querySelector(".thread-summary-first")?.textContent).toBe("dae: saturday works!!");
  expect(card.querySelector(".thread-summary-count")?.textContent).toBe("1 Message");
  within = inside(said, true);
  const long = drawn({ parts: ["first", "count"] }, thread("t1", "saturday walk"));
  expect(long.querySelector(".thread-summary-first")?.textContent).toBe("dae: the very first");
  expect(long.querySelector(".thread-summary-count")?.textContent).toBe("2+ Messages");
});

test("starting a thread from a message: the thread, then its first message, then it opens; a refusal is said in place, and what was made isn't made twice", async () => {
  const started: NewThread[] = [];
  const said: string[] = [];
  const opened: string[] = [];
  const [open, setOpen] = createSignal<{ on: string | null } | null>({ on: "s" });
  let start = no;
  let say = no;
  const host = draw(() => threadStart(threadStartOptions.decode({ archiveAfter: 60 }), {
    start: (t) => { started.push(t); return start(); },
    say: (place, text) => { said.push(`${place === started.at(-1)?.key ? "it" : place}: ${text}`); return say(); },
    message: (id) => () => message(id, "who's free saturday?"),
    editor, suggest: [], opened: open, close: () => { setOpen(null); }, open: (id) => { opened.push(id); }, offered: () => [], drawItem: (r) => <article data-drawn={r.thing} />, icon,
  }).draw());
  await settled();
  expect(host.querySelector('[data-drawn="s"]')).not.toBeNull();
  input(host.querySelector<HTMLInputElement>(".thread-start-name input"), "saturday walk");
  await typeIn(host, "thinking the reservoir");
  await submit(host);
  expect(host.textContent).toContain("You aren't allowed");
  expect(host.querySelector<HTMLElement>(".cm-content")?.textContent).toBe("thinking the reservoir");
  expect(said).toEqual([]);
  start = ok;
  await submit(host);
  expect(started.length).toBe(2);
  expect(opened).toEqual([]);
  say = ok;
  await submit(host);
  expect(started.length).toBe(2);
  expect(started[1]).toMatchObject({ on: "s", name: "saturday walk", labels: [], idle: 60 });
  expect(said).toEqual(["it: thinking the reservoir", "it: thinking the reservoir"]);
  expect(opened).toEqual([started[1]?.key ?? ""]);
  expect(open()).toBeNull();
});

test("a forum's New Post: a button until pressed, labels from the channel's list, and nothing sent until a required one is chosen", async () => {
  const started: NewThread[] = [];
  const host = draw(() => threadStart(threadStartOptions.decode({ collapsed: "New Post", labels: 5, require: true }), {
    start: (t) => { started.push(t); return ok(); }, say: ok, message: () => () => null,
    editor, suggest: [], opened: () => null, close: () => undefined, open: () => undefined, offered: () => [label("l1", "sighting", { emoji: "🐸" }), label("l2", "question", { emoji: "❓" })], drawItem: () => null, icon,
  }).draw());
  expect(host.querySelector(".thread-start")).toBeNull();
  host.querySelector<HTMLButtonElement>(".thread-start-open")?.click();
  await settled();
  input(host.querySelector<HTMLInputElement>(".thread-start-name input"), "eleven frogs");
  await typeIn(host, "counted at dusk");
  expect(host.querySelector(".thread-start-note")).not.toBeNull();
  await submit(host);
  expect(started).toEqual([]);
  const choices = [...host.querySelectorAll<HTMLButtonElement>(".label-choice")];
  expect(choices.map((c) => c.textContent)).toEqual(["🐸sighting", "❓question"]);
  choices[0]?.click();
  await settled();
  await submit(host);
  expect(started[0]).toMatchObject({ on: null, name: "eleven frogs", labels: ["l1"], idle: 4320 });
});

test("the thread beside the list: the message it's about, what was said oldest first, archived said over the field; close leaves it", async () => {
  const [panel, setPanel] = createSignal<string | null>("t1");
  const rows = [message("b", "found a trolley"), message("a", "bring gloves")];
  const asked: number[] = [];
  const host = draw(() => threadView(threadViewOptions.decode({}), {
    panel: { get: panel, set: setPanel },
    open: () => ({
      thread: () => thread("t1", "pond cleanup"), refused: () => false, closed: () => true, about: () => message("s", "cleanup this weekend"),
      said: { rows: () => rows, ids: () => rows.map((r) => r.thing), row: () => undefined, ready: () => true, current: () => true, refused: () => null, older: (n) => { asked.push(n); }, whole: () => asked.length > 0 },
    }),
    say: ok, provide: () => () => undefined, editor, linkTo: (id) => `/channels/x/${id}`, suggest: [], drawItem: (r, depth) => <article data-drawn={`${r.thing}@${String(depth)}`} />, icon,
  }).draw());
  await settled();
  expect(host.querySelector(".thread-view-name")?.textContent).toBe("pond cleanup");
  expect([...host.querySelectorAll("[data-drawn]")].map((e) => e.getAttribute("data-drawn"))).toEqual(["s@1", "a@0", "b@0"]);
  expect(asked.length).toBe(1);
  expect(host.querySelector(".thread-view-note")?.textContent).toContain("archived");
  expect(host.querySelector(".thread-view-full")?.getAttribute("href")).toBe("/channels/x/t1");
  host.querySelector<HTMLButtonElement>(".thread-view-head .close")?.click();
  await settled();
  expect(panel()).toBeNull();
  expect(host.querySelector(".thread-view")).toBeNull();
});

test("a thread's people and joining; archiving by hand; a refusal said in place", async () => {
  const acts: [string, boolean][] = [];
  const join = draw(() => threadJoin(threadJoinOptions.decode({}), { thread: () => "t1", count: () => 3, people: () => () => [{ id: "dae", name: "dae" }], joined: () => false, join: (t, yes) => { acts.push([`join ${t}`, yes]); return ok(); }, icon }).draw());
  expect(join.querySelector(".thread-members-count")?.textContent).toBe("3");
  expect(join.querySelector(".thread-join-toggle")?.textContent).toBe("Join Thread");
  join.querySelector<HTMLButtonElement>(".thread-join-toggle")?.click();
  join.querySelector<HTMLButtonElement>(".thread-members-open")?.click();
  await settled();
  expect(join.querySelector(".thread-members h2")?.textContent).toBe("1 member");
  const archive = draw(() => threadArchive(threadArchiveOptions.decode({}), { thread: () => "t1", closed: () => false, close: (t, yes) => { acts.push([`close ${t}`, yes]); return no(); }, icon }).draw());
  archive.querySelector<HTMLButtonElement>(".thread-archive-toggle")?.click();
  await settled();
  expect(acts).toEqual([["join t1", true], ["close t1", true]]);
  expect(archive.textContent).toContain("You aren't allowed");
  expect(draw(() => threadArchive(threadArchiveOptions.decode({}), { thread: () => null, closed: () => false, close: ok, icon }).draw()).textContent).toBe("");
});

test("the channel list's threads: open ones the viewer is in and the one shown; the threads list groups them", () => {
  const all = [listed("t1", "walk", { mine: true }), listed("t2", "heron club"), listed("t3", "cleanup", { mine: true, closed: true })];
  const links = (shown: string | null) => [...draw(() => <ThreadsUnder n={{ nameOf: () => "#general", threads: () => all, shown: () => shown, linkTo: (id) => `/t/${id}` }} channel="general" />).querySelectorAll(".channel-thread")].map((a) => a.getAttribute("href"));
  expect(links(null)).toEqual(["/t/t1"]);
  expect(links("t3")).toEqual(["/t/t1", "/t/t3"]);
  const g = grouped(all, "");
  expect([g.joined, g.active, g.archived].map((l) => l.map((t) => t.thing))).toEqual([["t1"], ["t2"], ["t3"]]);
  expect(grouped(all, "HERON").active.map((t) => t.thing)).toEqual(["t2"]);
});

test("a forum's order: by when something was last said, or by when it was posted", () => {
  const rows = [thread("new", "new", "a", 3000), thread("old", "old", "a", 1000)];
  const last: Record<string, number> = { new: 3000, old: 9000 };
  expect(sorted(rows, "active", (r) => last[r.thing] ?? 0, 10_000).map((r) => r.thing)).toEqual(["old", "new"]);
  expect(sorted(rows, "newest", () => 0, 10_000).map((r) => r.thing)).toEqual(["new", "old"]);
});

test("the label filter narrows to chosen labels and clears", async () => {
  const [chosen, setChosen] = createSignal<readonly string[]>([]);
  const host = draw(() => labelFilter(labelFilterOptions.decode({}), { offered: () => [label("l1", "sighting"), label("l2", "art")], chosen: { get: chosen, set: setChosen } }).draw());
  const pills = [...host.querySelectorAll<HTMLButtonElement>(".label-filter-choice")];
  pills[0]?.click();
  pills[1]?.click();
  expect(chosen()).toEqual(["l1", "l2"]);
  pills[0]?.click();
  expect(chosen()).toEqual(["l2"]);
  await settled();
  host.querySelector<HTMLButtonElement>(".label-filter-clear")?.click();
  expect(chosen()).toEqual([]);
});

test("a post's labels are pills, chosen by its author where the options let them, several up to the most", () => {
  const put: (readonly string[])[] = [];
  const post = row("p", { author: "dae", is: { named: { name: "eleven frogs" }, labeled: [{ label: "l1" }] as never } });
  const drawn = (me: string, choose: boolean) => draw(() => labels(labelsOptions.decode({ max: 2, choose }), { me, offered: () => [label("l1", "sighting", { emoji: "🐸" }), label("l2", "art")], put: (_i, l) => { put.push(l); return ok(); }, icon }).item(post, 0));
  expect([...drawn("dae", true).querySelectorAll(".labels > .label-pill")].map((p) => p.textContent)).toEqual(["🐸sighting"]);
  expect(drawn("dae", true).querySelector(".labels-open")).not.toBeNull();
  expect(drawn("dae", false).querySelector(".labels-open")).toBeNull();
  expect(drawn("priya", true).querySelector(".labels-open")).toBeNull();
  const chosen: string[][] = [];
  const pick = draw(() => <Chooser offered={[label("a", "a"), label("b", "b"), label("c", "c")]} value={["a", "b"]} max={2} label="Tags" onChange={(v) => chosen.push(v)} />);
  const buttons = [...pick.querySelectorAll<HTMLButtonElement>(".label-choice")];
  expect(buttons.map((b) => b.disabled)).toEqual([false, false, true]);
  buttons[0]?.click();
  expect(chosen).toEqual([["b"]]);
  expect(put).toEqual([]);
});

test("a place's list of labels is added to and taken from, with no name twice", async () => {
  const did: string[] = [];
  const host = draw(() => <LabelList o={labelsOptions.decode({ label: "Tag" })} n={{ offered: () => [label("l1", "sighting")], add: (name, look) => { did.push(`add ${name} ${look.emoji ?? ""}`); return ok(); }, change: ok, remove: (l) => { did.push(`remove ${l.label}`); return ok(); } }} />);
  const name = host.querySelector<HTMLInputElement>('input[aria-label="New tag"]');
  input(name, "sighting");
  await submit(host);
  expect(did).toEqual([]);
  input(name, "art");
  input(host.querySelector<HTMLInputElement>(".labels-add-emoji"), "🎨");
  await submit(host);
  host.querySelector<HTMLButtonElement>(".labels-remove")?.click();
  expect(did).toEqual(["add art 🎨", "remove l1"]);
});

test("a thread being started is there at once: in the channel, or in the message it's about", () => {
  const items: Record<string, Item> = { general: { author: null, made_at: "", is: { channel: { style: "text" } } }, m: { author: "dae", made_at: "", is: { said: { body: "hi" } } } };
  const around = { me: "me", at: 5000, nth: 0, request: "r", item: (id: string) => items[id], newest: () => 0 } as unknown as Parameters<NonNullable<(typeof EXPECTED)["start_thread"]>>[1];
  const expected = (on: string) => EXPECTED.start_thread?.({ on, name: "walk", key: "t9" }, around) ?? [];
  expect(expected("general").find((e) => "in" in e)).toMatchObject({ in: "general", thing: "t9", quiet: true });
  const about = expected("m").find((e) => "alter" in e);
  const altered = about !== undefined && "alter" in about && items.m !== undefined ? about.alter(items.m) : null;
  expect(altered?.parts?.map((p) => p.thing)).toEqual(["t9"]);
});
