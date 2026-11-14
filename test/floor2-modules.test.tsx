/**
 * Round 19's floor modules drawn against fakes of the shapes each declares (no session, no API):
 * notifications, notification settings, bookmarks, the picture grid and the opened post, post
 * flair, a person's actions, the muted fold, sharing, provenance and who presents a profile. Each
 * acts only through what it's handed, says failures in place, and applies only its latest answer.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
/** happy-dom's own Event: the runtime's global one isn't an event to its elements. */
const DomEvent = from.Event as typeof Event;

const { render } = await import("solid-js/web");
const { createSignal } = await import("solid-js");
const { notifications, decodeNotifications, phrase, rowsOf, unseen } = await import("../public/space/modules/notifications.tsx");
const { notifySettings, decodeNotifySettings } = await import("../public/space/modules/notify-settings.tsx");
const { saved, decodeSaved, savedIn } = await import("../public/space/modules/saved.tsx");
const { gallery, decodeGallery } = await import("../public/space/modules/gallery.tsx");
const { postModal } = await import("../public/space/modules/post-modal.tsx");
const { labels, decodeLabels } = await import("../public/space/modules/labels.tsx");
const { muted, decodeMuted } = await import("../public/space/modules/muted.tsx");
const { provenance, decodeProvenance } = await import("../public/space/modules/provenance.tsx");
const { Presenters } = await import("../public/space/identity.tsx");
type Thing = import("../src/views.ts").Thing;
type Notice = import("../src/notifications.ts").Notice;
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
const message = (id: string, text: string, extra: Partial<Thing> = {}): Thing => ({ id, held: true, kind: "message", owner: { id: "dae", name: "dae" }, typed: { kind: "message", text, title: null, image: null, attachments: [], published: null, replyTo: null }, ...extra });
const notice = (item: string, by: string, causes: string[], about: string | null = "post", at = 10): Notice => ({ item, by, at, about, causes, places: ["posts"] });
/** A setting held in memory, answering as the node would. */
const cell = (v?: Json) => {
  const [get, set] = createSignal<Json | undefined>(v);
  return { get, set: (x: Json) => { set(() => x); return Promise.resolve({ ok: true as const }); } };
};

test("notices are worded by their most particular cause, grouped where the options say, and counted unseen after a time", () => {
  const o = decodeNotifications({});
  const likes = [notice("l1", "dae", ["born/message/mark/like"]), notice("l2", "tomek", ["born/message/mark/like"]), notice("r1", "dae", ["born/message/message"])];
  expect(phrase(o, likes[0])).toBe("liked your post");
  expect(phrase(o, notice("x", "a", ["mention/role/mod"]))).toBe("mentioned a role you have");
  expect(rowsOf(o, likes).map((r) => r.notices.length)).toEqual([2, 1]);
  expect(unseen(likes.map((n, i) => ({ ...n, at: i })), 0)).toBe(2);
});

test("the notifications list shows a tab's causes, draws replies whole, and marks what's newer than last seen as seen", async () => {
  const seen = cell(5);
  const answer = { notices: [notice("r1", "dae", ["born/message/message"], "post", 20), notice("l1", "tomek", ["born/message/mark/like"], "post", 8), notice("m1", "ana", ["mention/you"], null, 4)], things: [message("r1", "lovely", { owner: { id: "dae", name: "dae" } }), message("l1", "", { owner: { id: "tomek", name: "tomek" } }), message("m1", "@me hi", { owner: { id: "ana", name: "ana" } })] };
  const asked: string[] = [];
  const host = draw(() => notifications(decodeNotifications({ within: ["posts"] }), {
    changes: none,
    notices: (defaults, within) => { asked.push(`${defaults} ${within}`); return Promise.resolve(answer); },
    thing: () => Promise.resolve(message("post", "first light")),
    seen,
    drawItem: (t) => <article data-drawn={t.id} />,
    linkTo: (id) => `/post/${id}`,
    lists: () => null,
    icon,
    avatarOf: () => null,
  }).draw());
  await settled();
  expect(asked).toEqual(['["*"] ["posts"]']);
  expect(host.querySelector('[data-drawn="r1"]')).not.toBeNull();
  expect(host.querySelector(".notification-line")?.textContent).toContain("tomek liked your post");
  expect(host.querySelectorAll(".notification[data-unseen]").length).toBe(2);
  expect(seen.get()).toBe(20);
  (host.querySelectorAll<HTMLButtonElement>(".notifications-tab")[1])?.click();
  await settled();
  expect(host.querySelectorAll(".notification").length).toBe(1);
});

test("notification settings keep a level per place in the viewer's setting, and Default takes it out", async () => {
  const setting = cell({});
  const host = draw(() => notifySettings(decodeNotifySettings({}), { setting, mutes: cell({}), now: () => 0, space: () => ({ id: "server", name: "pond" }), shown: () => ({ id: "general", name: "#general" }), icon }).draw());
  host.querySelector<HTMLButtonElement>(".notify-settings-open")?.click();
  await settled();
  const radios = () => [...host.querySelectorAll<HTMLInputElement>('input[name="notify-general"]')];
  radios()[3]?.click();
  await settled();
  expect(setting.get()).toEqual({ general: [] });
  radios()[0]?.click();
  await settled();
  expect(setting.get()).toEqual({});
});

test("a bookmark makes the viewer's own saved place first, then relates it; the list shows what's saved, newest first", async () => {
  const setting = cell();
  const acts: Action[] = [];
  const [container, setContainer] = createSignal<Thing | null>(null);
  const n = {
    changes: none,
    thing: () => Promise.resolve(message("x", "")),
    things: (ids: readonly string[]) => Promise.resolve(ids.map((id) => message(id, `post ${id}`))),
    act: (a: Action) => { acts.push(a); return Promise.resolve(a.do === "make" ? { ok: true as const, made: "mine" } : { ok: true as const }); },
    setting,
    container,
    drawItem: (t: Thing) => <article data-drawn={t.id} />,
    icon,
  };
  const made = saved(decodeSaved({}), n);
  const button = draw(() => made.item(message("p1", "hello"), 0));
  button.querySelector<HTMLButtonElement>(".saved-toggle")?.click();
  await settled();
  expect(acts.map((a) => a.do)).toEqual(["make", "relate"]);
  expect(setting.get()).toBe("mine");
  setContainer({ id: "mine", held: true, relations: [{ rel: "saves", to: { id: "p1", name: "" }, pinned: false }, { rel: "saves", to: { id: "p2", name: "" }, pinned: false }] });
  expect(savedIn(container())).toEqual(["p2", "p1"]);
  const list = draw(() => made.draw());
  await settled();
  expect([...list.querySelectorAll("[data-drawn]")].map((e) => e.getAttribute("data-drawn"))).toEqual(["p2", "p1"]);
  expect(button.querySelector(".saved-toggle")?.getAttribute("aria-pressed")).toBe("true");
});

test("the picture grid draws each post's picture and counts, and opens one; the opened post steps through the grid's order", async () => {
  const items = [message("a", "one", { contains: [message("c", "nice")], marks: { like: { "1": 3 } } }), message("b", "two")];
  const opened: string[] = [];
  const grid = draw(() => gallery(decodeGallery({}), { changes: none, items: () => Promise.resolve(items), shown: () => message("g", ""), tiled: (t) => ({ src: t.id === "a" ? "/a.png" : null, type: t.id === "a" ? "image/png" : null, count: t.id === "a" ? 1 : 0 }), tab: () => null, open: (id) => opened.push(id), icon }).draw());
  await settled();
  expect([...grid.querySelectorAll(".gallery-tile")].map((t) => t.getAttribute("data-id"))).toEqual(["b", "a"]);
  expect(grid.querySelector('[data-id="a"] [data-count="likes"]')?.textContent).toContain("3");
  expect(grid.querySelector('[data-id="a"] [data-count="comments"]')?.textContent).toContain("1");
  grid.querySelector<HTMLButtonElement>('[data-id="a"] .gallery-open')?.click();
  expect(opened).toEqual(["a"]);
  const [open, setOpen] = createSignal<string | null>("b");
  const modal = draw(() => postModal(undefined, { changes: none, thing: (id) => Promise.resolve(message(id, id)), open, among: () => ["b", "a"], go: (id) => setOpen(id), close: () => setOpen(null), drawItem: (t) => <article data-drawn={t.id} />, icon }).draw());
  await settled();
  expect(modal.querySelector('[data-drawn="b"]')).not.toBeNull();
  expect(modal.querySelector('[data-step="previous"]')).toBeNull();
  modal.querySelector<HTMLButtonElement>('[data-step="next"]')?.click();
  await settled();
  expect(open()).toBe("a");
});

test("post flair is labels by default: a pill for everyone, the choice for the post's author from the place's list, refused said in place", async () => {
  const space: Thing = { id: "c", held: true, typed: { kind: "place", place: "community", name: "c", topic: "", columns: [], look: { composition: null, style: "" }, labelSets: { flairs: [{ text: "art", emoji: "", colours: null }, { text: "PSA", emoji: "", colours: null }] } } };
  const acts: Action[] = [];
  const n = { me: () => "dae", place: () => space, act: (a: Action) => { acts.push(a); return Promise.resolve({ ok: false as const, reason: "You aren't allowed to do that here." }); }, isOpen: () => false, close: () => undefined, icon };
  const theirs = draw(() => labels(decodeLabels({}), { ...n, me: () => "someone else" }).item(message("p", "", { typed: { kind: "message", text: "", title: "t", image: null, attachments: [], published: null, replyTo: null, labels: { flair: [{ text: "art", emoji: "", colours: null }] } } }), 0));
  expect(theirs.querySelector(".label-pill")?.textContent).toBe("art");
  expect(theirs.querySelector(".labels-open")).toBeNull();
  const mine = draw(() => labels(decodeLabels({}), n).item(message("p", ""), 0));
  mine.querySelector<HTMLButtonElement>(".labels-open")?.click();
  await settled();
  mine.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.click();
  await settled();
  expect(acts).toEqual([{ do: "set", scope: "p", prop: "flair", value: "art" }]);
  expect(mine.textContent).toContain("You aren't allowed");
});

test("a muted author's item folds to a line that opens it; other items draw nothing", () => {
  const folded = draw(() => muted(decodeMuted({ label: "Blocked message" })).item(message("m", "hi", { muted: true })));
  expect(folded.querySelector(".muted-label")?.textContent).toBe("Blocked message");
  folded.querySelector<HTMLButtonElement>(".muted-show")?.click();
  expect(folded.querySelector(".muted")?.hasAttribute("data-shown")).toBe(true);
  expect(draw(() => muted(decodeMuted({})).item(message("n", "hi"))).childElementCount).toBe(0);
});

test("provenance says where a copy came from to the record's readers, and offers the source only to its own", async () => {
  const record: Thing = { id: "rec", held: true, kind: "provenance", typed: { kind: "provenance", label: "#news · pond", at: 1000 }, relations: [{ rel: "source", to: { id: "src", name: "" }, pinned: true }] };
  const copy = message("copy", "the pond opens", { contains: [record] });
  const readable = new Set<string>(["rec"]);
  const host = draw(() => provenance(decodeProvenance({}), { changes: none, thing: (id) => Promise.resolve(id === "rec" ? record : { id, held: readable.has(id) }), reveal: () => true, icon }).item(copy));
  await settled();
  expect(host.querySelector(".provenance-label")?.textContent).toBe("#news · pond");
  expect(host.querySelector(".provenance-open")).toBeNull();
  const unrecorded = draw(() => provenance(decodeProvenance({}), { changes: none, thing: () => Promise.resolve({ id: "x", held: false }), reveal: () => true, icon }).item(message("plain", "x")));
  await settled();
  expect(unrecorded.querySelector(".provenance")).toBeNull();
});

test("who presents a profile: adding someone names them on the profile, and a profile shared with the viewer can be presented", async () => {
  const acts: Action[] = [];
  const shared: Thing = { id: "team", held: true, kind: "profile", owner: { id: "ana", name: "ana" }, typed: { kind: "profile", for: null, fields: { name: "pond council", handle: "", bio: "", pronouns: "", banner: "", flair: "", tag: "" } } };
  const host = draw(() => (
    <Presenters
      me={{ id: "me", profile: "p-me", name: "me", handle: null, pronouns: "", bio: "", banner: null, since: 0 }}
      n={{
        changes: none,
        thing: (id) => Promise.resolve({ id, held: true, relations: [] }),
        backlinks: () => Promise.resolve([shared]),
        findPerson: (t) => Promise.resolve(t === "tomek" ? "t-id" : null),
        act: (a) => { acts.push(a); return Promise.resolve({ ok: true }); },
      }}
    />
  ));
  await settled();
  const input = host.querySelector<HTMLInputElement>(".presenters-add input");
  if (input === null) throw new Error("no field");
  input.value = "nobody";
  input.dispatchEvent(new DomEvent("input"));
  host.querySelector<HTMLFormElement>(".presenters-add")?.requestSubmit();
  await settled();
  expect(host.textContent).toContain("Nobody here goes by nobody");
  input.value = "tomek";
  input.dispatchEvent(new DomEvent("input"));
  host.querySelector<HTMLFormElement>(".presenters-add")?.requestSubmit();
  await settled();
  expect(acts[0]).toEqual({ do: "relate", scope: "p-me", rel: "presenter", to: "t-id" });
  host.querySelector<HTMLButtonElement>(".presenters-shared button")?.click();
  await settled();
  expect(acts[1]).toEqual({ do: "relate", scope: "me", rel: "presents", to: "team" });
});
