/**
 * Round 20's thread, forum and label modules drawn against fakes of the shapes each declares (no
 * session, no API): a thread's summary under its starter and as a forum post, starting a thread
 * (with required tags), the thread beside the list, its members and archive, the channel list's
 * threads, the threads list's groups, the label filter, a viewer's choice, and labels with emoji
 * chosen several at a time. Each acts only through what it's handed and says failures in place.
 */
import { expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { EditorView } from "@codemirror/view";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const solid = await import("solid-js");
const { render } = await import("solid-js/web");
const { createSignal } = solid;

/** The editor as a bare CodeMirror view, as in media-modules.test.tsx. */
function BareEditor(props: { value: string; onChange: (text: string) => void; onView?: (view: EditorView | null) => void }) {
  let parent!: HTMLDivElement;
  solid.onMount(() => {
    const view = new EditorView({ doc: props.value, parent, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    props.onView?.(view);
    solid.onCleanup(() => { view.destroy(); });
  });
  return <div ref={parent} />;
}
void mock.module("../public/text/editor.tsx", () => ({ Editor: BareEditor }));
const { threadSummary, decodeThreadSummary } = await import("../public/space/modules/thread-summary.tsx");
const { threadStart, decodeThreadStart } = await import("../public/space/modules/thread-start.tsx");
const { threadView, decodeThreadView } = await import("../public/space/modules/thread-view.tsx");
const { threadJoin, decodeThreadJoin } = await import("../public/space/modules/thread-join.tsx");
const { threadArchive, decodeThreadArchive } = await import("../public/space/modules/thread-archive.tsx");
const { ThreadsUnder } = await import("../public/space/modules/channel-threads.tsx");
const { grouped } = await import("../public/space/modules/threads-browser.tsx");
const { labelFilter, decodeLabelFilter } = await import("../public/space/modules/label-filter.tsx");
const { choice, decodeChoice } = await import("../public/space/modules/choice.tsx");
const { labels, decodeLabels, Chooser } = await import("../public/space/modules/labels.tsx");
type Thing = import("../src/views.ts").Thing;
type Action = import("../src/actions.ts").Action;
type Json = import("../src/actions.ts").Json;
type Label = import("../src/kinds.ts").Label;
const { labelsJson } = await import("../src/kinds.ts");

const settled = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const icon = (meaning: string, label?: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};
const none = () => () => undefined;
const draw = (node: () => import("solid-js").JSX.Element): HTMLElement => {
  const host = document.createElement("div");
  document.body.append(host);
  render(node, host);
  return host;
};
const editor = { provide: () => () => undefined, keysOf: () => undefined };
const H = 3_600_000;
const message = (id: string, text: string, by = "dae", at = Date.now() - H): Thing => ({ id, held: true, kind: "message", owner: { id: by, name: by }, at, typed: { kind: "message", text, title: null, image: null, attachments: [], published: at, replyTo: null } });
const thread = (id: string, name: string, said: Thing[], extra: Partial<Thing> & { archiveAfter?: number; archived?: boolean; tags?: string[] } = {}): Thing => {
  const { archiveAfter, archived, tags, ...rest } = extra;
  return {
    id,
    held: true,
    kind: "place.thread",
    owner: { id: "tomek", name: "tomek" },
    at: Date.now() - 5 * H,
    contains: said,
    typed: { kind: "place", place: "place.thread", name, topic: "", columns: [], look: { composition: null, style: "" } },
    props: { name, ...(archiveAfter === undefined ? {} : { archiveAfter }), ...(archived === undefined ? {} : { archived }), ...(tags === undefined ? {} : { tags }) },
    ...rest,
  };
};
const channel = (sets: Record<string, Label[]> = {}): Thing => ({ id: "general", held: true, kind: "place.channel", name: "general", typed: { kind: "place", place: "place.channel", name: "general", topic: "", columns: [], look: { composition: null, style: "" } }, props: Object.fromEntries(Object.entries(sets).map(([k, v]) => [k, labelsJson(v)])) });
const cell = (v?: Json) => {
  const [get, set] = createSignal<Json | undefined>(v);
  return { get, set: (x: Json) => { set(() => x); return Promise.resolve({ ok: true as const }); } };
};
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

test("a thread's summary: under its starter its name, count and latest; as a thread item who started it; a forum card's parts; pressing opens it", () => {
  const opened: string[] = [];
  const walk = thread("t1", "saturday walk", [message("a", "saturday works!!", "dae", Date.now() - 2 * H), message("b", "i'll bring the thermos", "priya", Date.now() - H)]);
  const n = { open: (id: string) => { opened.push(id); }, all: null, picture: () => null, icon };
  const starter: Thing = { ...message("s", "who's free saturday?"), contains: [walk] };
  const box = draw(() => threadSummary(decodeThreadSummary({ parts: ["started", "name", "count", "latest"] }), n).item(starter, 0));
  expect(box.querySelector(".thread-started")).toBeNull();
  expect(box.querySelector(".thread-summary-name")?.textContent).toBe("saturday walk");
  expect(box.querySelector(".thread-summary-count")?.textContent).toBe("2 Messages");
  expect(box.querySelector(".thread-summary-latest")?.textContent).toContain("i'll bring the thermos");
  box.querySelector<HTMLButtonElement>(".thread-summary-count")?.click();
  expect(opened).toEqual(["t1"]);
  const own = draw(() => threadSummary(decodeThreadSummary({ parts: ["started"] }), n).item(walk, 0));
  expect(own.querySelector(".thread-started")?.textContent).toContain("tomek started a thread: saturday walk");
  const plain = draw(() => threadSummary(decodeThreadSummary({}), n).item(message("m", "hi"), 0));
  expect(plain.textContent).toBe("");
  const card = draw(() => threadSummary(decodeThreadSummary({ parts: ["first", "count"], uncounted: 1, one: "Message" }), n).item(walk, 0));
  expect(card.querySelector(".thread-summary-first")?.textContent).toBe("dae: saturday works!!");
  expect(card.querySelector(".thread-summary-count")?.textContent).toBe("1 Message");
});

test("starting a thread from a message: its make, then its first message, then it opens; a refusal is said in place", async () => {
  const acts: Action[] = [];
  const [open, setOpen] = createSignal<{ starter: string | null } | null>({ starter: "s" });
  const opened: string[] = [];
  let refuse = true;
  const host = draw(() => threadStart(decodeThreadStart({ archiveAfter: 60 }), {
    changes: none,
    thing: (id) => Promise.resolve(message(id, "who's free saturday?")),
    act: (a) => {
      acts.push(a);
      if (refuse) return Promise.resolve({ ok: false as const, reason: "You aren't allowed to do that here." });
      return Promise.resolve({ ok: true as const, made: a.do === "make" && a.kind === "place.thread" ? "t9" : "m9" });
    },
    editor,
    opened: open,
    close: () => setOpen(null),
    channel: () => channel(),
    openTo: () => "server",
    open: (id) => { opened.push(id); },
    choose: null,
    drawItem: (t) => <article data-drawn={t.id} />,
    icon,
  }).draw());
  await settled();
  expect(host.querySelector('[data-drawn="s"]')).not.toBeNull();
  input(host.querySelector<HTMLInputElement>(".thread-start-name input"), "saturday walk");
  await typeIn(host, "thinking the reservoir");
  await submit(host);
  expect(host.textContent).toContain("You aren't allowed");
  expect(host.querySelector<HTMLElement>(".cm-content")?.textContent).toBe("thinking the reservoir");
  refuse = false;
  acts.length = 0;
  await submit(host);
  expect(acts.map((a) => a.do === "make" ? `${a.kind} in ${String(a.in)}` : a.do)).toEqual(["place.thread in s", "message in t9"]);
  const made = acts[0];
  expect(made?.do === "make" ? { relations: made.relations, readers: made.readers, writers: made.writers, props: made.props } : null).toEqual({ relations: [{ rel: "parent", to: "general" }, { rel: "starter", to: "s" }], readers: ["read@general"], writers: ["write@server"], props: { name: "saturday walk", archiveAfter: 60 } });
  expect(opened).toEqual(["t9"]);
  expect(open()).toBeNull();
});

test("a forum's New Post: a button until pressed, tags from the channel's list, and none sent until a required tag is chosen", async () => {
  const acts: Action[] = [];
  const tags: Label[] = [{ text: "sighting", emoji: "🐸", colours: null }, { text: "question", emoji: "❓", colours: null }];
  const host = draw(() => threadStart(decodeThreadStart({ collapsed: "New Post", labels: { set: "tagsOffered", on: "tags", max: 5 }, require: true }), {
    changes: none,
    thing: () => Promise.reject(new Error("no starter")),
    act: (a) => { acts.push(a); return Promise.resolve({ ok: true as const, made: "p1" }); },
    editor,
    opened: () => null,
    close: () => undefined,
    channel: () => channel({ tagsOffered: tags }),
    openTo: () => "server",
    open: () => undefined,
    choose: Chooser,
    drawItem: () => null,
    icon,
  }).draw());
  expect(host.querySelector(".thread-start")).toBeNull();
  host.querySelector<HTMLButtonElement>(".thread-start-open")?.click();
  await settled();
  input(host.querySelector<HTMLInputElement>(".thread-start-name input"), "eleven frogs");
  await typeIn(host, "counted at dusk");
  expect(host.querySelector(".thread-start-note")).not.toBeNull();
  await submit(host);
  expect(acts).toEqual([]);
  const choices = [...host.querySelectorAll<HTMLButtonElement>(".label-choice")];
  expect(choices.map((c) => c.textContent)).toEqual(["🐸sighting", "❓question"]);
  choices[0]?.click();
  await settled();
  await submit(host);
  const made = acts[0];
  expect(made?.do === "make" ? { in: made.in, props: made.props } : null).toEqual({ in: "general", props: { name: "eleven frogs", archiveAfter: 4320, tags: { text: "sighting", emoji: "🐸" } } });
  expect(acts[1]?.do === "make" ? acts[1].in : null).toBe("p1");
});

test("the thread beside the list: its starter, its messages, archived said over the field; close leaves it", async () => {
  const [panel, setPanel] = createSignal<string | null>("t1");
  const t = thread("t1", "pond cleanup", [message("a", "bring gloves", "priya", Date.now() - 50 * H)], { archiveAfter: 60, relations: [{ rel: "starter", to: { id: "s", name: "s" }, pinned: false }] });
  const host = draw(() => threadView(decodeThreadView({}), {
    changes: none,
    thing: (id) => Promise.resolve(id === "t1" ? t : message(id, "cleanup this weekend")),
    act: () => Promise.resolve({ ok: true as const }),
    provide: () => () => undefined,
    editor,
    panel: { get: panel, set: setPanel },
    openTo: () => "server",
    linkTo: (id) => `/channels/x/${id}`,
    suggest: [],
    drawItem: (item, depth) => <article data-drawn={item.id} data-depth={depth} />,
    icon,
  }).draw());
  await settled();
  expect(host.querySelector(".thread-view-name")?.textContent).toBe("pond cleanup");
  expect([...host.querySelectorAll("[data-drawn]")].map((e) => `${e.getAttribute("data-drawn") ?? ""}@${e.getAttribute("data-depth") ?? ""}`)).toEqual(["s@1", "a@0"]);
  expect(host.querySelector(".thread-view-note")?.textContent).toContain("archived");
  expect(host.querySelector(".thread-view-full")?.getAttribute("href")).toBe("/channels/x/t1");
  host.querySelector<HTMLButtonElement>(".thread-view-head .close")?.click();
  await settled();
  expect(panel()).toBeNull();
  expect(host.querySelector(".thread-view")).toBeNull();
});

test("a thread's members and joining; archiving by hand; both through the acts they're handed", async () => {
  const acts: Action[] = [];
  const t = thread("t1", "walk", [message("a", "hi", "dae")]);
  const join = draw(() => threadJoin(decodeThreadJoin({}), { changes: none, markers: () => Promise.resolve([{ id: "priya", name: "priya", value: "joined" }]), thread: () => t, me: () => "priya", act: (a) => { acts.push(a); return Promise.resolve({ ok: true as const }); }, icon }).draw());
  await settled();
  expect(join.querySelector(".thread-members-count")?.textContent).toBe("3");
  expect(join.querySelector(".thread-join-toggle")?.textContent).toBe("Join Thread");
  join.querySelector<HTMLButtonElement>(".thread-join-toggle")?.click();
  const archive = draw(() => threadArchive(decodeThreadArchive({}), { thread: () => t, act: (a) => { acts.push(a); return Promise.resolve({ ok: false as const, reason: "You aren't allowed to do that here." }); }, now: Date.now, icon }).draw());
  archive.querySelector<HTMLButtonElement>(".thread-archive-toggle")?.click();
  await settled();
  expect(acts).toEqual([
    { do: "make", kind: "mark", in: "t1", props: { member: "joined" }, relations: [], readers: ["read@t1"], writers: [], admins: [], until: null },
    { do: "set", scope: "t1", prop: "archived", value: true },
  ]);
  expect(archive.textContent).toContain("You aren't allowed");
  expect(draw(() => threadArchive(decodeThreadArchive({}), { thread: () => null, act: () => Promise.resolve({ ok: true as const }), now: Date.now, icon }).draw()).textContent).toBe("");
});

test("the channel list's threads: active ones the viewer joined and the one shown, not archived ones; the threads list groups them", async () => {
  const mine = thread("t1", "walk", [message("a", "hi", "priya")]);
  const theirs = thread("t2", "heron club", [message("b", "in", "dae")]);
  const old = thread("t3", "cleanup", [message("c", "gloves", "priya", Date.now() - 48 * H)], { archiveAfter: 60 });
  const host = draw(() => <ThreadsUnder n={{ changes: none, backlinks: (_s, rel) => Promise.resolve(rel === "parent" ? [mine, theirs, old] : []), me: () => "priya", shown: () => null, linkTo: (id) => `/t/${id}`, now: Date.now, icon }} channel={channel()} />);
  await settled();
  expect([...host.querySelectorAll(".channel-thread")].map((a) => a.getAttribute("href"))).toEqual(["/t/t1"]);
  const g = grouped([mine, theirs, old], "priya", Date.now(), "");
  expect([g.joined.map((t) => t.id), g.active.map((t) => t.id), g.archived.map((t) => t.id)]).toEqual([["t1"], ["t2"], ["t3"]]);
  expect(grouped([mine, theirs, old], "priya", Date.now(), "HERON").active.map((t) => t.id)).toEqual(["t2"]);
});

test("the label filter narrows to chosen labels and clears; a choice keeps the viewer's setting", async () => {
  const [filter, setFilter] = createSignal<{ prop: string; values: readonly string[] } | null>(null);
  const host = draw(() => labelFilter(decodeLabelFilter({}), { place: () => channel({ tagsOffered: [{ text: "sighting", emoji: "🐸", colours: null }, { text: "art", emoji: "", colours: null }] }), filter: { get: filter, set: setFilter } }).draw());
  const pills = [...host.querySelectorAll<HTMLButtonElement>(".label-filter-choice")];
  pills[0]?.click();
  pills[1]?.click();
  expect(filter()).toEqual({ prop: "tags", values: ["sighting", "art"] });
  await settled();
  host.querySelector<HTMLButtonElement>(".label-filter-clear")?.click();
  expect(filter()).toBeNull();
  const layout = cell();
  const c = draw(() => choice(decodeChoice({ setting: "forum.layout", choices: [{ value: "list", label: "List" }, { value: "gallery", label: "Gallery", icon: "grid" }] }), { setting: layout, icon }).draw());
  expect(c.querySelector('[aria-checked="true"]')?.getAttribute("data-value")).toBe("list");
  c.querySelector<HTMLButtonElement>('[data-value="gallery"]')?.click();
  await settled();
  expect(layout.get()).toBe("gallery");
  expect(c.querySelector('[aria-checked="true"]')?.getAttribute("data-value")).toBe("gallery");
});

test("labels as a forum's tags: several per item up to the most, each with the emoji it was chosen with", () => {
  const acts: Action[] = [];
  const place = channel({ tagsOffered: [{ text: "sighting", emoji: "🐸", colours: null }, { text: "question", emoji: "❓", colours: null }, { text: "art", emoji: "🎨", colours: null }] });
  const post = { ...thread("p", "eleven frogs", [], { owner: { id: "dae", name: "dae" } }), typed: { kind: "place" as const, place: "place.thread", name: "eleven frogs", topic: "", columns: [], look: { composition: null, style: "" } }, props: { tags: [{ text: "sighting", emoji: "🐸" }] } };
  const host = draw(() => labels(decodeLabels({ set: "tagsOffered", on: "tags", max: 2, in: "shown" }), { me: () => "dae", place: () => place, act: (a) => { acts.push(a); return Promise.resolve({ ok: true as const }); }, isOpen: () => false, close: () => undefined, icon }).item(post, 0));
  expect([...host.querySelectorAll(".labels > .label-pill")].map((p) => p.textContent)).toEqual(["🐸sighting"]);
  const chosen: string[][] = [];
  const pick = draw(() => <Chooser offered={[{ text: "a", emoji: "", colours: null }, { text: "b", emoji: "", colours: null }, { text: "c", emoji: "", colours: null }]} value={["a", "b"]} max={2} label="Tags" onChange={(v) => chosen.push(v)} />);
  const buttons = [...pick.querySelectorAll<HTMLButtonElement>(".label-choice")];
  expect(buttons.map((b) => b.disabled)).toEqual([false, false, true]);
  buttons[0]?.click();
  expect(chosen).toEqual([["b"]]);
  expect(acts).toEqual([]);
});
