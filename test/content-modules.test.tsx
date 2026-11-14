/**
 * Round 20's modules drawn against fakes of the shapes each declares: polls (voting, results, the
 * end, making one from a composer), events (the list, interest, making one), stories (the tray,
 * seen, a reply) and highlights. Each acts only through what it's handed.
 */
import { expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { EditorView as View } from "@codemirror/view";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
// happy-dom has no popover API; where menus are placed isn't under test.
Object.assign(window.HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined, togglePopover: () => undefined });
const DomEvent = from.Event as typeof Event;

const solid = await import("solid-js");
const { EditorView } = await import("@codemirror/view");
/** The editor as a bare CodeMirror view, as in failures.test.tsx: interact's extensions load a second @codemirror/state under Bun. */
function BareEditor(props: { value: string; onChange: (text: string) => void; onView?: (view: View | null) => void }) {
  let parent!: HTMLDivElement;
  solid.onMount(() => {
    const view = new EditorView({ doc: props.value, parent, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    props.onView?.(view);
    solid.onCleanup(() => { view.destroy(); });
  });
  return <div ref={parent} />;
}
void mock.module("../public/text/editor.tsx", () => ({ Editor: BareEditor }));

const { render } = await import("solid-js/web");
const { createSignal } = solid;
const { poll, decodePoll, pollOf, pollPart, results, timeLeft } = await import("../public/space/modules/poll.tsx");
const { composer, decodeComposer } = await import("../public/space/modules/composer.tsx");
const { events, decodeEvents, eventOf, stageOf } = await import("../public/space/modules/events.tsx");
const { stories, decodeStories, trayOf } = await import("../public/space/modules/stories.tsx");
const { highlights, decodeHighlights, highlightsIn } = await import("../public/space/modules/highlights.tsx");
type Thing = import("../src/views.ts").Thing;
type Action = import("../src/actions.ts").Action;
type Json = import("../src/actions.ts").Json;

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
const type = (input: HTMLInputElement | null, value: string) => {
  if (input === null) throw new Error("no field");
  input.value = value;
  input.dispatchEvent(new DomEvent("input"));
};
const message = (id: string, text: string, extra: Partial<Thing> = {}): Thing => ({ id, held: true, kind: "message", owner: { id: "dae", name: "dae" }, typed: { kind: "message", text, title: null, image: null, attachments: [], published: null, replyTo: null }, ...extra });
const HOUR = 3_600_000;
const pollItem = (ends: number, max = 1) => message("p", "", { props: { poll: { question: "saturday?", answers: [{ key: "a", text: "walk", emoji: "🥾" }, { key: "b", text: "draw" }], ends, max } } });
const acting = () => {
  const acts: Action[] = [];
  return { acts, act: (a: Action) => { acts.push(a); return Promise.resolve(a.do === "make" ? { ok: true as const, made: `made${String(acts.length)}` } : { ok: true as const }); } };
};

test("a poll part decodes from its item's props, its results are each person's latest choice, and time left is in its largest unit", () => {
  const p = pollOf(pollItem(5 * HOUR), "poll");
  expect(p?.answers.map((a) => a.key)).toEqual(["a", "b"]);
  expect(pollOf(message("m", "no poll"), "poll")).toBeNull();
  expect(pollOf(message("m", "", { props: { poll: { answers: [{ key: "a b", text: "x" }], ends: 1 } } }), "poll")).toBeNull();
  if (p === null) throw new Error("no poll");
  const r = results(p, [{ id: "1", name: "a", value: "a" }, { id: "2", name: "b", value: "a b" }]);
  expect(r.map((x) => [x.key, x.voters.length, x.share])).toEqual([["a", 2, 100], ["b", 1, 50]]);
  expect(timeLeft(0 + 25 * HOUR, 0, "narrow")).toBe("1d");
  expect(timeLeft(0 + 5 * HOUR + 10, 0, "long")).toBe("5 hours");
  expect(timeLeft(90_000, 0, "long")).toBe("2 minutes");
});

test("voting: answers are chosen, then sent as one mark of their keys; once voted, results show and the vote can be taken back; results are read as of the end", async () => {
  const { acts, act } = acting();
  const asked: number[] = [];
  const [votes, setVotes] = createSignal<{ id: string; name: string; value: string }[]>([]);
  const ends = Date.now() + 5 * HOUR;
  const o = decodePoll({ vote: "Vote", change: "Remove Vote", one: "Select one answer" });
  const host = draw(() => poll(o, { changes: (l) => { const t = setInterval(l, 5); return () => { clearInterval(t); }; }, voters: (_i, _p, before) => { asked.push(before); return Promise.resolve(votes()); }, act, me: () => "me", icon }).item(pollItem(ends)));
  await settled();
  expect(asked[0]).toBe(ends);
  expect(host.querySelector(".poll-hint")?.textContent).toBe("Select one answer");
  const choices = () => [...host.querySelectorAll<HTMLButtonElement>(".poll-choose")];
  choices()[0]?.click();
  choices()[1]?.click();
  expect(choices().map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  host.querySelector<HTMLButtonElement>(".poll-vote")?.click();
  await settled();
  expect(acts.at(-1)).toEqual({ do: "make", kind: "mark", in: "p", props: { poll: "b" }, relations: [], readers: ["read@p"], writers: [], admins: [], until: null });
  setVotes([{ id: "me", name: "me", value: "b" }, { id: "x", name: "x", value: "a" }]);
  await new Promise((r) => setTimeout(r, 20));
  await settled();
  expect(host.querySelector(".poll")?.getAttribute("data-state")).toBe("results");
  expect(host.querySelector('.poll-answer[data-key="b"]')?.hasAttribute("data-mine")).toBe(true);
  expect(host.querySelector('.poll-answer[data-key="a"] .poll-share')?.textContent).toBe("50%");
  expect(host.querySelector(".poll-total")?.textContent).toBe("2 votes");
  host.querySelector<HTMLButtonElement>(".poll-unvote")?.click();
  await settled();
  expect(acts.at(-1)).toMatchObject({ do: "make", kind: "mark", props: { poll: "" } });
});

test("a poll that has ended shows its final results and offers no voting; where choosing votes, a press is the vote", async () => {
  const { acts, act } = acting();
  const ended = draw(() => poll(decodePoll({ vote: "Vote", ended: "Poll closed" }), { changes: none, voters: () => Promise.resolve([{ id: "x", name: "x", value: "a" }]), act, me: () => "me", icon }).item(pollItem(Date.now() - HOUR)));
  await settled();
  expect(ended.querySelector(".poll")?.getAttribute("data-state")).toBe("ended");
  expect(ended.querySelector(".poll-time")?.textContent).toBe("Poll closed");
  expect(ended.querySelector(".poll-choose, .poll-vote")).toBeNull();
  const quick = draw(() => poll(decodePoll({}), { changes: none, voters: () => Promise.resolve([]), act, me: () => "me", icon }).item(pollItem(Date.now() + HOUR)));
  await settled();
  quick.querySelector<HTMLButtonElement>(".poll-choose")?.click();
  await settled();
  expect(acts.at(-1)).toMatchObject({ kind: "mark", props: { poll: "a" } });
});

test("a poll made from a composer: in place it adds its part to the post; in a dialog it posts itself with its own question", async () => {
  const { acts, act } = acting();
  const editor = { provide: () => () => undefined, keysOf: () => undefined };
  const space: Thing = { id: "server", held: true, typed: { kind: "place", place: "place.server", name: "s", topic: "", columns: [], look: { composition: null, style: "" } } };
  const needs = (parts: readonly (() => ReturnType<typeof pollPart>)[]) => ({ act, provide: () => () => undefined, editor, space: () => space, into: () => "general", name: () => "#general", own: () => null, probe: () => Promise.resolve({}), focused: () => false, keyed: false, replying: { get: () => null, set: () => undefined }, changes: none, thing: () => Promise.resolve(message("x", "")), me: () => ({ id: "me", name: "me" }), isOpen: () => false, close: () => undefined, suggest: [], icon, upload: () => Promise.resolve({ ok: true as const }), parts, avatarOf: () => null, typing: null });
  const dialog = decodePoll({ question: "Question", surface: "dialog", start: "Create Poll", length: [{ label: "Duration", choices: [{ label: "1 hour", minutes: 60 }], start: 0 }] });
  const host = draw(() => composer(decodeComposer({ enter: "submit", menu: "Add" }), needs([() => pollPart(dialog, { icon })])).draw());
  await settled();
  expect(host.querySelector(".composer-menu-panel .composer-part")?.textContent).toContain("Create Poll");
  host.querySelector<HTMLButtonElement>(".composer-part")?.click();
  await settled();
  const post = () => host.querySelector<HTMLButtonElement>(".poll-post");
  expect(post()?.disabled).toBe(true);
  type(host.querySelector(".poll-question-input"), "bring what?");
  const answers = [...host.querySelectorAll<HTMLInputElement>(".poll-answer-input")];
  type(answers[0] ?? null, "thermos");
  type(answers[1] ?? null, "biscuits");
  await settled();
  expect(host.querySelectorAll(".poll-answer-input")[0]).toBe(answers[0]);
  expect(post()?.disabled).toBe(false);
  const before = Date.now();
  post()?.click();
  await settled();
  const made = acts.at(-1);
  if (made?.do !== "make") throw new Error("nothing made");
  expect(made.in).toBe("general");
  expect(made.props.text).toBe("");
  const p = made.props.poll as Record<string, Json>;
  expect(p.question).toBe("bring what?");
  expect(p.answers).toEqual([{ key: "0", text: "thermos" }, { key: "1", text: "biscuits" }]);
  expect(p.max).toBe(1);
  expect(Number(p.ends) - before).toBeGreaterThanOrEqual(60 * 60_000);
  expect(host.querySelector(".poll-post")).toBeNull();
  const inline = draw(() => composer(decodeComposer({}), needs([() => pollPart(decodePoll({}), { icon })])).draw());
  await settled();
  inline.querySelector<HTMLButtonElement>(".composer-bar .composer-part")?.click();
  await settled();
  expect(inline.querySelectorAll(".poll-make .poll-answer-input").length).toBe(2);
  expect(inline.querySelector<HTMLButtonElement>(".composer-submit")?.title).toBe("Give at least two answers.");
});

test("events: the button counts those coming; each card says its stage from the time; interest is a mark; one is made in steps", async () => {
  const { acts, act } = acting();
  const now = Date.now();
  const ev = (id: string, start: number, end: number, extra: Partial<Thing> = {}): Thing => ({ id, held: true, kind: "event", owner: { id: "priya", name: "priya" }, props: { name: id, description: "", start, end, where: { place: "the car park" } }, ...extra });
  const list = [ev("walk", now + 48 * HOUR, now + 51 * HOUR, { marks: { interested: { "1": 2 } } }), ev("soon", now + 10 * 60_000, now + HOUR), ev("over", now - 3 * HOUR, now - HOUR), message("m", "not an event")];
  expect(stageOf({ start: now + 10 * 60_000, end: now + HOUR }, now, 60)).toBe("soon");
  expect(stageOf({ start: now - 1, end: now + HOUR }, now, 60)).toBe("live");
  expect(eventOf(message("m", ""), "event")).toBeNull();
  const host = draw(() => events(decodeEvents({}), { changes: none, items: () => Promise.resolve(list), thing: () => Promise.reject(new Error("no thing")), space: () => ({ id: "server", places: [{ id: "general", name: "general", kind: "place.channel" }] }), act, upload: () => Promise.resolve({ ok: true as const }), blob: (s, p) => `/blob/${s}/${p}`, voters: () => Promise.resolve([]), link: (id) => `/e/${id}`, me: () => "priya", icon }).draw());
  await settled();
  expect(host.querySelector(".events-count")?.textContent).toBe("2 Events");
  host.querySelector<HTMLButtonElement>(".events-open")?.click();
  await settled();
  expect([...host.querySelectorAll(".event-card")].map((c) => `${c.getAttribute("data-id") ?? ""}:${c.getAttribute("data-stage") ?? ""}`)).toEqual(["soon:soon", "walk:coming", "over:ended"]);
  expect(host.querySelector('[data-id="walk"] .event-interested-count')?.textContent).toContain("2");
  host.querySelector<HTMLButtonElement>('[data-id="walk"] .event-answer')?.click();
  await settled();
  expect(acts.at(-1)).toMatchObject({ do: "make", kind: "mark", in: "walk", props: { interested: 1 } });
  host.querySelector<HTMLButtonElement>(".events-create")?.click();
  await settled();
  const next = () => host.querySelector<HTMLButtonElement>(".event-make-next");
  expect(next()?.disabled).toBe(true);
  type(host.querySelector(".event-field input"), "frog count");
  await settled();
  next()?.click();
  await settled();
  type(host.querySelector(".event-name-input"), "pond survey");
  await settled();
  next()?.click();
  await settled();
  expect(host.querySelector(".event-make .event-card .event-name")?.textContent).toBe("pond survey");
  host.querySelector<HTMLButtonElement>(".event-make-create")?.click();
  await settled();
  const made = acts.at(-1);
  if (made?.do !== "make") throw new Error("nothing made");
  expect(made).toMatchObject({ kind: "event", in: "server", readers: ["read@server"], writers: ["write@server"] });
  expect(made.props).toMatchObject({ name: "pond survey", where: { place: "frog count" } });
  expect(Number(made.props.end)).toBeGreaterThan(Number(made.props.start));
});

test("stories: the tray puts unseen people first; viewing marks a story seen in the viewer's setting; a reply goes to its author", async () => {
  const story = (id: string, owner: string) => message(id, `story ${id}`, { owner: { id: owner, name: owner } });
  const place = (id: string, owner: string, list: Thing[]): Thing => ({ id, held: true, kind: "stories", owner: { id: owner, name: owner }, contains: list });
  const places = [place("sa", "ana", [story("a1", "ana")]), place("sb", "ben", [story("b1", "ben"), story("b2", "ben")]), place("sm", "me", [story("m1", "me")])];
  expect(trayOf(places, new Set(["a1"]), "me").map((g) => [g.who.id, g.seen])).toEqual([["ben", false], ["ana", true]]);
  const [seen, setSeen] = createSignal<Json | undefined>(["a1"]);
  const replies: string[] = [];
  const host = draw(() => stories(decodeStories({}), {
    changes: none,
    held: () => Promise.resolve(places),
    me: () => ({ id: "me", name: "me", place: "sm" }),
    act: () => Promise.resolve({ ok: true }),
    upload: () => Promise.resolve({ ok: true }),
    picture: () => null,
    seen: { get: seen, set: (v) => { setSeen(() => v); return Promise.resolve({ ok: true }); } },
    reply: (to, s, text) => { replies.push(`${to} ${s.id} ${text}`); return Promise.resolve({ ok: true }); },
    provide: () => () => undefined,
    icon,
    avatarOf: () => null,
  }).draw());
  await settled();
  expect([...host.querySelectorAll(".story")].map((b) => b.querySelector(".story-name")?.textContent)).toEqual(["Your story", "ben", "ana"]);
  expect(host.querySelector('[data-story="ana"]')?.hasAttribute("data-seen")).toBe(true);
  host.querySelector<HTMLButtonElement>('[data-story="ben"]')?.click();
  await settled();
  expect(host.querySelector(".story-card")?.getAttribute("data-id")).toBe("b1");
  expect(seen()).toEqual(["a1", "b1"]);
  type(host.querySelector(".story-reply-input"), "so loud");
  host.querySelector<HTMLFormElement>(".story-reply")?.requestSubmit();
  await settled();
  expect(replies).toEqual(["ben b1 so loud"]);
  expect(host.querySelector(".story-reply-sent")?.textContent).toContain("Message sent");
  host.querySelector<HTMLButtonElement>('[data-step="next"]')?.click();
  await settled();
  expect(host.querySelector(".story-card")?.getAttribute("data-id")).toBe("b2");
  expect(host.querySelector(".story-viewer .story-reply")).not.toBeNull();
});

test("highlights: each includes stories by reference; the owner names a new one and picks stories into it", async () => {
  const { acts, act } = acting();
  const inclusionOf = (id: string, to: string): Thing => ({ id, held: true, kind: "message", typed: { kind: "message", text: "", title: null, image: null, attachments: [], published: null, replyTo: null }, relations: [{ rel: "includes", to: { id: to, name: "" }, pinned: false }] });
  const ponds: Thing = { id: "h1", held: true, kind: "highlight", props: { name: "ponds" }, contains: [inclusionOf("i1", "s1")] };
  expect(highlightsIn([ponds, message("s1", "loud")], "highlight").map((h) => h.stories)).toEqual([["s1"]]);
  const host = draw(() => highlights(decodeHighlights({}), {
    changes: none,
    items: (id) => Promise.resolve(id === "stories" ? [message("s1", "loud"), message("s2", "frogs"), ponds] : []),
    things: (ids) => Promise.resolve(ids.map((id) => message(id, id))),
    person: () => ({ id: "me", name: "me", place: "stories", mine: true }),
    act,
    picture: () => null,
    reply: () => Promise.resolve({ ok: true }),
    provide: () => () => undefined,
    icon,
    avatarOf: () => null,
  }).draw());
  await settled();
  expect([...host.querySelectorAll(".highlight-name")].map((n) => n.textContent)).toEqual(["ponds", "New"]);
  host.querySelector<HTMLButtonElement>(".highlight[data-new]")?.click();
  await settled();
  type(host.querySelector(".highlight-new-name"), "frogs");
  host.querySelector<HTMLButtonElement>(".highlight-new-next")?.click();
  await settled();
  host.querySelectorAll<HTMLButtonElement>(".highlight-new-story")[0]?.click();
  host.querySelector<HTMLButtonElement>(".highlight-new-done")?.click();
  await settled();
  expect(acts[0]).toMatchObject({ do: "make", kind: "highlight", in: "stories", props: { name: "frogs" }, readers: ["read@stories"] });
  expect(acts[1]).toMatchObject({ do: "make", kind: "message", in: "made1", relations: [{ rel: "includes", to: "s2" }], readers: ["read@made1"] });
});
