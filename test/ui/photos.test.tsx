/**
 * What a photo site is made of, drawn against fakes of what each module needs: the grid and its tabs,
 * an item open over the page, the stories tray and viewer, highlights, and an editor in a dialog.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { Row } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import type { Tiles } from "../../ui/modules/gallery.tsx";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { createSignal, Show } = await import("solid-js");
const { render } = await import("solid-js/web");
const { gallery, galleryOptions } = await import("../../ui/modules/gallery.tsx");
const { postModal } = await import("../../ui/modules/post-modal.tsx");
const { stories, storiesOptions } = await import("../../ui/modules/stories.tsx");
const { highlights, highlightsOptions } = await import("../../ui/modules/highlights.tsx");
const { commandSet } = await import("../../public/commands.ts");
const { listenKeys } = await import("../../public/keys.ts");

const settled = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
const icon = (meaning: string, label?: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};
const draw = (node: () => import("solid-js").JSX.Element): { host: HTMLElement; end: () => void } => {
  const host = document.createElement("div");
  document.body.append(host);
  const stop = render(node, host);
  return { host, end: () => { stop(); host.remove(); } };
};
/** Bun has an Event of its own, which the fake page refuses. */
const happens = (type: string) => new window.Event(type, { bubbles: true, cancelable: true }) as unknown as Event;
const click = (host: HTMLElement, selector: string, i = 0) => { const e = host.querySelectorAll<HTMLElement>(selector)[i]; if (e === undefined) throw new Error(`no ${selector}`); e.click(); };
const ok = (): Promise<Answered> => Promise.resolve({ ok: true });
const said = (thing: string, body = thing): Row => ({ thing, pos: 0, item: { author: "dae", made_at: "2026-01-01T00:00:00Z", is: { said: { body } } } });
const who = (id: string) => ({ id, name: id, picture: null });
const provide = () => () => undefined;

test("a grid tiles what its tab names, marks albums and videos, and opens one among those drawn with it", async () => {
  const [tab, setTab] = createSignal<string | null>("posts");
  const tiles = (...ids: string[]): Tiles => ({ rows: () => ids.map((x) => said(x)), ready: () => true, whole: () => true, through: () => ids.length, older: () => undefined });
  const opened: [string, readonly string[]][] = [];
  const { host, end } = draw(() => gallery(galleryOptions.decode({ tabs: { reels: { types: ["video/"], shape: "9/16" }, tagged: { tagged: true } }, emptyTabs: { tagged: "Nobody has." } }), {
    closed: () => false, all: tiles("album", "clip", "one"), tagged: () => tiles(), tab, icon,
    tiled: (r) => ({ src: `/${r.thing}`, type: r.thing === "clip" ? "video/webm" : "image/png", count: r.thing === "album" ? 3 : 1 }),
    open: (id, among) => { opened.push([id, among()]); },
  }).draw());
  const ids = () => [...host.querySelectorAll<HTMLElement>(".gallery-tile")].map((x) => x.dataset.id);
  expect(ids()).toEqual(["album", "clip", "one"]);
  expect([...host.querySelectorAll<HTMLElement>(".gallery-mark")].map((x) => x.dataset.mark)).toEqual(["album", "video"]);
  click(host, ".gallery-open", 1);
  setTab("reels");
  await settled();
  expect(ids()).toEqual(["clip"]);
  click(host, ".gallery-open");
  expect(opened).toEqual([["clip", ["album", "clip", "one"]], ["clip", ["clip"]]]);
  setTab("tagged");
  await settled();
  expect(host.textContent).toContain("Nobody has.");
  end();
});

test("an item open over the page steps among those it was opened from, and not past them", async () => {
  const [open, setOpen] = createSignal<string | null>("b");
  const { host, end } = draw(() => postModal({}, {
    open, among: () => ["a", "b", "c"], item: () => ({ state: "ready", value: said(open() ?? "") }) as never, go: setOpen, close: () => { setOpen(null); }, icon,
    drawItem: (r, _d, whole) => <article data-drawn={r.thing} data-whole={String(whole)} />,
  }).draw());
  await settled();
  const shown = () => host.querySelector<HTMLElement>("[data-drawn]")?.dataset.drawn;
  expect([shown(), host.querySelector<HTMLElement>("[data-drawn]")?.dataset.whole]).toEqual(["b", "true"]);
  click(host, "[data-step=next]");
  await settled();
  expect([shown(), host.querySelector("[data-step=next]")]).toEqual(["c", null]);
  host.querySelector(".post-modal-body")?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  await settled();
  expect(shown()).toBe("b");
  click(host, ".post-modal-close");
  await settled();
  expect(host.querySelector(".post-modal")).toBeNull();
  end();
});

test("stories start at the first unseen, go on to the next person's, and close after the last", async () => {
  const seen: string[] = [];
  const answers: [string, string, string][] = [];
  const up: Record<string, Row[]> = { ana: [said("a1"), said("a2")], ben: [said("b1")] };
  const { host, end } = draw(() => stories(storiesOptions.decode({}), {
    me: () => who("me"), own: () => [], tray: () => [{ who: "ana", seen: false }, { who: "ben", seen: true }], who, provide, icon, picture: () => null,
    storiesOf: (id) => () => up[id] ?? [], isSeen: (s) => s.thing === "a1", see: (s) => { seen.push(s.thing); },
    reply: (to, s, text) => { answers.push([to, s.thing, text]); return ok(); }, add: ok,
  }).draw());
  expect([...host.querySelectorAll<HTMLElement>(".story[data-story]")].map((x) => [x.dataset.story, x.dataset.seen])).toEqual([["ana", undefined], ["ben", ""]]);
  click(host, ".story[data-story=ana]");
  await settled();
  const card = () => host.querySelector<HTMLElement>(".story-card")?.dataset.id;
  expect(card()).toBe("a2");
  const field = host.querySelector<HTMLInputElement>(".story-reply-input");
  if (field === null) throw new Error("no reply field");
  field.value = "nice";
  field.dispatchEvent(happens("input"));
  await settled();
  host.querySelector("form.story-reply")?.dispatchEvent(happens("submit"));
  await settled();
  expect(answers).toEqual([["dae", "a2", "nice"]]);
  click(host, ".story-step[data-step=next]");
  await settled();
  expect(card()).toBe("b1");
  click(host, ".story-step[data-step=next]");
  await settled();
  expect([card(), seen]).toEqual([undefined, ["a2", "b1"]]);
  end();
});

test("a highlight is named, then filled with stories of one's own; nobody else is offered one", async () => {
  const made: [string, readonly string[]][] = [];
  const [mine, setMine] = createSignal(true);
  const { host, end } = draw(() => <Show when={mine() ? "mine" : "theirs"} keyed>{(whose) => highlights(highlightsOptions.decode({}), {
    person: () => ({ who: who("me"), mine: whose === "mine" }), list: () => [{ id: "h", name: "" }], storiesIn: () => () => [said("s1")], own: () => () => [said("s2"), said("s1")],
    make: (name, list) => { made.push([name, list]); return ok(); }, reply: ok, provide, icon, picture: () => null,
  }).draw()}</Show>);
  expect(host.querySelector(".highlight-name")?.textContent).toBe("Highlights");
  click(host, ".highlight[data-new]");
  await settled();
  const name = host.querySelector<HTMLInputElement>(".highlight-new-name");
  if (name === null) throw new Error("no name field");
  name.value = " trips ";
  name.dispatchEvent(happens("input"));
  await settled();
  click(host, ".highlight-new-next");
  await settled();
  expect(host.querySelector<HTMLButtonElement>(".highlight-new-done")?.disabled).toBe(true);
  click(host, ".highlight-new-story", 1);
  await settled();
  click(host, ".highlight-new-done");
  await settled();
  expect(made).toEqual([["trips", ["s1"]]]);
  expect(host.querySelector(".highlight-new")).toBeNull();
  setMine(false);
  await settled();
  expect(host.querySelector(".highlight[data-new]")).toBeNull();
  end();
});

test("keys pressed in a dialog reach only what listens there, for the commands it names", () => {
  const ran: string[] = [];
  const commands = commandSet(["one", "two"].map((id) => ({ id, label: id, category: "x", keys: [id === "one" ? "a" : "b"], typing: true })));
  for (const id of ["one", "two"]) commands.provide(id, { run: () => { ran.push(id); } });
  const box = Object.assign(document.createElement("div"), { innerHTML: "<p></p>" });
  box.dataset.keybindsModal = "";
  box.setAttribute("open", "");
  document.body.append(box);
  const inner = box.firstElementChild as HTMLElement;
  const press = () => { for (const [key, code] of [["a", "KeyA"], ["b", "KeyB"]] as const) inner.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, composed: true, cancelable: true })); };
  const page = listenKeys(commands);
  press();
  expect(ran).toEqual([]);
  const own = listenKeys(commands, { element: inner, ids: ["one"] });
  press();
  expect(ran).toEqual(["one"]);
  own();
  page();
  box.remove();
});
