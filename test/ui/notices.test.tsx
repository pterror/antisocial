/**
 * What the viewer is told of, drawn against fakes of what each module needs: the inbox with its tabs,
 * the places with something unread, the levels and mutes of a place, and who reacted.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { Json, Row } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import type { Notice } from "../../ui/modules/notifications.tsx";
import type { Hears } from "../../ui/parts/hearing.ts";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { createSignal } = await import("solid-js");
const { render } = await import("solid-js/web");
const { notifications, notificationsOptions, rowsOf, sectioned, under, unseen } = await import("../../ui/modules/notifications.tsx");
const { UnreadPlaces, unreadPlacesOptions } = await import("../../ui/modules/unread-places.tsx");
const { notifySettings, notifySettingsOptions } = await import("../../ui/modules/notify-settings.tsx");
const { whoReacted } = await import("../../ui/modules/who-reacted.tsx");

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
const ok = (): Promise<Answered> => Promise.resolve({ ok: true });
const message = (thing: string, body: string): Row => ({ thing, pos: 0, item: { author: "dae", made_at: "2026-01-01T00:00:00Z", is: { said: { body } } } });
const drawItem = (r: Row) => <article data-drawn={r.thing} />;
const notice = (why: string, by: string, more: Partial<Notice> = {}): Notice => ({ at: 10, why, by, about: "post", item: null, text: "", ...more });
const who = (id: string) => ({ id, name: id, picture: null });

test("notices of a grouped reason about one thing are one row; what was said is there for the first of a tab's reasons only", () => {
  const o = notificationsOptions.decode({});
  const list = [notice("liked", "dae"), notice("liked", "tomek", { at: 9 }), notice("reply", "dae", { item: "r1", at: 8 }), notice("mention", "dae", { item: "r1", at: 8 })];
  expect(rowsOf(o, list).map((r) => r.notices.length)).toEqual([2, 1, 1]);
  expect(under(["reply", "mention"], list).map((x) => x.why)).toEqual(["reply"]);
  expect(under(["mention"], list).map((x) => x.why)).toEqual(["mention"]);
  expect(under(["*"], list).length).toBe(4);
  expect(under(["mention"], [notice("mention/role", "dae")]).length).toBe(1);
  expect(unseen(list, 8)).toBe(2);
  expect(sectioned([{ label: "Today", days: 1 }, { label: "Earlier", days: null }], [{ notices: [notice("liked", "a", { at: 90_000_000 })] }, { notices: [notice("liked", "b", { at: 0 })] }], 100_000_000).map((s) => [s.label, s.rows.length])).toEqual([["Today", 1], ["Earlier", 1]]);
});

test("the inbox draws replies whole and reactions as a line that leads there, marks what's new as seen, and has a tab for what others bring", async () => {
  const [seen, setSeen] = createSignal<Json | undefined>(5);
  const list = [notice("reply", "dae", { item: "r1", at: 20 }), notice("reaction", "tomek", { at: 8, text: "first light" }), notice("mention/role", "ana", { item: "m1", at: 4 })];
  const host = draw(() => notifications(notificationsOptions.decode({ tabs: [{ label: "For You", why: ["*"] }, { label: "Unreads", list: "unreads" }, { label: "Elsewhere", list: "absent" }, { label: "Mentions", why: ["mention"] }] }), {
    notices: () => list, ready: () => true, item: (id) => message(id, "lovely"), seen: { get: seen, set: (v) => { setSeen(v); return ok(); } }, who, drawItem,
    linkTo: (id) => () => `/at/${id}`, person: () => null, lists: (name) => (name === "unreads" ? () => <p class="brought" /> : null), follow: null, picture: () => null, icon,
  }).draw());
  await settled();
  expect([...host.querySelectorAll("[data-drawn]")].map((e) => e.getAttribute("data-drawn"))).toEqual(["r1", "m1"]);
  const line = host.querySelector(".notification-line");
  expect(line?.textContent).toContain("tomek reacted to your message");
  expect(line?.textContent).toContain("first light");
  expect(line?.getAttribute("href")).toBe("/at/post");
  expect(host.textContent).toContain("ana mentioned a role you have");
  // What was new when it was opened stays marked while it's looked at.
  expect(host.querySelectorAll(".notification[data-unseen]").length).toBe(2);
  expect(seen()).toBe(20);
  const tabs = [...host.querySelectorAll<HTMLButtonElement>(".notifications-tab")];
  expect(tabs.map((t) => t.textContent)).toEqual(["For You", "Unreads", "Mentions"]);
  tabs[1]?.click();
  await settled();
  expect(host.querySelector(".brought")).not.toBeNull();
  tabs[2]?.click();
  await settled();
  expect(host.querySelectorAll(".notification").length).toBe(1);
});

test("Unreads lists places with their newest unread messages, each marked read from there", async () => {
  const [places, setPlaces] = createSignal([{ id: "general", name: "#general · pond", kind: "place.channel", link: "/general" }]);
  const host = draw(() => <UnreadPlaces o={unreadPlacesOptions.decode({ shows: 2 })} n={{ places, newest: (_p, count) => () => [message("m2", "new one"), message("m3", "newer")].slice(0, count), markRead: () => { setPlaces([]); return ok(); }, drawItem, icon }} />);
  expect(host.querySelector(".unreads-place-name")?.textContent).toBe("#general · pond");
  expect([...host.querySelectorAll("[data-drawn]")].map((e) => e.getAttribute("data-drawn"))).toEqual(["m2", "m3"]);
  host.querySelector<HTMLButtonElement>(".unreads-place-mark")?.click();
  await settled();
  expect(host.querySelector(".unreads-empty")?.textContent).toBe("You're all caught up.");
});

test("the bell words each place's default as the composition says and shows what it amounts to, keeps a level for each, and mutes for a time", async () => {
  const [levels, setLevels] = createSignal<Record<string, Hears | null>>({});
  const [mutes, setMutes] = createSignal<Record<string, number | null | undefined>>({});
  const asked: (number | null | undefined)[] = [];
  const o = notifySettingsOptions.decode({ default: { space: "", shown: "Use Server Default" }, fallback: "Only @mentions", mute: { shown: "Mute Channel" } });
  const host = draw(() => notifySettings(o, {
    level: (p) => levels()[p] ?? null, hear: (p, l) => { setLevels({ ...levels(), [p]: l }); return ok(); },
    muted: (p) => mutes()[p], mute: (p, m) => { asked.push(m); setMutes({ ...mutes(), [p]: m }); return ok(); },
    space: () => ({ id: "server", name: "pond" }), shown: () => ({ id: "general", name: "#general" }), icon,
  }).draw());
  host.querySelector<HTMLButtonElement>(".notify-settings-open")?.click();
  await settled();
  const channel = host.querySelector('[data-target="shown"]');
  const server = host.querySelector('[data-target="space"]');
  const radios = (of: Element | null) => [...(of?.querySelectorAll<HTMLInputElement>("input") ?? [])];
  expect(channel?.querySelector(".notify-level[data-default]")?.textContent).toBe("Use Server DefaultOnly @mentions");
  expect(server?.querySelector(".notify-level[data-default]")).toBeNull();
  expect(radios(server).map((r) => r.checked)).toEqual([false, true, false]);
  radios(server)[0]?.click();
  await settled();
  expect(levels()).toEqual({ server: "everything" });
  expect(channel?.querySelector(".notify-level-note")?.textContent).toBe("All messages");
  radios(channel)[3]?.click();
  await settled();
  expect(levels().general).toBe("nothing");
  radios(channel)[0]?.click();
  expect(levels().general).toBeNull();
  expect(host.querySelectorAll(".notify-mute-open").length).toBe(1);
  [...host.querySelectorAll<HTMLButtonElement>(".notify-mute-duration")].find((b) => b.textContent === "For 1 Hour")?.click();
  await settled();
  expect(host.querySelector(".notify-settings-open")?.hasAttribute("data-muted")).toBe(true);
  host.querySelector<HTMLButtonElement>(".notify-unmute")?.click();
  await settled();
  expect(asked).toEqual([60, undefined]);
  expect(host.querySelector(".notify-unmute")).toBeNull();
});

test("who reacted: the people behind each emoji, one emoji at a time", async () => {
  const shown: string[] = [];
  const all = [{ person: "priya", emoji: "👍" }, { person: "tomek", emoji: "🐸" }, { person: "dae", emoji: "👍" }];
  const host = draw(() => whoReacted({}, { open: () => "m", close: () => undefined, reacted: () => () => ({ state: "ready", value: () => all }), who, person: (id) => { shown.push(id); }, custom: () => [], icon }).draw());
  await settled();
  const people = () => [...host.querySelectorAll(".who-reacted-person")].map((e) => e.textContent.slice(-5));
  const tabs = [...host.querySelectorAll<HTMLButtonElement>('.who-reacted-tabs [role="tab"]')];
  expect(tabs.map((t) => t.querySelector(".who-reacted-count")?.textContent)).toEqual(["2", "1"]);
  expect(people()).toEqual(["priya", "Ddae"]);
  tabs[1]?.click();
  await settled();
  expect(people()).toEqual(["tomek"]);
  host.querySelector<HTMLButtonElement>(".who-reacted-person")?.click();
  expect(shown).toEqual(["tomek"]);
});
