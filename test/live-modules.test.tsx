/**
 * Read state, typing and presence drawn against fakes of the shapes each module declares (no
 * session, no API): the read state that moves positions, the bar and the new line, unread channels
 * and servers, the inbox's Unreads tab, who's typing and saying so, statuses, the member list by
 * status and the status menu. Each acts only through what it's handed.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
const DomEvent = from.Event as typeof Event;

const { render } = await import("solid-js/web");
const { createRoot, createSignal } = await import("solid-js");
const { createReadState, unreads, decodeUnreads, unreadsList, since } = await import("../public/space/modules/unreads.tsx");
const { typing, decodeTyping, typingIn, typingParts, typingSender } = await import("../public/space/modules/typing.tsx");
const { presence, decodePresence, statusOf, sayOf } = await import("../public/space/modules/presence.tsx");
const { channels, decodeChannels } = await import("../public/space/modules/channels.tsx");
const { spaces, decodeSpaces } = await import("../public/space/modules/spaces.tsx");
const { members, decodeMembers } = await import("../public/space/modules/members.tsx");
const { userPanel } = await import("../public/space/modules/user-panel.tsx");
const { notifications, decodeNotifications } = await import("../public/space/modules/notifications.tsx");
type Thing = import("../src/views.ts").Thing;
type Unread = import("../src/unreads.ts").Unread;
type Json = import("../src/actions.ts").Json;

const settled = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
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
const cell = (v?: Json) => {
  const [get, set] = createSignal<Json | undefined>(v);
  return { get, set: (x: Json) => { set(() => x); return Promise.resolve({ ok: true as const }); } };
};
const unread = (u: Partial<Unread> = {}): Unread => ({ unread: 0, more: false, mentions: 0, first: null, since: null, read: null, newest: null, places: [], ...u });
const place = (id: string, kind: string, name: string): Thing => ({ id, held: true, kind, name, typed: { kind: "place", place: kind, name, topic: "", columns: [], look: { composition: null, style: "" } } });
const message = (id: string, text: string): Thing => ({ id, held: true, kind: "message", owner: { id: "dae", name: "dae" }, typed: { kind: "message", text, title: null, image: null, attachments: [], published: null, replyTo: null } });

/** A node that answers unreads from `state` and records what's kept in the viewer's private data. */
function fakeNode(state: Record<string, Unread>) {
  const kept: [string, Json][] = [];
  return {
    kept,
    state,
    unreads: (scopes: string, kinds: string) => {
      const asked = JSON.parse(scopes) as string[];
      const ids = kinds === "[]" ? asked : Object.keys(state);
      return Promise.resolve({ unreads: Object.fromEntries(ids.flatMap((id) => (state[id] === undefined ? [] : [[id, state[id]]]))), things: ids.map((id) => place(id, "place.channel", id)) });
    },
    keep: (prop: string, value: Json) => {
      kept.push([prop, value]);
      const place = prop.replace(/^read:/, "");
      const was = state[place];
      if (was !== undefined) state[place] = { ...was, unread: 0, mentions: 0, read: value as { item: string; at: number }, first: null };
      return Promise.resolve({ ok: true as const });
    },
  };
}

test("read positions are kept in the viewer's own private data, one prop per place, and moved only forward", async () => {
  const node = fakeNode({ general: unread({ unread: 2, first: { item: "m1", at: 1 }, newest: { item: "m2", at: 2 } }) });
  const state = createReadState({ unreads: node.unreads, keep: node.keep });
  await Promise.all([state.markRead("general", { item: "m1", at: 1 }), state.markRead("quiet", { item: "q1", at: 1 })]);
  expect(node.kept).toEqual([["read:general", { item: "m1", at: 1 }], ["read:quiet", { item: "q1", at: 1 }]]);

  // Reaching the newest item writes once; reaching it again, or an older one, writes nothing.
  node.kept.length = 0;
  state.reached("general", { item: "m2", at: 2 });
  state.reached("general", { item: "m2", at: 2 });
  await settled();
  expect(node.kept.map(([, v]) => v)).toEqual([{ item: "m2", at: 2 }]);
  state.reached("general", { item: "m1", at: 1 });
  await settled();
  expect(node.kept.length).toBe(1);
});

test("what was unread on opening is asked before the position first moves, and kept for the opening", async () => {
  const node = fakeNode({ general: unread({ unread: 3, first: { item: "m1", at: 1 }, newest: { item: "m3", at: 3 } }) });
  const state = createReadState({ unreads: node.unreads, keep: node.keep });
  state.reached("general", { item: "m3", at: 3 });
  const first = await state.opened("general");
  await settled();
  expect(first?.first?.item).toBe("m1");
  expect(node.state.general?.unread).toBe(0);
  expect((await state.opened("general"))?.unread).toBe(3);
  state.leave("general");
  expect((await state.opened("general"))?.unread).toBe(0);
});

test("the bar says how many came since when and marks the place read; the line goes before the first unread item", async () => {
  const at = new Date();
  at.setHours(15, 4, 0, 0);
  const node = fakeNode({ general: unread({ unread: 3, first: { item: "m1", at: 5 }, since: at.getTime(), newest: { item: "m3", at: at.getTime() + 2 } }) });
  const changed = new Set<() => void>();
  const changes = (l: () => void) => {
    changed.add(l);
    return () => changed.delete(l);
  };
  const state = createReadState({ unreads: node.unreads, keep: node.keep });
  const provided: string[] = [];
  const host = document.createElement("div");
  document.body.append(host);
  createRoot(() => {
    const made = unreads(decodeUnreads({}), { changes, state, shown: () => place("general", "place.channel", "general"), places: () => ["general"], busy: () => false, provide: (id) => { provided.push(id); return () => undefined; }, icon });
    render(() => (
      <>
        {made.draw()}
        {made.item(message("m0", "old"), 0)}
        {made.item(message("m1", "first new"), 0)}
      </>
    ), host);
  });
  await settled();
  expect(host.querySelector(".unreads-bar-text")?.textContent).toBe(`3 new messages since ${since(at.getTime())}`);
  expect(since(at.getTime())).toMatch(/3:04/);
  expect(host.querySelectorAll(".unread-line").length).toBe(1);
  expect(provided).toEqual(["unreads.markRead", "unreads.markSpaceRead"]);
  host.querySelector<HTMLButtonElement>(".unreads-bar-mark")?.click();
  await settled();
  for (const l of changed) l();
  await settled();
  expect(node.kept.at(-1)).toEqual(["read:general", { item: "m3", at: at.getTime() + 2 }]);
  expect(host.querySelector(".unreads-bar")).toBeNull();
  // The line stays for the opening, as a chat keeps it until you leave.
  expect(host.querySelectorAll(".unread-line").length).toBe(1);
});

test("unread channels and servers are marked, with their mentions; the shown channel isn't; home counts unread conversations", async () => {
  const counts = { general: { unread: 2, mentions: 1 }, quiet: { unread: 1, mentions: 0 }, here: { unread: 4, mentions: 4 } };
  const answer = (ids: string[]) => Promise.resolve({ unreads: Object.fromEntries(Object.entries(counts).filter(([k]) => ids.includes(k))) });
  const server = { ...place("srv", "place.server", "pond"), contains: [place("general", "place.channel", "general"), place("quiet", "place.channel", "quiet"), place("here", "place.channel", "here")] };
  const list = draw(() => channels(decodeChannels({}), { changes: none, held: () => Promise.resolve([]), act: () => Promise.resolve({ ok: true }), me: () => "me", provide: () => () => undefined, go: () => undefined, space: () => server, shown: () => "here", linkTo: (id) => `/${id}`, icon, under: null, avatarOf: () => null, pictureOf: () => null, add: null, hidden: () => new Set(), unreads: (scopes) => answer(JSON.parse(scopes) as string[]) }).draw());
  await settled();
  const row = (id: string) => list.querySelector<HTMLElement>(`a[href="/${id}"]`);
  expect(row("general")?.dataset.unread).toBe("");
  expect(row("general")?.querySelector(".channel-mentions")?.textContent).toBe("1");
  expect(row("quiet")?.dataset.unread).toBe("");
  expect(row("quiet")?.querySelector(".channel-mentions")).toBeNull();
  expect(row("here")?.dataset.unread).toBeUndefined();

  const rail = draw(() => spaces(decodeSpaces({ kinds: ["place.server"], home: "dm", homeCounts: ["place.chat"] }), {
    changes: none,
    held: () => Promise.resolve([place("srv", "place.server", "pond"), place("other", "place.server", "other")]),
    space: () => place("other", "place.server", "other"),
    me: () => "me",
    linkTo: (id) => `/${id}`,
    logo: () => null,
    pictureOf: () => null,
    unreads: (scopes, kinds) => Promise.resolve({ unreads: { ...((JSON.parse(scopes) as string[]).includes("srv") ? { srv: { unread: 3, mentions: 2 } } : {}), ...(kinds.includes("place.chat") ? { dm1: { unread: 2, mentions: 0 }, dm2: { unread: 1, mentions: 0 } } : {}) } }),
  }).draw());
  await settled();
  expect(rail.querySelector<HTMLElement>('a[href="/srv"]')?.dataset.unread).toBe("");
  expect(rail.querySelector('a[href="/srv"] .spaces-mentions')?.textContent).toBe("2");
  expect(rail.querySelector<HTMLElement>('a[href="/other"]')?.dataset.unread).toBeUndefined();
  expect(rail.querySelector("a[data-home] .spaces-mentions")?.textContent).toBe("3");
});

test("the inbox's Unreads tab lists places with something unread, newest unread items drawn, each marked read from there", async () => {
  const node = fakeNode({ general: unread({ unread: 2, first: { item: "m2", at: 2 }, newest: { item: "m3", at: 3 } }) });
  const state = createReadState({ unreads: node.unreads, keep: node.keep });
  const list = unreadsList(decodeUnreads({ shows: 2 }), { changes: none, state, items: () => Promise.resolve([message("m1", "old"), message("m2", "new one"), message("m3", "newer")]), placeName: (p) => `#${p.name ?? ""}`, linkTo: (id) => `/${id}`, drawItem: (t) => <article data-drawn={t.id} />, icon });
  const host = draw(() => notifications(decodeNotifications({ tabs: [{ label: "For You", causes: ["*"] }, { label: "Unreads", list: "unreads" }, { label: "Elsewhere", list: "absent" }] }), {
    changes: none,
    notices: () => Promise.resolve({ notices: [], things: [] }),
    thing: () => Promise.resolve(message("x", "")),
    seen: cell(0),
    drawItem: (t) => <article data-drawn={t.id} />,
    linkTo: (id) => id,
    icon,
    lists: (name) => (name === "unreads" ? list : null),
    avatarOf: () => null,
  }).draw());
  await settled();
  const tabs = [...host.querySelectorAll<HTMLButtonElement>(".notifications-tab")];
  expect(tabs.map((t) => t.textContent)).toEqual(["For You", "Unreads"]);
  tabs[1]?.click();
  await settled();
  expect(host.querySelector(".unreads-place-name")?.textContent).toBe("#general");
  expect([...host.querySelectorAll("[data-drawn]")].map((e) => e.getAttribute("data-drawn"))).toEqual(["m2", "m3"]);
  host.querySelector<HTMLButtonElement>(".unreads-place-mark")?.click();
  await settled();
  expect(node.kept.at(-1)).toEqual(["read:general", { item: "m3", at: 3 }]);
});

test("who is typing: each person's latest signal, while it lasts, not the viewer; worded for one, two, three and more", () => {
  const o = decodeTyping({});
  const s = (by: string, at: number, typing: boolean) => ({ by, at, payload: { typing } });
  expect(typingIn([s("tomek", 100, true), s("dae", 200, true), s("me", 300, true)], 1000, 10_000, "me")).toEqual(["tomek", "dae"]);
  expect(typingIn([s("tomek", 100, true), s("tomek", 150, false)], 1000, 10_000, "me")).toEqual([]);
  expect(typingIn([s("tomek", 100, true)], 20_000, 10_000, "me")).toEqual([]);
  const words = (names: string[]) => typingParts(o, names).map((p) => ("name" in p ? `*${p.name}*` : p.text)).join("");
  expect(words(["tomek"])).toBe("*tomek* is typing…");
  expect(words(["tomek", "dae"])).toBe("*tomek* and *dae* are typing…");
  expect(words(["a", "b", "c"])).toBe("*a*, *b*, and *c* are typing…");
  expect(words(["a", "b", "c", "d"])).toBe("Several people are typing…");
});

test("the indicator draws who's typing in the shown place with its dots, and a composer's writing says so, again only after a while", async () => {
  const now = Date.now();
  const host = draw(() => typing(decodeTyping({}), { signalChanges: none, signals: (scopes) => Promise.resolve({ [scopes]: [{ by: "t", at: now, payload: { typing: true } }, { by: "d", at: now, payload: { typing: true } }] }), shown: () => place("general", "place.channel", "general"), me: () => "me", nameOf: (id) => (id === "t" ? "tomek" : "dae") }).draw());
  await settled();
  expect(host.querySelector(".typing")?.textContent).toBe("tomek and dae are typing…");
  expect([...host.querySelectorAll(".typing-name")].map((b) => b.textContent)).toEqual(["tomek", "dae"]);
  expect(host.querySelectorAll(".typing-dots > *").length).toBe(3);

  const said: [string, Record<string, Json>][] = [];
  const send = typingSender(decodeTyping({ every: 60_000 }), { signal: (scope, payload) => { said.push([scope, payload]); return Promise.resolve({ ok: true }); } });
  send("general", "h");
  send("general", "he");
  send("general", "");
  send("general", "");
  expect(said).toEqual([["general", { typing: true }], ["general", { typing: false }]]);
});

test("a status is a being's latest presence signal; the viewer is said idle after a while, invisible as offline once", async () => {
  const s = (by: string, at: number, presence: string) => ({ by, at, payload: { presence } });
  expect(statusOf([s("a", 1, "online"), s("a", 2, "dnd"), s("b", 3, "idle")], "a")).toBe("dnd");
  expect(statusOf([s("a", 1, "nonsense")], "a")).toBe("offline");
  expect(statusOf([], "a")).toBe("offline");
  const o = decodePresence({ idleAfter: 1000 });
  expect(sayOf(o, undefined, 0, 500)).toBe("online");
  expect(sayOf(o, "online", 0, 2000)).toBe("idle");
  expect(sayOf(o, "dnd", 0, 2000)).toBe("dnd");
  expect(sayOf(o, "invisible", 0, 0)).toBe("offline");

  const said: string[] = [];
  const chosen = cell("dnd");
  const dispose = createRoot((d) => {
    presence(decodePresence({ every: 1000 }), { audience: (to) => (to === "me" ? "me" : null), chosen: chosen.get, signal: (scope, payload) => { said.push(`${scope} ${typeof payload.presence === "string" ? payload.presence : ""}`); return Promise.resolve({ ok: true }); }, activity: none });
    return d;
  });
  await settled();
  expect(said).toEqual(["me dnd"]);
  await chosen.set("invisible");
  await settled();
  await new Promise((r) => setTimeout(r, 1100));
  dispose();
  expect(said).toEqual(["me dnd", "me offline"]);
});

test("a status is said to each audience the composition names, and read from whichever a reader hears", async () => {
  const said: string[] = [];
  const shown = cell("page-1");
  const dispose = createRoot((d) => {
    const scopes: Record<string, () => string | null> = { me: () => "me", space: () => "srv", shown: () => { const v = shown.get(); return typeof v === "string" ? v : null; } };
    presence(decodePresence({ to: ["space", "shown"] }), { audience: (to) => scopes[to]?.() ?? null, chosen: () => "online", signal: (scope, payload) => { said.push(`${scope} ${typeof payload.presence === "string" ? payload.presence : ""}`); return Promise.resolve({ ok: true }); }, activity: none });
    return d;
  });
  await settled();
  expect(said).toEqual(["srv online", "page-1 online"]);
  await shown.set("page-2");
  await settled();
  dispose();
  expect(said.slice(2)).toEqual(["srv online", "page-2 online"]);
  // Heard in any audience, the latest says.
  expect(statusOf([{ by: "dae", at: 1, payload: { presence: "online" } }, { by: "dae", at: 2, payload: { presence: "dnd" } }, { by: "tomek", at: 3, payload: { presence: "idle" } }], "dae")).toBe("dnd");
});

test("members by status: hoisted roles hold those online, then Online and Offline with counts", async () => {
  const space: Thing = { ...place("srv", "place.server", "pond"), roles: [{ principal: { id: "a", name: "ana" }, roles: ["mod", "read"] }, { principal: { id: "b", name: "bo" }, roles: ["mod", "read"] }, { principal: { id: "c", name: "cy" }, roles: ["read"] }, { principal: { id: "d", name: "di" }, roles: ["read"] }] };
  const status: Record<string, string> = { a: "online", b: "offline", c: "idle", d: "offline" };
  const host = draw(() => members(decodeMembers({ roles: ["mod"] }), { space: () => space, shown: () => null, person: () => undefined, nameOf: (w) => w.name, avatarOf: () => null, presence: (id) => status[id] ?? "offline", listed: () => [], colourOf: () => null }).draw());
  await settled();
  const groups = [...host.querySelectorAll<HTMLElement>(".members-group")].map((g) => [g.dataset.role, [...g.querySelectorAll(".member-name")].map((m) => m.textContent)]);
  expect(groups).toEqual([["mod", ["ana"]], ["online", ["cy"]], ["offline", ["bo", "di"]]]);
  expect(host.querySelector('.members-group[data-role="online"] .members-label')?.textContent).toBe("Online — 1");
  expect(host.querySelector<HTMLElement>('[data-member="cy"] .avatar')?.dataset.presence).toBe("idle");
});

test("the user panel shows the viewer's status and sets the one they choose", async () => {
  const chosen: string[] = [];
  const host = draw(() => userPanel(null, {
    changes: none,
    thing: () => Promise.resolve({ id: "me", held: true, kind: "being", name: "me" }),
    me: () => "me",
    settings: () => undefined,
    avatarOf: () => null,
    status: { shown: () => "dnd", chosen: () => "dnd", choices: decodePresence({}).choices, choose: (s) => { chosen.push(s); return Promise.resolve({ ok: true }); } },
    icon,
  }).draw());
  await settled();
  expect(host.querySelector<HTMLElement>(".user-panel .avatar")?.dataset.presence).toBe("dnd");
  host.querySelector<HTMLButtonElement>(".user-panel-who")?.dispatchEvent(new DomEvent("click", { bubbles: true }));
  await settled();
  const choices = [...host.querySelectorAll<HTMLButtonElement>(".user-panel-choice")];
  expect(choices.map((c) => c.querySelector(".user-panel-choice-label")?.textContent)).toEqual(["Online", "Idle", "Do Not Disturb", "Invisible"]);
  expect(choices.find((c) => c.dataset.status === "dnd")?.getAttribute("aria-checked")).toBe("true");
  choices.find((c) => c.dataset.status === "invisible")?.click();
  await settled();
  expect(chosen).toEqual(["invisible"]);
});
