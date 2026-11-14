/**
 * Round 21's community modules drawn against fakes of the shapes each declares: roles (what counts as
 * one, colours, the Roles page's acts, members grouped and coloured, role mentions drawn by name),
 * events (answers, the event's own page, repeats, sharing into a channel) and onboarding (questions,
 * the newcomer's own channels, answers a program grants from). Each acts only through what it's handed.
 */
import { expect, mock, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
Object.assign(window.HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined, togglePopover: () => undefined });
const DomEvent = from.Event as typeof Event;
void mock.module("../public/text/editor.tsx", () => ({ Editor: () => null }));

const { render } = await import("solid-js/web");
const { createSignal } = await import("solid-js");
const { rolesIn, roleOf, colourFor, rolesSection, decodeRoles, makeRole, newKey } = await import("../public/space/modules/roles.tsx");
const { members, decodeMembers } = await import("../public/space/modules/members.tsx");
const { mentions, mentionsOptions } = await import("../public/space/modules/mentions.tsx");
type Thing = import("../src/views.ts").Thing;
type Action = import("../src/actions.ts").Action;

const settled = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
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
const acting = () => {
  const acts: Action[] = [];
  return { acts, act: (a: Action) => { acts.push(a); return Promise.resolve(a.do === "make" ? { ok: true as const, made: `made${String(acts.length)}` } : { ok: true as const }); } };
};
const person = (id: string, roles: string[]) => ({ principal: { id, name: id }, roles });
const server = (roles: { principal: { id: string; name: string }; roles: string[] }[]): Thing => ({ id: "server", held: true, kind: "place.server", owner: { id: "priya", name: "priya" }, roles });
const roleThing = (id: string, by: string, props: Record<string, import("../src/actions.ts").Json>): Thing => ({ id, held: true, kind: "role", owner: { id: by, name: by }, props });

test("a role counts when an admin of the space made it; its key is a word, never the core's own roles; one key shows once, highest first", () => {
  const space = server([person("priya", ["admin", "read", "write"]), person("dae", ["mod", "read", "write"]), person("tomek", ["read", "write", "rspotters"])]);
  const items = [
    roleThing("mods", "priya", { name: "Moderators", role: "mod", colour: "#2fb38f", hoist: true, mentionable: true, position: 2 }),
    roleThing("spot", "priya", { name: "frog spotters", role: "rspotters", colour: "#e6b422", position: 1 }),
    roleThing("fake", "tomek", { name: "Owner", role: "mod", colour: "#ff0000", position: 9 }),
    roleThing("admin", "priya", { name: "Everything", role: "admin", position: 5 }),
    roleThing("bad", "priya", { name: "Bad key", role: "Has Spaces", position: 3 }),
    roleThing("low", "priya", { name: "old mods", role: "mod", position: 0 }),
  ];
  const fake = items.find((t) => t.id === "fake");
  if (fake === undefined) throw new Error("no fake role");
  expect(roleOf(fake, "role", space)).toBeNull();
  const roles = rolesIn(items, "role", space);
  expect(roles.map((r) => r.name)).toEqual(["Moderators", "frog spotters"]);
  expect(colourFor(roles, ["read", "rspotters", "mod"])).toBe("#2fb38f");
  expect(colourFor(roles, ["read"])).toBeNull();
  expect(newKey()).toMatch(/^r[0-9a-f]{12}$/);
  const made = makeRole(decodeRoles({}), "server", { name: "new role", position: 3 });
  expect(made).toMatchObject({ do: "make", kind: "role", in: "server", readers: ["read@server"], writers: ["admin@server"], props: { name: "new role", position: 3, hoist: false, mentionable: false } });
});

test("the Roles page: a new role goes on top and opens; its name, colour and toggles are set on its thing; members are given and taken the core's role; deleting takes it from everyone and hides it", async () => {
  const { acts, act } = acting();
  const space = server([person("priya", ["admin", "read", "write"]), person("dae", ["read", "write", "rspotters"]), person("tomek", ["read", "write"])]);
  const [list, setList] = createSignal([roleThing("spot", "priya", { name: "frog spotters", role: "rspotters", colour: "#e6b422", position: 1 })]);
  const o = decodeRoles({});
  const host = draw(rolesSection(o, { roles: () => rolesIn(list(), "role", space), space: () => space, act: async (a) => {
    const out = await act(a);
    if (a.do === "make" && out.made !== undefined) setList([...list(), roleThing(out.made, "priya", a.props)]);
    return out;
  }, avatarOf: () => null, nameOf: (w) => w.name, icon }));
  await settled();
  expect([...host.querySelectorAll(".roles-row .role-name")].map((e) => e.textContent)).toEqual(["frog spotters"]);
  expect(host.querySelector(".roles-row .roles-members")?.textContent).toContain("1");
  host.querySelector<HTMLButtonElement>(".roles-create")?.click();
  await settled();
  expect(acts[0]).toMatchObject({ do: "make", kind: "role", props: { name: "new role", position: 2 } });
  expect(host.querySelector(".role-edit-title")?.textContent).toBe("Edit Role — new role");
  const first = acts[0];
  const made = first?.do === "make" && typeof first.props.role === "string" ? first.props.role : "";
  host.querySelectorAll<HTMLButtonElement>(".role-swatch")[1]?.click();
  const [hoist] = host.querySelectorAll<HTMLInputElement>(".role-toggle input");
  if (hoist === undefined) throw new Error("no toggle");
  hoist.checked = true;
  hoist.dispatchEvent(new DomEvent("change"));
  await settled();
  expect(acts.slice(1)).toEqual([{ do: "set", scope: "made1", prop: "colour", value: o.colours[0] ?? "" }, { do: "set", scope: "made1", prop: "hoist", value: true }]);
  host.querySelectorAll<HTMLButtonElement>(".role-tab")[1]?.click();
  await settled();
  host.querySelector<HTMLButtonElement>(".role-members-add")?.click();
  await settled();
  const choice = host.querySelector<HTMLInputElement>(".role-add-choice input");
  if (choice === null) throw new Error("no one to add");
  choice.checked = true;
  choice.dispatchEvent(new DomEvent("change"));
  await settled();
  host.querySelector<HTMLButtonElement>(".role-add-done")?.click();
  await settled();
  expect(acts.at(-1)).toEqual({ do: "grant", scope: "server", principal: "priya", role: made, until: null });
  host.querySelector<HTMLButtonElement>('.role-edit-pick:not([aria-current])')?.click();
  await settled();
  host.querySelectorAll<HTMLButtonElement>(".role-tab")[0]?.click();
  await settled();
  host.querySelector<HTMLButtonElement>(".role-delete")?.click();
  await settled();
  expect(acts.slice(-2)).toEqual([{ do: "revoke", scope: "server", principal: "dae", role: "rspotters", deny: false }, { do: "relate", scope: "server", rel: "hides", to: "spot" }]);
});

test("the member list groups by the roles listed apart, each member once, members only, and colours names by their highest coloured role", async () => {
  const space = server([person("priya", ["admin", "read", "write", "mod"]), person("dae", ["mod", "rspot", "read"]), person("tomek", ["rspot", "read"]), person("wren", ["read"]), person("kicked", ["rspot"])]);
  const roles = rolesIn([roleThing("m", "priya", { name: "Moderators", role: "mod", colour: "#2fb38f", hoist: true, position: 2 }), roleThing("s", "priya", { name: "frog spotters", role: "rspot", colour: "#e6b422", hoist: true, position: 1 })], "role", space);
  const host = draw(() => members(decodeMembers({ roles: ["mod"] }), { space: () => space, shown: () => null, person: () => undefined, nameOf: (w) => w.name, avatarOf: () => null, presence: null, listed: () => roles.filter((r) => r.hoist).map((r) => ({ key: r.key, name: r.name })), colourOf: (held) => colourFor(roles, held) }).draw());
  await settled();
  expect([...host.querySelectorAll(".members-group")].map((g) => `${g.querySelector(".members-label")?.textContent ?? ""}: ${[...g.querySelectorAll(".member")].map((m) => m.getAttribute("data-member")).join(",")}`)).toEqual(["Moderators — 2: priya,dae", "frog spotters — 1: tomek", "Members — 1: wren"]);
  expect(host.querySelector<HTMLElement>('[data-member="tomek"]')?.style.getPropertyValue("--role-colour")).toBe("#e6b422");
  expect(host.querySelector('[data-member="wren"]')?.hasAttribute("data-coloured")).toBe(false);
});

test("a role mention's word is its key, drawn as the role's name in its colour; a role held but unknown stays its word", async () => {
  const text = "ping @rspot and @mod";
  const read = (t: string) => (a: number, b: number) => t.slice(a, b);
  const drawn = await mentions(mentionsOptions.decode({}), { myHandle: () => null, myRoles: () => ["rspot"], shownRoles: () => [{ word: "rspot", name: "frog spotters", colour: "#e6b422" }] }).text.ranges(0, text.length, { read: read(text), tree: null as never });
  expect(drawn.map((r) => [text.slice(r.from, r.to), r.attributes?.["data-mention"], r.attributes?.["data-label"], r.attributes?.style])).toEqual([["@rspot", "role", "@frog spotters", "--role-colour: #e6b422"], ["@mod", "other", undefined, undefined]]);
});

const { events, decodeEvents, occurrenceOf, ruleOf, repeatWords, eventOf } = await import("../public/space/modules/events.tsx");
const HOUR = 3_600_000;
const ev = (id: string, start: number, end: number, props: Record<string, import("../src/actions.ts").Json> = {}, extra: Partial<Thing> = {}): Thing => ({ id, held: true, kind: "event", owner: { id: "priya", name: "priya" }, props: { name: id, description: "", start, end, where: { place: "the car park" }, ...props }, ...extra });
/** Listeners to the fakes' changes, told when a test changes what they answer. */
const listeners = new Set<() => void>();
const changed = () => { for (const l of listeners) l(); };
const eventsNeeds = (list: () => Thing[], act: (a: Action) => Promise<import("../src/actions.ts").Outcome>, voters: { id: string; name: string; value: string }[] = []) => ({
  changes: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  items: () => Promise.resolve(list()),
  thing: (id: string) => Promise.resolve(list().find((t) => t.id === id) ?? { id, held: false }),
  space: () => ({ id: "server", places: [{ id: "general", name: "general", kind: "place.channel" }] }),
  act,
  upload: () => Promise.resolve({ ok: true as const }),
  blob: (s: string, p: string) => `/blob/${s}/${p}`,
  voters: () => Promise.resolve(voters),
  link: (id: string) => `/e/${id}`,
  me: () => "priya",
  icon,
});

test("a repeating event is at the first of its times that hasn't ended, each rule worded from its first day", () => {
  // Saturday 14 November 2026, 10:00 to 12:00 local time.
  const start = new Date(2026, 10, 14, 10).getTime();
  const at = (choice: Parameters<typeof ruleOf>[0], now: Date) => new Date(occurrenceOf({ start, end: start + 2 * HOUR, recurrence: ruleOf(choice, start) }, now.getTime()).start);
  const day = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()];
  expect(day(at("once", new Date(2026, 10, 20)))).toEqual([2026, 11, 14, 10]);
  expect(day(at("weekly", new Date(2026, 10, 17)))).toEqual([2026, 11, 21, 10]);
  expect(day(at("biweekly", new Date(2026, 10, 17)))).toEqual([2026, 11, 28, 10]);
  expect(day(at("monthly", new Date(2026, 10, 20)))).toEqual([2026, 12, 12, 10]);
  expect(day(at("yearly", new Date(2026, 10, 20)))).toEqual([2027, 11, 14, 10]);
  expect(day(at("weekdays", new Date(2026, 10, 14, 13)))).toEqual([2026, 11, 16, 10]);
  expect(day(at("weekly", new Date(2026, 10, 14, 11)))).toEqual([2026, 11, 14, 10]);
  const words = (["weekly", "biweekly", "monthly", "yearly", "weekdays"] as const).map((c) => { const r = ruleOf(c, start); return r === null ? "" : repeatWords(r); });
  expect(words).toEqual(["Weekly on Saturday", "Every other Saturday", "Monthly on the second Saturday", "Annually on November 14", "Every weekday (Monday to Friday)"]);
  const stored = eventOf(ev("e", start, start + HOUR, { recurrence: { frequency: "weekly", interval: 2, byWeekday: [5], byNWeekday: null, byMonth: null, byMonthDay: null } }), "event");
  expect(stored?.recurrence).toMatchObject({ frequency: "weekly", interval: 2, byWeekday: [5] });
  expect(eventOf(ev("e", start, start + HOUR, { recurrence: { frequency: "hourly" } }), "event")?.recurrence).toBeNull();
});

test("answers are data: Going, Maybe and Can't go are marks of their values, the first counted; one's own pressed again is taken back; the event's page lists who gave each", async () => {
  const { acts, act } = acting();
  const now = Date.now();
  const o = decodeEvents({ answers: [{ value: "going", label: "Going", icon: "check" }, { value: "maybe", label: "Maybe", icon: "notifications" }, { value: "no", label: "Can't go", icon: "close" }] });
  const list = [ev("walk", now + 48 * HOUR, now + 51 * HOUR, {}, { marks: { interested: { going: 2, no: 1 } }, mine: { interested: "going" } })];
  const host = draw(() => events(o, eventsNeeds(() => list, act, [{ id: "dae", name: "dae", value: "going" }, { id: "tomek", name: "tomek", value: "going" }, { id: "wren", name: "wren", value: "no" }])).draw());
  await settled();
  host.querySelector<HTMLButtonElement>(".events-open")?.click();
  await settled();
  expect([...host.querySelectorAll(".event-card .event-answer")].map((b) => `${b.textContent.trim()}:${b.getAttribute("aria-pressed") ?? ""}`)).toEqual(["Going:true", "Maybe:false", "Can't go:false"]);
  expect(host.querySelector(".event-interested-count")?.textContent).toContain("2");
  host.querySelector<HTMLButtonElement>('.event-card .event-answer[data-answer="going"]')?.click();
  host.querySelector<HTMLButtonElement>('.event-card .event-answer[data-answer="no"]')?.click();
  await settled();
  expect(acts.map((a) => (a.do === "make" ? a.props : null))).toEqual([{ interested: 0 }, { interested: "no" }]);
  host.querySelector<HTMLButtonElement>(".event-name-open")?.click();
  await settled();
  expect([...host.querySelectorAll(".event-page .event-tab")].map((t) => t.textContent)).toEqual(["Event Info", "2 Going", "0 Maybe", "1 Can't go"]);
  expect(host.querySelector(".event-info-by")?.textContent).toBe("priya");
  host.querySelector<HTMLButtonElement>('.event-page .event-tab[data-answer="going"]')?.click();
  await settled();
  expect([...host.querySelectorAll(".event-who-person")].map((p) => p.textContent)).toEqual(["dae", "tomek"]);
});

test("an event is shared into one of the space's places as a message relating to it, drawn there as its card; its maker can cancel it, and a cancelled one leaves the list", async () => {
  const { acts, act } = acting();
  const now = Date.now();
  const [list, setList] = createSignal([ev("walk", now + 48 * HOUR, now + 51 * HOUR), ev("old", now + 24 * HOUR, now + 25 * HOUR, { cancelled: true })]);
  const n = eventsNeeds(list, act);
  const made = events(decodeEvents({}), n);
  const host = draw(() => made.draw());
  await settled();
  expect(host.querySelector(".events-count")?.textContent).toBe("1 Event");
  host.querySelector<HTMLButtonElement>(".events-open")?.click();
  await settled();
  host.querySelector<HTMLButtonElement>(".event-share-open")?.click();
  await settled();
  expect([...host.querySelectorAll(".event-share-menu button")].map((b) => b.textContent.trim())).toEqual(["Copy Event Link", "Share to #general"]);
  host.querySelector<HTMLButtonElement>(".event-share-to")?.click();
  await settled();
  expect(acts[0]).toMatchObject({ do: "make", kind: "message", in: "general", props: { text: "" }, relations: [{ rel: "event", to: "walk" }], writers: ["write@server"] });
  const message: Thing = { id: "m", held: true, kind: "message", relations: [{ rel: "event", to: { id: "walk", name: "walk" }, pinned: false }] };
  const embed = draw(() => made.item(message));
  await settled();
  expect(embed.querySelector(".event-shared .event-name")?.textContent).toBe("walk");
  host.querySelector<HTMLButtonElement>(".events-list .event-name-open")?.click();
  await settled();
  host.querySelector<HTMLButtonElement>(".event-cancel")?.click();
  await settled();
  expect(acts.at(-1)).toEqual({ do: "set", scope: "walk", prop: "cancelled", value: true });
  setList([ev("walk", now + 48 * HOUR, now + 51 * HOUR, { cancelled: true })]);
  changed();
  await settled();
  expect(host.querySelector(".events-count")?.textContent).toBe("Events");
  expect(embed.querySelector(".event-shared .closed")?.textContent).toBe("This event was cancelled.");
});

test("as a card in a community's side column, the coming events are listed, each opening its page", async () => {
  const now = Date.now();
  const list = [ev("soon", now + 2 * HOUR, now + 3 * HOUR), ev("over", now - 3 * HOUR, now - HOUR)];
  const host = draw(() => events(decodeEvents({ surface: "card", answers: [], channels: [], shareTo: "" }), eventsNeeds(() => list, () => Promise.resolve({ ok: true as const }))).draw());
  await settled();
  expect([...host.querySelectorAll(".events-upcoming-item")].map((e) => e.getAttribute("data-id"))).toEqual(["soon"]);
  host.querySelector<HTMLButtonElement>(".events-upcoming-open")?.click();
  await settled();
  expect(host.querySelector(".event-page .event-page-name")?.textContent).toBe("soon");
  expect(host.querySelectorAll(".event-page .event-tab")).toHaveLength(1);
});

const { onboarding: onboardingModule, decodeOnboarding } = await import("../public/space/modules/onboarding.tsx");
const { hiddenChannels, rolesFor, onboardingIn, answersIn } = await import("../src/onboarding.ts");
type Onboarding = import("../src/onboarding.ts").Onboarding;
type Answers = import("../src/onboarding.ts").Answers;
const POND: Onboarding = {
  id: "ob",
  enabled: true,
  welcome: "frogs first",
  rules: ["be nice or be a frog"],
  defaults: ["general"],
  prompts: [
    { id: "why", title: "What brings you here?", single: true, required: true, inOnboarding: true, options: [{ id: "frogs", title: "Frogs", description: "", emoji: "🐸", channels: ["pets"], roles: ["rspot"] }, { id: "draw", title: "Drawing", description: "herons, badly", emoji: "✏️", channels: ["art"], roles: ["rart"] }] },
    { id: "games", title: "Games?", single: false, required: false, inOnboarding: true, options: [{ id: "ttt", title: "Noughts and crosses", description: "", emoji: "", channels: ["games"], roles: [] }] },
    { id: "later", title: "Pronouns", single: true, required: false, inOnboarding: false, options: [{ id: "they", title: "they/them", description: "", emoji: "", channels: [], roles: ["rthey"] }] },
  ],
};

test("an onboarding counts when an admin made it; a member's latest answers count; channels not chosen are left out, and roles wait for the rules", () => {
  const space = server([person("priya", ["admin", "read"]), person("dae", ["mod", "read"])]);
  const raw = (id: string, by: string, at: number): Thing => ({ id, held: true, kind: "onboarding", owner: { id: by, name: by }, at, props: { enabled: true, prompts: [{ id: "p", title: "t", options: [{ id: "o", title: "x", roles: ["r"] }] }] } });
  expect(onboardingIn([raw("mine", "priya", 1), raw("fake", "dae", 2)], space)?.id).toBe("mine");
  expect(onboardingIn([raw("fake", "dae", 2)], space)).toBeNull();
  const a = (id: string, at: number, chosen: string[]): Thing => ({ id, held: true, kind: "onboarding-answers", owner: { id: "tomek", name: "tomek" }, props: { onboarding: "ob", chosen, agreed: true, at } });
  expect(answersIn([a("1", 1, ["frogs"]), a("2", 2, ["draw"])], "ob").get("tomek")?.chosen).toEqual(["draw"]);
  const mine = (chosen: string[], agreed: boolean): Answers => ({ id: "x", by: "tomek", onboarding: "ob", chosen, agreed, at: 1 });
  expect([...hiddenChannels(POND, null)].sort()).toEqual(["art", "games", "pets"]);
  expect([...hiddenChannels(POND, mine(["frogs", "ttt"], true))].sort()).toEqual(["art"]);
  expect(rolesFor(POND, mine(["frogs", "they"], false), ["rspot", "rthey"])).toEqual([]);
  expect(rolesFor(POND, mine(["frogs", "they"], true), ["rspot"])).toEqual(["rspot"]);
});

test("a newcomer meets the questions asked while joining, a required one first, then the rules; finishing makes answers only they and the admins read, and the space relates to them", async () => {
  const { acts, act } = acting();
  const [mine, setMine] = createSignal<Answers | null>(null);
  const [admin, setAdmin] = createSignal(false);
  const host = draw(() => onboardingModule(decodeOnboarding({}), { onboarding: () => POND, mine, member: () => true, admin, space: () => ({ id: "server", name: "pond people" }), me: () => "tomek", act, now: () => 42, icon }).draw());
  await settled();
  expect(host.querySelector(".onboarding-welcome")?.textContent).toBe("Welcome to pond people!");
  expect(host.querySelector(".onboarding-question")?.textContent).toBe("What brings you here?");
  const next = () => host.querySelector<HTMLButtonElement>(".onboarding-next");
  expect(next()?.disabled).toBe(true);
  expect(host.querySelector(".onboarding-skip")).toBeNull();
  host.querySelector<HTMLButtonElement>('[data-option="frogs"]')?.click();
  host.querySelector<HTMLButtonElement>('[data-option="draw"]')?.click();
  await settled();
  expect([...host.querySelectorAll(".onboarding-option")].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  next()?.click();
  await settled();
  expect(host.querySelector(".onboarding-question")?.textContent).toBe("Games?");
  host.querySelector<HTMLButtonElement>(".onboarding-skip")?.click();
  await settled();
  expect(host.querySelector(".onboarding-rules-list")?.textContent).toBe("be nice or be a frog");
  expect(next()?.textContent).toBe("Finish");
  expect(next()?.disabled).toBe(true);
  const agree = host.querySelector<HTMLInputElement>(".onboarding-agree input");
  if (agree === null) throw new Error("no rules to agree to");
  agree.checked = true;
  agree.dispatchEvent(new DomEvent("change"));
  await settled();
  next()?.click();
  await settled();
  expect(acts).toEqual([
    { do: "make", kind: "onboarding-answers", in: null, props: { onboarding: "ob", chosen: ["draw"], agreed: true, at: 42 }, relations: [], readers: ["tomek", "admin@server"], writers: ["tomek"], admins: [], until: null },
    { do: "relate", scope: "server", rel: "answered", to: "made1" },
  ]);
  setMine({ id: "made1", by: "tomek", onboarding: "ob", chosen: ["draw"], agreed: true, at: 42 });
  await settled();
  expect(host.querySelector(".onboarding-flow")).toBeNull();
  host.querySelector<HTMLButtonElement>(".onboarding-open")?.click();
  await settled();
  expect(host.querySelector('[data-option="draw"]')?.getAttribute("aria-pressed")).toBe("true");
  expect(host.querySelectorAll(".onboarding-steps li")).toHaveLength(3);
  host.querySelector<HTMLButtonElement>(".onboarding-flow .close")?.click();
  setMine(null);
  setAdmin(true);
  await settled();
  expect(host.querySelector(".onboarding-flow")).toBeNull();
});
