/**
 * Polls: answers people choose among until a time. The question is the poll's name, or where it has
 * none, the words said with it; its answers are parts of it, each counting who chose it.
 */
import { createMemo, createSignal, For, Index, onCleanup, Show, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { roving } from "../../public/roving.ts";
import { Bad, opt, options, type Obj } from "../../public/space/options.ts";
import { ReactionPicker } from "../../public/space/picker.tsx";
import { Modal } from "../../public/space/surface.tsx";
import { called, count, facts, mine, parts, words } from "../item.ts";
import type { ComposerPart } from "./composer.tsx";

/** One select of a poll's length; the poll runs the sum of what each select chose. */
export interface LengthChoice {
  label: string;
  choices: { label: string; minutes: number }[];
  /** The choice selected at first, by index. */
  start: number;
}

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function lengthsOf(v: Json | undefined): LengthChoice[] {
  if (!Array.isArray(v)) throw new Bad("length must be a list of selects");
  return v.map((s) => {
    if (!isObj(s) || typeof s.label !== "string" || !Array.isArray(s.choices)) throw new Bad("each length select needs a label and choices");
    const choices = s.choices.map((c) => {
      if (!isObj(c) || typeof c.label !== "string" || typeof c.minutes !== "number" || c.minutes < 0) throw new Bad("each length choice needs a label and minutes");
      return { label: c.label, minutes: c.minutes };
    });
    const start = typeof s.start === "number" && Number.isInteger(s.start) && s.start >= 0 && s.start < choices.length ? s.start : 0;
    return { label: s.label, choices, start };
  });
}

const DAY = 24 * 60;

export const pollOptions = options({
  /** Making one: how many answers at most, how long each may be. */
  answers: opt.int(4),
  answerLength: opt.int(25),
  /** The label of the poll's own question; none: the item's words ask it. */
  question: opt.textOrNone(),
  questionLength: opt.int(300),
  asking: opt.text("What question do you want to ask?"),
  /** The heading over the answers being made, if any. */
  answersLabel: opt.textOrNone(),
  /** Whether each answer may carry an emoji. */
  emoji: opt.bool(false),
  /** The label of the choice letting voters pick more than one answer; none: one each. */
  multiple: opt.textOrNone(),
  /** The selects choosing how long it runs. */
  length: opt.json([{ label: "Poll length", choices: [{ label: "1 day", minutes: DAY }], start: 0 }], lengthsOf),
  /** Made in place under the field, or in a dialog of its own that posts it. */
  surface: opt.choice(["inline", "dialog"] as const, "inline"),
  start: opt.text("Poll"),
  title: opt.text("Create a poll"),
  /** `{n}` is the answer's place, from 1. */
  placeholder: opt.text("Choice {n}"),
  add: opt.text("Add a choice"),
  /** The label of taking the poll off what's being written; none: it's left by choosing another kind. */
  remove: opt.textOrNone(),
  post: opt.text("Post"),
  /** Voting: the label of the button sending what's chosen; none: choosing an answer votes. */
  vote: opt.textOrNone(),
  /** The label of taking one's vote back; none: a vote stands. */
  change: opt.textOrNone(),
  /** The label of seeing the results before voting; none: they show once voted or ended. */
  peek: opt.textOrNone(),
  back: opt.text("Go back to vote"),
  /** The label of ending it early, offered to its author; none: it runs its length. */
  end: opt.textOrNone(),
  /** Whether the vote count opens who chose each answer. */
  voters: opt.bool(false),
  one: opt.textOrNone(),
  many: opt.textOrNone(),
  /** One vote and more, `{n}` the count. */
  votes: opt.texts(["{n} vote", "{n} votes"]),
  /** `{time}` is how long is left. */
  left: opt.text("{time} left"),
  ended: opt.text("Final results"),
  /** How long is left, as Intl writes units: "narrow" (23h) or "long" (23 hours). */
  units: opt.choice(["narrow", "short", "long"] as const, "long"),
});

export type PollOptions = ReturnType<typeof pollOptions.decode>;

export interface Answer {
  key: Key;
  text: string;
  emoji: string;
  /** How many chose it. */
  votes: number;
  mine: boolean;
}

export interface Poll {
  question: string;
  answers: Answer[];
  /** When voting ends, in ms; null for never. */
  ends: number | null;
  /** How many answers one person may choose. */
  max: number;
  /** Nobody is told who chose what. */
  secret: boolean;
}

/** The poll an item is, or null. */
export function pollOf(row: Row): Poll | null {
  const p = row.item?.is?.poll;
  if (p === undefined) return null;
  const answers = parts(row.item)
    .filter((a) => a.rank != null)
    .toSorted((a, b) => ((a.rank ?? "") < (b.rank ?? "") ? -1 : 1))
    .map(({ thing, item }): Answer => {
      const emoji = facts(item, "detail").find((d) => d.label === "emoji")?.value;
      return { key: thing, text: called(item), emoji: typeof emoji === "string" ? emoji : "", votes: count(item, "chose"), mine: mine(item, "chose").length > 0 };
    });
  return { question: called(row.item), answers, ends: typeof p.ends === "string" ? Date.parse(p.ends) : null, max: typeof p.answers === "number" ? p.answers : 1, secret: p.secret === true };
}

/** Of all the votes given, how much of them this many is, 0 to 100. */
const share = (votes: number, all: number): number => (all === 0 ? 0 : Math.round((votes / all) * 100));

/** How long is left before `ends`, in the largest whole unit, rounded up below an hour. */
export function timeLeft(ends: number, now: number, units: PollOptions["units"]): string {
  const minutes = Math.max(0, (ends - now) / 60_000);
  const [value, unit] = minutes >= DAY ? [Math.floor(minutes / DAY), "day"] : minutes >= 60 ? [Math.floor(minutes / 60), "hour"] : [Math.max(1, Math.ceil(minutes)), "minute"];
  return new Intl.NumberFormat(undefined, { style: "unit", unit, unitDisplay: units }).format(value);
}

const plural = (words: readonly string[], n: number) => (words[n === 1 ? 0 : 1] ?? words[0] ?? "").replace("{n}", String(n));

export interface PollNeeds {
  /** Who chose an answer, kept up to date while it's drawn. */
  voters: (answer: Key) => () => readonly { id: Key; name: string }[];
  /** Chooses these and no others; none takes the vote back. */
  choose: (poll: Key, answers: readonly Key[]) => Promise<Answered>;
  end: (poll: Key) => Promise<Answered>;
  me: Key;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function poll(o: PollOptions, n: PollNeeds) {
  return {
    item: (row: Row) => <Show when={pollOf(row)}>{(p) => <PollView o={o} n={n} row={row} poll={p()} />}</Show>,
  };
}

/** The time now, again every `every` ms while drawn. */
function createNow(every: number): () => number {
  const [now, setNow] = createSignal(Date.now());
  const t = setInterval(() => { setNow(Date.now()); }, every);
  onCleanup(() => { clearInterval(t); });
  return now;
}

function PollView(props: { o: PollOptions; n: PollNeeds; row: Row; poll: Poll }) {
  const { o, n } = props;
  const now = createNow(30_000);
  // Ending it says so at once, though `now` was read a while before.
  const ended = () => { now(); return props.poll.ends !== null && Date.now() >= props.poll.ends; };
  const answers = () => props.poll.answers;
  /** A row for each answer, which stays while its votes change. */
  const keys = createMemo(() => answers().map((a) => a.key), [], { equals: (a, b) => a.length === b.length && a.every((k, i) => k === b[i]) });
  const byKey = (key: Key) => () => answers().find((a) => a.key === key) ?? { key, text: "", emoji: "", votes: 0, mine: false };
  const all = () => answers().reduce((sum, a) => sum + a.votes, 0);
  const most = () => Math.max(...answers().map((a) => a.votes));
  const voted = () => answers().some((a) => a.mine);
  const [picked, setPicked] = createSignal<Key[]>([]);
  const [peeking, setPeeking] = createSignal(false);
  const [who, setWho] = createSignal<Key | null>(null);
  const voting = useFailure();
  const showing = () => ended() || voted() || peeking();
  const question = () => props.poll.question || words(props.row.item);
  // Its answers have no keys to choose them by until the server has it.
  const sending = () => props.row.waiting !== undefined;
  const send = (chosen: Key[]) => void voting.attempt(n.choose(props.row.thing, chosen)).then((out) => {
    if (out.ok) {
      setPicked([]);
      setPeeking(false);
    }
  });
  const pick = (key: Key) => {
    if (o.vote === null) {
      send([key]);
      return;
    }
    const was = picked();
    setPicked(was.includes(key) ? was.filter((k) => k !== key) : props.poll.max === 1 ? [key] : was.length < props.poll.max ? [...was, key] : was);
  };
  const hint = () => (props.poll.max === 1 ? o.one : o.many);
  return (
    <div role="group" class="poll" data-state={ended() ? "ended" : showing() ? "results" : "open"} data-max={props.poll.max} aria-label={question() || "Poll"}>
      <Show when={props.poll.question !== "" || hint() !== null}>
        <header class="poll-head">
          <Show when={props.poll.question !== ""}>
            <p class="poll-question">{props.poll.question}</p>
          </Show>
          <Show when={hint()}>{(h) => <p class="poll-hint">{h()}</p>}</Show>
        </header>
      </Show>
      <ul class="poll-answers" role={showing() ? undefined : props.poll.max === 1 ? "radiogroup" : "group"} aria-label={showing() ? undefined : "Answers"} ref={(el) => { onCleanup(roving(el, { items: '[role="radio"]', orientation: "vertical", select: true })); }}>
        <For each={keys()}>
          {(key) => {
            const a = byKey(key);
            return (
              <li role={showing() ? undefined : "none"} class="poll-answer" data-key={key} data-mine={a().mine ? "" : undefined} data-leads={showing() && a().votes > 0 && a().votes === most() ? "" : undefined} style={{ "--share": `${String(share(a().votes, all()))}%` }}>
                <Show
                  when={showing()}
                  fallback={
                    <button type="button" class="poll-choose" role={props.poll.max === 1 ? "radio" : "checkbox"} aria-checked={picked().includes(key)} disabled={sending()} onClick={() => { pick(key); }}>
                      <Show when={a().emoji !== ""}>
                        <span class="poll-emoji">{a().emoji}</span>
                      </Show>
                      <span class="poll-text">{a().text}</span>
                      <span class="poll-mark" aria-hidden="true" />
                    </button>
                  }
                >
                  <div class="poll-result">
                    <span class="poll-bar" aria-hidden="true" />
                    <Show when={a().emoji !== ""}>
                      <span class="poll-emoji">{a().emoji}</span>
                    </Show>
                    <span class="poll-text">{a().text}</span>
                    <Show when={a().mine}>{n.icon("check", "Your vote")}</Show>
                    <span class="poll-count">{plural(o.votes, a().votes)}</span>
                    <span class="poll-share">{share(a().votes, all())}%</span>
                  </div>
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
      <footer class="poll-foot">
        <Show when={o.voters && !props.poll.secret} fallback={<span class="poll-total">{plural(o.votes, all())}</span>}>
          <button type="button" class="poll-total" onClick={() => { setWho(answers()[0]?.key ?? null); }}>
            {plural(o.votes, all())}
          </button>
        </Show>
        <Show when={props.poll.ends}>{(ends) => <span class="poll-time">{ended() ? o.ended : o.left.replace("{time}", timeLeft(ends(), now(), o.units))}</span>}</Show>
        <Show when={!ended() && !voted() && o.peek !== null}>
          <button type="button" class="poll-peek" onClick={() => { setPeeking(!peeking()); }}>
            {peeking() ? o.back : o.peek}
          </button>
        </Show>
        <Show when={!ended() && voted() ? o.change : null}>
          {(label) => (
            <button type="button" class="poll-unvote" onClick={() => { send([]); }}>
              {label()}
            </button>
          )}
        </Show>
        <Show when={!ended() && props.row.item?.author === n.me ? o.end : null}>
          {(label) => (
            <button type="button" class="poll-end" onClick={() => void voting.attempt(n.end(props.row.thing))}>
              {label()}
            </button>
          )}
        </Show>
        <Show when={!showing() ? o.vote : null}>
          {(label) => (
            <button type="button" class="poll-vote" disabled={picked().length === 0} onClick={() => { send(picked()); }}>
              {label()}
            </button>
          )}
        </Show>
      </footer>
      <Failed reason={voting.failed()} />
      <Show when={who()}>
        {(key) => <Voters n={n} question={question()} answers={answers()} key={key()} choose={setWho} />}
      </Show>
    </div>
  );
}

/** Who chose each answer, one answer at a time. */
function Voters(props: { n: PollNeeds; question: string; answers: readonly Answer[]; key: Key; choose: (key: Key | null) => void }) {
  return (
    <Modal label="Poll results" class="poll-voters" onClose={() => { props.choose(null); }}>
      <h2 class="poll-voters-title">{props.question}</h2>
      <div class="poll-voters-body">
        <ul class="poll-voters-answers" role="tablist" aria-label="Answers">
          <For each={props.answers}>
            {(a) => (
              <li>
                <button type="button" role="tab" aria-selected={props.key === a.key} onClick={() => { props.choose(a.key); }}>
                  <Show when={a.emoji !== ""}>
                    <span class="poll-emoji">{a.emoji}</span>
                  </Show>
                  <span class="poll-text">{a.text}</span>
                  <span class="poll-count">{a.votes}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
        <ul class="poll-voters-list" role="tabpanel">
          <Show when={props.key} keyed>
            {(key) => {
              const people = props.n.voters(key);
              return (
                <For each={people()} fallback={<li class="empty">No one chose this.</li>}>
                  {(v) => <li class="poll-voter">{v.name}</li>}
                </For>
              );
            }}
          </Show>
        </ul>
      </div>
    </Modal>
  );
}

export interface PollComposeNeeds {
  /** Makes one of these in a place, with what goes along with anything said there. */
  make: (into: Key, poll: { question: string; text?: string; options: string[]; emojis: string[]; answers: number; ends: string }, more: Readonly<Record<string, Json>>) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/**
 * Making a poll from a composer: the answers, how long it runs, and whether more than one answer may
 * be chosen; with a question of its own where the options give one, else the words written ask it.
 */
export function pollPart(o: PollOptions, n: PollComposeNeeds): ComposerPart {
  const [active, setActive] = createSignal(false);
  const [question, setQuestion] = createSignal("");
  const blank = () => [{ text: "", emoji: "" }, { text: "", emoji: "" }];
  const [answers, setAnswers] = createSignal<{ text: string; emoji: string }[]>(blank());
  const [length, setLength] = createSignal(o.length.map((s) => s.start));
  const [multiple, setMultiple] = createSignal(false);
  const reset = () => {
    setQuestion("");
    setAnswers(blank());
    setLength(o.length.map((s) => s.start));
    setMultiple(false);
  };
  const minutes = () => o.length.reduce((sum, s, i) => sum + (s.choices[length()[i] ?? s.start]?.minutes ?? 0), 0);
  const filled = () => answers().filter((a) => a.text.trim() !== "");
  const setAnswer = (i: number, patch: Partial<{ text: string; emoji: string }>) => {
    setAnswers(answers().map((a, j) => (j === i ? { ...a, ...patch } : a)));
  };
  const noEnter = (e: KeyboardEvent) => {
    if (e.key === "Enter") e.preventDefault();
  };
  const multipleChoice = () => (
    <Show when={o.multiple}>
      {(label) => (
        <label class="poll-multiple">
          <input type="checkbox" checked={multiple()} onChange={(e) => { setMultiple(e.currentTarget.checked); }} /> {label()}
        </label>
      )}
    </Show>
  );
  const fields = () => (
    <>
      <Show when={o.question}>
        {(label) => (
          <label class="poll-field">
            <span class="poll-field-label">{label()}</span>
            <input ref={(el) => { queueMicrotask(() => { el.focus(); }); }} class="poll-question-input" value={question()} maxLength={o.questionLength} placeholder={o.asking} onInput={(e) => { setQuestion(e.currentTarget.value); }} onKeyDown={noEnter} />
          </label>
        )}
      </Show>
      <fieldset class="poll-make-answers">
        <Show when={o.answersLabel}>{(l) => <legend class="poll-field-label">{l()}</legend>}</Show>
        {/* By place, so typing in an answer keeps its field. */}
        <Index each={answers()}>
          {(a, i) => (
            <div class="poll-make-answer">
              <Show when={o.emoji}>
                <EmojiChoice value={a().emoji} icon={n.icon} onPick={(v) => { setAnswer(i, { emoji: v }); }} />
              </Show>
              <input class="poll-answer-input" value={a().text} maxLength={o.answerLength} placeholder={o.placeholder.replace("{n}", String(i + 1))} aria-label={o.placeholder.replace("{n}", String(i + 1))} onInput={(e) => { setAnswer(i, { text: e.currentTarget.value }); }} onKeyDown={noEnter} />
              <Show when={answers().length > 2}>
                <button type="button" class="poll-answer-remove" onClick={() => { setAnswers(answers().filter((_, j) => j !== i)); }}>
                  {n.icon("trash", "Remove this answer")}
                </button>
              </Show>
            </div>
          )}
        </Index>
        <Show when={answers().length < o.answers}>
          <button type="button" class="poll-answer-add" onClick={() => { setAnswers([...answers(), { text: "", emoji: "" }]); }}>
            {n.icon("add")} {o.add}
          </button>
        </Show>
      </fieldset>
      <div class="poll-length" role="group" aria-label="How long it runs">
        <For each={o.length}>
          {(s, i) => (
            <label class="poll-field">
              <span class="poll-field-label">{s.label}</span>
              <select
                class="poll-length-select"
                value={String(length()[i()] ?? s.start)}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  setLength(length().map((x, j) => (j === i() ? v : x)));
                }}
              >
                <For each={s.choices}>{(c, j) => <option value={String(j())}>{c.label}</option>}</For>
              </select>
            </label>
          )}
        </For>
      </div>
      <Show when={o.surface === "inline"}>{multipleChoice()}</Show>
    </>
  );
  const problem = () => {
    if (o.question !== null && question().trim() === "") return "Ask a question first.";
    if (filled().length < 2) return "Give at least two answers.";
    if (minutes() <= 0) return "Choose how long it runs.";
    return null;
  };
  return {
    name: "poll",
    label: o.start,
    icon: "poll",
    active,
    start: () => { setActive(true); },
    stop: () => {
      setActive(false);
      reset();
    },
    say: (into, text, { name, ...more }) => {
      const list = filled();
      return n.make(into, {
        // Under a title of its own, that's what's asked, and the words are what more there is to say.
        ...(o.question !== null ? { question: question().trim(), text } : typeof name === "string" ? { question: name, text } : { question: text }),
        options: list.map((a) => a.text.trim()),
        emojis: list.map((a) => a.emoji),
        answers: multiple() ? list.length : 1,
        ends: new Date(Date.now() + minutes() * 60_000).toISOString(),
      }, more);
    },
    problem,
    sent: () => {
      setActive(false);
      reset();
    },
    View: (send) =>
      o.surface === "dialog" ? (
        <Modal label={o.title} class="poll-make" onClose={() => { setActive(false); }}>
          <header class="poll-make-head">
            <h2 class="poll-make-title">{o.title}</h2>
            <button type="button" class="close" onClick={() => { setActive(false); }}>
              {n.icon("close", "Close")}
            </button>
          </header>
          <div class="poll-make-body">{fields()}</div>
          <footer class="poll-make-foot">
            {multipleChoice()}
            <button type="button" class="poll-post" disabled={problem() !== null} title={problem() ?? undefined} onClick={() => void send("")}>
              {o.post}
            </button>
          </footer>
        </Modal>
      ) : (
        <div class="poll-make" data-surface="inline">
          {fields()}
          <Show when={o.remove}>
            {(label) => (
              <button
                type="button"
                class="poll-remove"
                onClick={() => {
                  setActive(false);
                  reset();
                }}
              >
                {label()}
              </button>
            )}
          </Show>
        </div>
      ),
  };
}

/** An answer's emoji: a button showing it, opening the emoji picker. */
function EmojiChoice(props: { value: string; icon: PollComposeNeeds["icon"]; onPick: (v: string) => void }) {
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  return (
    <span class="poll-emoji-choice">
      <button ref={menu.button} type="button" class="poll-emoji-open" aria-haspopup="dialog" aria-expanded={menu.open()} aria-label="Choose an emoji" onClick={() => { menu.toggle(); }}>
        {props.value === "" ? props.icon("emoji") : props.value}
      </button>
      <ReactionPicker panel={menu.panel} open={menu.open()} values={[]} any custom={[]} mine={props.value} onPick={(v) => { menu.set(false); props.onPick(String(v)); }} />
    </span>
  );
}
