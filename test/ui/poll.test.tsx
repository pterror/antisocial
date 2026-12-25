/** Polls: read from their rows, voted in, and made from a composer's part. */
import { expect, test } from "bun:test";
import { calls, draw, fill, icon, press, settled, texts } from "./draw.ts";
import type { Row } from "../../client/index.ts";

const { createSignal, Show } = await import("solid-js");
const { poll, pollOf, pollOptions, pollPart, timeLeft } = await import("../../ui/modules/poll.tsx");

const HOUR = 3_600_000;
const made_at = "2026-11-01T00:00:00Z";
const answer = (thing: string, rank: string, name: string, votes: number, mine = false): Row => ({ thing, pos: 0, rank, item: { author: "dae", made_at, is: { named: { name }, ...((thing === "a" ? { detail: [{ label: "emoji", value: "🥾" }] } : {}) as Record<string, never>) }, counts: { chose: votes }, ...(mine ? { mine: [{ what: "chose", name: "", at: "" }] } : {}) } });
const pollRow = (ends: number, votes: [number, number] = [0, 0], mine = "", author = "dae"): Row => ({
  thing: "p", pos: 1,
  item: { author, made_at, is: { named: { name: "saturday?" }, poll: { ends: new Date(ends).toISOString(), answers: 1, secret: false } }, parts: [answer("b", "2", "draw", votes[1], mine === "b"), answer("a", "1", "walk", votes[0], mine === "a")] },
});
const needs = () => {
  const choose = calls<[string, readonly string[]]>();
  const end = calls<[string]>();
  return { choose, end, n: { voters: () => () => [], choose: choose.run, end: end.run, me: "me", icon } };
};

test("a poll is read from its row, its answers in their order; time left is in its largest unit", () => {
  const p = pollOf(pollRow(0, [2, 1]));
  expect(p?.answers.map((a) => [a.key, a.text, a.emoji, a.votes])).toEqual([["a", "walk", "🥾", 2], ["b", "draw", "", 1]]);
  expect(pollOf({ thing: "m", pos: 0, item: { author: "dae", made_at, is: { said: { body: "no poll" } } } })).toBeNull();
  expect(timeLeft(25 * HOUR, 0, "narrow")).toBe("1d");
  expect(timeLeft(5 * HOUR + 10, 0, "long")).toBe("5 hours");
  expect(timeLeft(90_000, 0, "long")).toBe("2 minutes");
});

test("answers are chosen, then sent; once voted, results show and the vote can be taken back", async () => {
  const { choose, n } = needs();
  const ends = Date.now() + 5 * HOUR;
  const [row, setRow] = createSignal(pollRow(ends));
  const o = pollOptions.decode({ vote: "Vote", change: "Remove Vote", one: "Select one answer" });
  const host = draw(() => poll(o, n).item({ thing: "p", pos: 1, get item() { return row().item; } }));
  expect(texts(host, ".poll-hint")).toEqual(["Select one answer"]);
  await press(host, '[data-key="a"] .poll-choose');
  await press(host, '[data-key="b"] .poll-choose');
  expect([...host.querySelectorAll(".poll-choose")].map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  await press(host, ".poll-vote");
  expect(choose.of).toEqual([["p", ["b"]]]);
  setRow(pollRow(ends, [1, 1], "b"));
  await settled();
  expect(host.querySelector(".poll")?.getAttribute("data-state")).toBe("results");
  expect(host.querySelector('[data-key="b"]')?.hasAttribute("data-mine")).toBe(true);
  expect(texts(host, ".poll-share")).toEqual(["50%", "50%"]);
  expect(texts(host, ".poll-total")).toEqual(["2 votes"]);
  await press(host, ".poll-unvote");
  expect(choose.of.at(-1)).toEqual(["p", []]);
});

test("a poll that's over shows its results and offers no voting; without a vote button a press is the vote; only its author ends it", async () => {
  const { choose, end, n } = needs();
  const over = draw(() => poll(pollOptions.decode({ vote: "Vote", ended: "Poll closed", end: "End" }), n).item(pollRow(Date.now() - HOUR, [1, 0], "", "me")));
  expect(over.querySelector(".poll")?.getAttribute("data-state")).toBe("ended");
  expect(texts(over, ".poll-time")).toEqual(["Poll closed"]);
  expect(over.querySelector(".poll-choose, .poll-vote, .poll-end")).toBeNull();
  const theirs = draw(() => poll(pollOptions.decode({ end: "End" }), n).item(pollRow(Date.now() + HOUR)));
  expect(theirs.querySelector(".poll-end")).toBeNull();
  await press(theirs, '[data-key="a"] .poll-choose');
  expect(choose.of).toEqual([["p", ["a"]]]);
  const own = draw(() => poll(pollOptions.decode({ end: "End" }), n).item(pollRow(Date.now() + HOUR, [0, 0], "", "me")));
  await press(own, ".poll-end");
  expect(end.of).toEqual([["p"]]);
});

test("a refused vote says why, and what was chosen stays", async () => {
  const { choose, n } = needs();
  choose.answer({ ok: false, reason: "This poll is over." });
  const host = draw(() => poll(pollOptions.decode({ vote: "Vote" }), n).item(pollRow(Date.now() + HOUR)));
  await press(host, '[data-key="a"] .poll-choose');
  await press(host, ".poll-vote");
  expect(host.textContent).toContain("This poll is over.");
  expect(host.querySelector('[data-key="a"] .poll-choose')?.getAttribute("aria-checked")).toBe("true");
});

test("a poll's part: in a dialog it asks its own question and posts itself; in place the words written ask it", async () => {
  type Made = Parameters<import("../../ui/modules/poll.tsx").PollComposeNeeds["make"]>;
  const make = calls<Made>();
  const part = pollPart(pollOptions.decode({ question: "Question", surface: "dialog", length: [{ label: "Duration", choices: [{ label: "1 hour", minutes: 60 }], start: 0 }] }), { make: make.run, icon });
  const host = draw(() => <Show when={part.active()}>{part.View(async (text) => { const r = await part.say?.("general", text, {}); if (r?.ok) part.sent(); return r?.ok === true; }, () => undefined)}</Show>);
  part.start();
  await settled();
  const post = () => host.ownerDocument.querySelector<HTMLButtonElement>(".poll-post");
  expect(post()?.disabled).toBe(true);
  await fill(document, ".poll-question-input", "bring what?");
  // Other test files may have left theirs in the document.
  const dialog = post()?.closest(".poll-make") ?? null;
  const fields = [...(dialog?.querySelectorAll<HTMLInputElement>(".poll-answer-input") ?? [])];
  for (const [i, value] of ["thermos", "biscuits"].entries()) {
    const field = fields[i];
    if (field === undefined) throw new Error("no field");
    field.value = value;
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  }
  await settled();
  expect(dialog?.querySelector(".poll-answer-input") ?? null).toBe(fields[0] ?? null);
  const before = Date.now();
  post()?.click();
  await settled();
  const [into, said] = make.of[0] ?? [];
  expect(into).toBe("general");
  expect(said).toMatchObject({ question: "bring what?", text: "", options: ["thermos", "biscuits"], answers: 1 });
  expect(Date.parse(said?.ends ?? "")).toBeGreaterThanOrEqual(before + HOUR);
  expect(part.active()).toBe(false);

  const inline = pollPart(pollOptions.decode({}), { make: make.run, icon });
  inline.start();
  expect(inline.problem()).toBe("Give at least two answers.");
  await inline.say?.("general", "tea or not?", {});
  expect(make.of[1]?.[1].question).toBe("tea or not?");
});
