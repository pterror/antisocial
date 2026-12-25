/** What's shown and done about people, drawn against fakes of what each module needs: their card, muting and blocking, sending them away, and friends. */
import { expect, test } from "bun:test";
import type { Json, Row } from "../../client/index.ts";
import type { Question } from "../../public/confirm.tsx";
import { calls, draw, enter, fill, icon, one, press, settled, submit, texts, who } from "./draw.ts";

const { createSignal } = await import("solid-js");
const { personCard } = await import("../../ui/modules/person-card.tsx");
const { profileOf } = await import("../../ui/parts/profiles.ts");
const { personActions, personActionsOptions } = await import("../../ui/modules/person-actions.tsx");
const { moderation, moderationOptions } = await import("../../ui/modules/moderation.tsx");
const { friends, friendsOptions } = await import("../../ui/modules/friends.tsx");
const { EXPECTED } = await import("../../client/expected.ts");

const person = (more: Partial<Parameters<typeof profileOf>[0]> = {}) => profileOf({ key: "dae", handle: "daedraws", name: "dae", about: "herons", pictures: [], details: [], both_in: [], both_know: [], open: true, private: false, i_follow: false, follows_me: false, followers: 0, following: 0, ...more });

test("a profile takes its pronouns and banner's color from the person's details, and a color of its own where theirs isn't one", () => {
  const p = person({ details: [{ label: "pronouns", value: "they/them" }, { label: "banner color", value: "#5865f2" }], pictures: [{ use: "avatar", picture: "pic" }] });
  expect([p.pronouns, p.chosenColor, p.bannerColor, p.banner]).toEqual(["they/them", "#5865f2", "#5865f2", null]);
  expect(p.avatar).toContain("pic");
  const q = person({ details: [{ label: "banner color", value: "red; background: url(x)" }] });
  expect(q.chosenColor).toBeNull();
  expect(q.bannerColor).toStartWith("hsl(");
});

test("a person's card offers a message to whoever may write to them, keeps it if it isn't sent, and never to oneself", async () => {
  const write = calls<[string, string]>({ ok: false, reason: "They aren't taking messages." });
  const [open, setOpen] = createSignal<{ id: string; from: null } | null>({ id: "dae", from: null });
  const full = calls<[string]>();
  const host = draw(() => personCard({
    open, close: () => { setOpen(null); }, me: () => "priya", presence: null, write: write.run, full: (id) => void full.run(id),
    about: (id) => ({ profile: () => ({ state: "ready", value: person({ key: id }) }), since: () => null, roles: () => [{ id: "mods", name: "Moderators", color: "#2fb38f" }], mayWrite: () => true }),
  }).draw());
  expect(texts(host, ".person-role")).toEqual(["Moderators"]);
  await fill(host, ".person-message", "hello");
  await enter(host, ".person-message");
  expect(write.of).toEqual([["dae", "hello"]]);
  expect(one<HTMLInputElement>(host, ".person-message").value).toBe("hello");
  expect(texts(host, "[data-failed]")).toEqual(["They aren't taking messages."]);
  await press(host, ".person-full");
  expect(full.of).toEqual([["dae"]]);
  setOpen({ id: "priya", from: null });
  await settled();
  expect(host.querySelector(".person-message")).toBeNull();
});

const said = (author: string): Row => ({ thing: "m", pos: 0, item: { author, made_at: "2026-01-01T00:00:00Z", is: { said: { body: "x" } } } });

test("an item's menu does what the composition names to its author, and offers the way back once done; other parts' actions come first", async () => {
  const [on, setOn] = createSignal(false);
  const act = calls<[string, string, boolean]>();
  const more = calls<[]>();
  const o = personActionsOptions.decode({ actions: [{ label: "Block {name}", undo: "Unblock {name}", does: "block-apart" }] });
  const n = { me: () => "priya", who, shownPerson: () => null, inForce: on, act: async (does: string, about: string, yes: boolean) => { const r = await act.run(does, about, yes); setOn(yes); return r; }, more: () => [{ label: "Pin", run: more.run }], personMore: () => [], icon };
  const host = draw(() => personActions(o, n).item(said("dae")));
  await press(host, ".person-actions-open");
  expect(texts(host, ".person-action")).toEqual(["Pin", "Block dae"]);
  await press(host, ".person-action", "Block dae");
  expect(texts(host, ".person-actions-said")).toEqual(["Block dae: done."]);
  await press(host, ".person-actions-open");
  await press(host, ".person-action", "Unblock dae");
  expect(act.of).toEqual([["block-apart", "dae", true], ["block-apart", "dae", false]]);
  const own = draw(() => personActions(o, { ...n, more: () => [] }).item(said("priya")));
  expect(own.querySelector("button")).toBeNull();
});

test("an action from another part is there for whoever may, and one that asks waits for the answer with the menu closed", async () => {
  const [may, setMay] = createSignal(false);
  const run = calls<[]>({ ok: false, reason: "It's locked." });
  let answer: (yes: boolean) => void = () => undefined;
  const host = draw(() => personActions(personActionsOptions.decode({ actions: [] }), { me: () => "priya", who, shownPerson: () => null, inForce: () => false, act: () => Promise.resolve({ ok: true }), more: () => [{ label: "Remove", may, ask: () => new Promise((r) => { answer = r; }), run: run.run }], personMore: () => [], icon }).item({ ...said("dae"), thing: "removed" }));
  await press(host, ".person-actions-open");
  expect(texts(host, ".person-action")).toEqual([]);
  setMay(true);
  await press(host, ".person-action", "Remove");
  expect([one(host, ".person-actions-open").getAttribute("aria-expanded"), run.of.length]).toEqual(["false", 0]);
  answer(false);
  await settled();
  expect(run.of.length).toBe(0);
  await press(host, ".person-actions-open");
  await press(host, ".person-action", "Remove");
  answer(true);
  await settled();
  expect([run.of.length, texts(host, "[data-failed]")]).toEqual([1, ["It's locked."]]);
});

test("what an action on a person does has to be something there is", () => {
  expect(() => personActionsOptions.decode({ actions: [{ label: "Report", does: "report" }] })).toThrow();
  expect(() => moderationOptions.decode({ actions: [{ label: "Kick", does: "kick" }] })).toThrow();
});

test("sending someone away asks first where the composition asks; a no does nothing, and a yes says what was done", async () => {
  const away = calls<[string, boolean]>();
  const asked: Question[] = [];
  let answer = false;
  const o = moderationOptions.decode({ actions: [{ label: "Kick", does: "remove" }, { label: "Ban", does: "ban", ask: "{name} can't come back.", done: "Banned {name}." }] });
  const host = draw(() => moderation(o, { members: () => [who("dae")], sendAway: away.run, confirm: (q) => { asked.push(q); return Promise.resolve(answer); }, name: () => "pond", isOpen: () => true, close: () => undefined, icon }).draw());
  await press(host, '[data-does="deny"]');
  expect(asked).toEqual([{ title: "Ban dae?", body: "dae can't come back.", yes: "Ban", grave: true }]);
  expect(away.of).toEqual([]);
  answer = true;
  await press(host, '[data-does="deny"]');
  await press(host, '[data-does="remove"]');
  expect(away.of).toEqual([["dae", true], ["dae", false]]);
  expect(asked.length).toBe(2);
  away.answer({ ok: false, reason: "They are above you." });
  await press(host, '[data-does="remove"]');
  expect(texts(host, "[data-failed]")).toEqual(["They are above you."]);
});

test("friends: requests are accepted, ignored or taken back, and one is asked by handle", async () => {
  const [add, ignore, cancel, remove] = [calls<[string]>(), calls<[string]>(), calls<[string]>(), calls<[string]>()];
  const [open, setOpen] = createSignal(false);
  const looked: string[] = [];
  const host = draw(() => friends(friendsOptions.decode({}), {
    friends: () => ["dae"], incoming: () => ["tomek"], outgoing: () => ["gloria"], who, handle: (id) => `${id}.h`, placeOpen: open, add: add.run, ignore: ignore.run, cancel: cancel.run, remove: remove.run, message: add.run,
    find: (handle) => { looked.push(handle); return Promise.resolve(handle === "nell" ? { id: "nell-id", name: "Nell" } : null); }, icon,
  }).draw());
  expect(texts(host, ".friend-note")).toEqual(["dae.h"]);
  await press(host, ".friend-remove");
  await press(host, ".friends-tab:nth-child(2)");
  expect(texts(host, ".friend-note")).toEqual(["Incoming Friend Request", "Outgoing Friend Request"]);
  await press(host, ".friend-accept");
  await press(host, ".friend-ignore");
  await press(host, ".friend-cancel");
  expect([remove.of, add.of, ignore.of, cancel.of]).toEqual([[["dae"]], [["tomek"]], [["tomek"]], [["gloria"]]]);
  await press(host, ".friends-add-tab");
  await fill(host, ".friends-add input", "nobody");
  await submit(host, ".friends-add");
  expect(one(host, ".friends-add-said").textContent).toStartWith("Hm, didn't work.");
  await fill(host, ".friends-add input", " @Nell ");
  await submit(host, ".friends-add");
  expect(looked).toEqual(["nobody", "nell"]);
  expect(add.of.at(-1)).toEqual(["nell-id"]);
  expect(texts(host, ".friends-add-said")).toEqual(["Success! Your friend request to Nell was sent."]);
  setOpen(true);
  await settled();
  expect(host.querySelector(".friends")).toBeNull();
});

test("blocking and restricting somebody are apart: taking one back leaves the other", () => {
  const rows = new Map<string, Readonly<Record<string, Json>>>([["1", { who: "dae", act: "openly", until: null }], ["2", { who: "dae", act: "see", until: null }], ["3", { who: "dae", act: "reach", until: null }]]);
  const around = { me: "priya", at: 0, request: "", item: () => undefined, nth: 1, newest: () => 0 };
  const run = (act: "block" | "restrict", yes: boolean) => {
    for (const e of EXPECTED[act]?.({ who: "dae", yes }, around) ?? []) if ("edit" in e) e.edit(rows, { of: "refuses" });
  };
  run("block", false);
  expect([...rows.keys()]).toEqual(["1"]);
  run("block", true);
  run("restrict", false);
  expect([...rows.values()].map((r) => r.act)).toEqual(["see"]);
});
