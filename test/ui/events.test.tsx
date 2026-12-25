/** Events: their times and repeats, the list, answering, making, sharing and canceling one. */
import { expect, test } from "bun:test";
import { calls, draw, fill, icon, press, settled, texts } from "./draw.ts";
import type { Item, Json, Row } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import type { Making } from "../../ui/modules/events.tsx";
import type { Obj } from "../../public/space/options.ts";

const { createSignal } = await import("solid-js");
const { eventOf, events, eventsOptions, stageOf } = await import("../../ui/modules/events.tsx");
const { occurrenceOf, readRule, ruleOf, ruleWords, writeRule } = await import("../../ui/repeats.ts");

const HOUR = 3_600_000;
const made_at = "2026-11-01T00:00:00Z";
const ev = (thing: string, start: number, end: number, event: Record<string, Json> = {}, more: Partial<Item> = {}): Row => ({
  thing, pos: 1,
  item: { author: "priya", made_at, is: { named: { name: thing }, event: { starts: new Date(start).toISOString(), ends: new Date(end).toISOString(), place_name: "the car park", ...event } }, ...more },
});
const picture = (id: string) => `/media/${id}`;

function drawn(o: Obj, list: () => readonly Row[], people: { id: string; name: string; value: string }[] = []) {
  const make = calls<[Making]>();
  const cancel = calls<[string]>();
  const answer = calls<[string, string | null]>();
  const share = calls<[string, string]>();
  const act = events(eventsOptions.decode(o), { events: list, channels: () => [{ id: "general", name: "general" }], make: make.run, cancel: cancel.run, answer: answer.run, share: share.run, answered: () => () => people, picture, nameOf: (p) => p, link: () => "/events", me: "priya", icon });
  return { host: draw(() => act.draw()), act, make, cancel, answer, share };
}

test("a repeating event is at the first of its times that hasn't ended, keeping its hour across a clock change; each rule is worded from its first day", () => {
  const zone = "Europe/London";
  // Saturday 14 March 2026, 10:00 in London; the clocks there go forward on the 29th.
  const start = Date.parse("2026-03-14T10:00:00Z");
  const at = (choice: Parameters<typeof ruleOf>[0], now: string) => new Date(occurrenceOf({ start, end: start + 2 * HOUR, rule: ruleOf(choice, start, zone), last: null, zone }, Date.parse(now)).start).toISOString().slice(0, 16);
  expect(at("once", "2026-03-20T00:00Z")).toBe("2026-03-14T10:00");
  expect(at("weekly", "2026-03-14T11:00Z")).toBe("2026-03-14T10:00");
  expect(at("weekly", "2026-03-17T00:00Z")).toBe("2026-03-21T10:00");
  expect(at("weekly", "2026-03-30T00:00Z")).toBe("2026-04-04T09:00");
  expect(at("biweekly", "2026-03-17T00:00Z")).toBe("2026-03-28T10:00");
  expect(at("monthly", "2026-03-20T00:00Z")).toBe("2026-04-11T09:00");
  expect(at("yearly", "2026-03-20T00:00Z")).toBe("2027-03-14T10:00");
  expect(at("weekdays", "2026-03-14T13:00Z")).toBe("2026-03-16T10:00");
  const words = (["weekly", "biweekly", "monthly", "yearly", "weekdays"] as const).map((c) => { const r = ruleOf(c, start, zone); return r === null ? "" : ruleWords(r); });
  expect(words).toEqual(["Weekly on Saturday", "Every other Saturday", "Monthly on the second Saturday", "Annually on March 14", "Every weekday (Monday to Friday)"]);
});

test("a rule reads back as it was written; one with parts nobody here knows isn't repeated wrongly", () => {
  const r = ruleOf("monthly", Date.parse("2026-03-14T10:00:00Z"), "UTC");
  if (r === null) throw new Error("no rule");
  expect(readRule(writeRule(r))).toEqual(r);
  expect(readRule("FREQ=HOURLY")).toBeNull();
});

test("an event's stage is worked out from its times; a thing that isn't one is none", () => {
  const now = Date.now();
  expect(stageOf({ start: now + 10 * 60_000, end: now + HOUR }, now, 60)).toBe("soon");
  expect(stageOf({ start: now - 1, end: now + HOUR }, now, 60)).toBe("live");
  expect(eventOf({ author: "dae", made_at, is: { said: { body: "" } } }, now, picture)).toBeNull();
});

test("the button counts those coming; each card says its stage; one is made in steps", async () => {
  const now = Date.now();
  const { host, make, answer } = drawn({}, () => [ev("walk", now + 48 * HOUR, now + 51 * HOUR, {}, { counts: { "going yes": 2 } }), ev("soon", now + 10 * 60_000, now + HOUR), ev("over", now - 3 * HOUR, now - HOUR)]);
  expect(texts(host, ".events-count")).toEqual(["2 Events"]);
  await press(host, ".events-open");
  expect([...host.querySelectorAll(".event-card")].map((c) => `${c.getAttribute("data-id") ?? ""}:${c.getAttribute("data-stage") ?? ""}`)).toEqual(["soon:soon", "walk:coming", "over:ended"]);
  await press(host, '[data-id="walk"] .event-answer');
  expect(answer.of).toEqual([["walk", "yes"]]);
  await press(host, ".events-create");
  const next = () => host.querySelector<HTMLButtonElement>(".event-make-next");
  expect(next()?.disabled).toBe(true);
  await fill(host, ".event-field input", "frog count");
  await press(host, ".event-make-next");
  await fill(host, ".event-name-input", "pond survey");
  await press(host, ".event-make-next");
  expect(texts(host, ".event-make .event-card .event-name")).toEqual(["pond survey"]);
  await press(host, ".event-make-create");
  const made = make.of[0]?.[0];
  expect(made).toMatchObject({ name: "pond survey", where: { place: "frog count" }, repeats: null, cover: null });
  expect(made?.end).toBeGreaterThan(made?.start ?? Infinity);
});

test("answers are the options': one's own chosen again is taken back; the event's page lists who gave each", async () => {
  const now = Date.now();
  const answers = [{ value: "yes", label: "Going", icon: "check" }, { value: "maybe", label: "Maybe", icon: "notifications" }, { value: "no", label: "Can't go", icon: "close" }];
  const mine = [{ what: "going", answer: "yes" }] as unknown as NonNullable<Item["mine"]>;
  const { host, answer } = drawn({ answers }, () => [ev("walk", now + 48 * HOUR, now + 51 * HOUR, {}, { counts: { "going yes": 2, "going no": 1 }, mine })], [{ id: "dae", name: "dae", value: "yes" }, { id: "tomek", name: "tomek", value: "yes" }, { id: "wren", name: "wren", value: "no" }]);
  await press(host, ".events-open");
  expect([...host.querySelectorAll(".event-card .event-answer")].map((b) => `${b.textContent.trim()}:${b.getAttribute("aria-pressed") ?? ""}`)).toEqual(["Going:true", "Maybe:false", "Can't go:false"]);
  await press(host, '.event-card .event-answer[data-answer="yes"]');
  await press(host, '.event-card .event-answer[data-answer="no"]');
  expect(answer.of).toEqual([["walk", null], ["walk", "no"]]);
  await press(host, ".event-name-open");
  expect(texts(host, ".event-page .event-tab")).toEqual(["Event Info", "2 Going", "0 Maybe", "1 Can't go"]);
  await press(host, '.event-page .event-tab[data-answer="yes"]');
  expect(texts(host, ".event-who-person")).toEqual(["dae", "tomek"]);
});

test("an event is shared into a channel and drawn there as its card; its maker can cancel it, and a canceled one leaves the list", async () => {
  const now = Date.now();
  const walk = (event: Record<string, Json> = {}) => ev("walk", now + 48 * HOUR, now + 51 * HOUR, event);
  const [list, setList] = createSignal<readonly Row[]>([walk(), ev("old", now + 24 * HOUR, now + 25 * HOUR, { canceled: true })]);
  const { host, act, share, cancel } = drawn({}, list);
  expect(texts(host, ".events-count")).toEqual(["1 Event"]);
  await press(host, ".events-open");
  await press(host, ".event-share-open");
  expect(texts(host, ".event-share-menu button")).toEqual(["Copy Event Link", "Share to #general"]);
  await press(host, ".event-share-to");
  expect(share.of).toEqual([["walk", "general"]]);
  const embed = draw(() => act.item({ thing: "m", pos: 2, get item(): Item { return { author: "dae", made_at, is: { said: { body: "" } }, parts: list().slice(0, 1) }; } }));
  expect(texts(embed, ".event-shared .event-name")).toEqual(["walk"]);
  await press(host, ".events-list .event-name-open");
  await press(host, ".event-cancel");
  expect(cancel.of).toEqual([["walk"]]);
  setList([walk({ canceled: true })]);
  await settled();
  expect(texts(host, ".events-count")).toEqual(["Events"]);
  expect(texts(embed, ".closed")).toEqual(["This event was canceled."]);
});

test("a refused answer says why", async () => {
  const now = Date.now();
  const { host, answer } = drawn({}, () => [ev("walk", now + HOUR * 5, now + 6 * HOUR)]);
  const no: Answered = { ok: false, reason: "Not here." };
  answer.answer(no);
  await press(host, ".events-open");
  await press(host, ".event-answer");
  expect(host.textContent).toContain("Not here.");
});
