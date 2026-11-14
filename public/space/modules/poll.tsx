/**
 * Polls: answers people choose among until a time, each person counted once. A poll is a part of an
 * item, the prop the options name (`poll`): a question of its own or none (then the item's words ask
 * it), its answers, when it ends and how many answers one person may choose. Every module that reads
 * the part decodes it here; nothing else knows it.
 *
 * A vote is a mark in the item whose value is the chosen answers' keys, space-separated; an empty
 * value takes the vote back. Each person's latest mark counts, so a changed vote replaces the one
 * before. Nothing stops a reader marking after the end: the results count only marks whose ops claim
 * a time before it, so a late mark is in the item but not in the results. The counts are of the marks
 * this device holds (CORE-FINDINGS 3).
 */
import { createSignal, For, Index, onCleanup, Show, type JSX } from "solid-js";
import { mark } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { textOf, type Thing } from "../../things.ts";
import { Bad, opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";
import { createMenu } from "../../menu.ts";
import { roving } from "../../roving.ts";
import { ReactionPicker } from "../picker.tsx";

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
  /** The prop the poll is kept in on its item, and the prop votes mark. */
  prop: opt.text("poll"),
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
export const decodePoll = (o: Obj): PollOptions => pollOptions.decode(o);

export interface Answer {
  key: string;
  text: string;
  emoji: string;
}

export interface Poll {
  question: string;
  answers: Answer[];
  /** When voting ends, ms since the epoch. */
  ends: number;
  /** How many answers one person may choose. */
  max: number;
}

/** The poll an item carries in `prop`, or null where it carries none or one that doesn't decode. */
export function pollOf(item: Thing, prop: string): Poll | null {
  const raw = item.props?.[prop];
  if (!isObj(raw) || !Array.isArray(raw.answers) || typeof raw.ends !== "number") return null;
  const answers: Answer[] = [];
  for (const a of raw.answers) {
    if (!isObj(a) || typeof a.key !== "string" || a.key === "" || /\s/.test(a.key) || typeof a.text !== "string") return null;
    answers.push({ key: a.key, text: a.text, emoji: typeof a.emoji === "string" ? a.emoji : "" });
  }
  const max = typeof raw.max === "number" && raw.max >= 1 ? Math.floor(raw.max) : 1;
  return { question: typeof raw.question === "string" ? raw.question : "", answers, ends: raw.ends, max };
}

/** A vote's chosen keys, from its mark's value. */
export const chosen = (value: string): string[] => value.split(" ").filter((k) => k !== "");

export interface Voter {
  id: string;
  name: string;
  value: string;
}

/** Each answer's voters and share of everyone who voted (0-100), from each person's latest vote. */
export function results(poll: Poll, votes: readonly Voter[]): { key: string; voters: Voter[]; share: number }[] {
  return poll.answers.map((a) => {
    const voters = votes.filter((v) => chosen(v.value).includes(a.key));
    return { key: a.key, voters, share: votes.length === 0 ? 0 : Math.round((voters.length / votes.length) * 100) };
  });
}

/** How long is left before `ends`, in the largest whole unit, rounded up below an hour. */
export function timeLeft(ends: number, now: number, units: PollOptions["units"]): string {
  const minutes = Math.max(0, (ends - now) / 60_000);
  const [value, unit] = minutes >= DAY ? [Math.floor(minutes / DAY), "day"] : minutes >= 60 ? [Math.floor(minutes / 60), "hour"] : [Math.max(1, Math.ceil(minutes)), "minute"];
  return new Intl.NumberFormat(undefined, { style: "unit", unit, unitDisplay: units }).format(value);
}

const plural = (words: readonly string[], n: number) => (words[n === 1 ? 0 : 1] ?? words[0] ?? "").replace("{n}", String(n));

export interface PollNeeds {
  changes: (listener: () => void) => () => void;
  /** Each person's latest mark of `prop` in `item` among those claiming a time before `before` (ms). */
  voters: (item: string, prop: string, before: number) => Promise<Voter[]>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function poll(o: PollOptions, n: PollNeeds) {
  return {
    item: (item: Thing) => (
      <Show when={pollOf(item, o.prop)}>
        {(p) => <PollView o={o} n={n} item={item} poll={p()} />}
      </Show>
    ),
  };
}

/** The time now, again every `every` ms while drawn. */
function createNow(every: number): () => number {
  const [now, setNow] = createSignal(Date.now());
  const t = setInterval(() => { setNow(Date.now()); }, every);
  onCleanup(() => { clearInterval(t); });
  return now;
}

function PollView(props: { o: PollOptions; n: PollNeeds; item: Thing; poll: Poll }) {
  const { o, n } = props;
  const now = createNow(30_000);
  const ended = () => now() >= props.poll.ends;
  const read = createRead(n.changes, n.voters, () => [props.item.id, o.prop, props.poll.ends]);
  const votes = () => readyValue(read()) ?? [];
  const mine = () => chosen(votes().find((v) => v.id === n.me())?.value ?? "");
  const [picked, setPicked] = createSignal<string[]>([]);
  const [peeking, setPeeking] = createSignal(false);
  const [who, setWho] = createSignal<string | null>(null);
  const voting = useFailure();
  const showing = () => ended() || mine().length > 0 || peeking();
  const tally = () => results(props.poll, votes());
  const send = (keys: string[]) => void voting.attempt(n.act(mark(props.item.id, o.prop, keys.join(" ")))).then((out) => {
    if (out.ok) {
      setPicked([]);
      setPeeking(false);
    }
  });
  const pick = (key: string) => {
    if (o.vote === null) {
      send([key]);
      return;
    }
    const was = picked();
    setPicked(was.includes(key) ? was.filter((k) => k !== key) : props.poll.max === 1 ? [key] : was.length < props.poll.max ? [...was, key] : was);
  };
  const end = () => void voting.attempt(n.act({ do: "set", scope: props.item.id, prop: o.prop, value: { ...(props.item.props?.[o.prop] as Obj), ends: Date.now() } }));
  const hint = () => (props.poll.max === 1 ? o.one : o.many);
  return (
    <div role="group" class="poll" data-state={ended() ? "ended" : showing() ? "results" : "open"} data-max={props.poll.max} aria-label={props.poll.question !== "" ? props.poll.question : textOf(props.item) || "Poll"}>
      <Show when={props.poll.question !== "" || hint() !== null}>
        <header class="poll-head">
          <Show when={props.poll.question !== ""}>
            <p class="poll-question">{props.poll.question}</p>
          </Show>
          <Show when={hint()}>{(h) => <p class="poll-hint">{h()}</p>}</Show>
        </header>
      </Show>
      <ul class="poll-answers" role={showing() ? undefined : props.poll.max === 1 ? "radiogroup" : "group"} aria-label={showing() ? undefined : "Answers"} ref={(el) => { onCleanup(roving(el, { items: '[role="radio"]', orientation: "vertical", select: true })); }}>
        <For each={props.poll.answers}>
          {(a) => {
            const r = () => tally().find((x) => x.key === a.key) ?? { key: a.key, voters: [], share: 0 };
            const leads = () => tally().every((x) => x.voters.length <= r().voters.length) && r().voters.length > 0;
            return (
              <li role={showing() ? undefined : "none"} class="poll-answer" data-key={a.key} data-mine={mine().includes(a.key) ? "" : undefined} data-leads={showing() && leads() ? "" : undefined} style={{ "--share": `${String(r().share)}%` }}>
                <Show
                  when={showing()}
                  fallback={
                    <button type="button" class="poll-choose" role={props.poll.max === 1 ? "radio" : "checkbox"} aria-checked={picked().includes(a.key)} onClick={() => { pick(a.key); }}>
                      <Show when={a.emoji !== ""}>
                        <span class="poll-emoji">{a.emoji}</span>
                      </Show>
                      <span class="poll-text">{a.text}</span>
                      <span class="poll-mark" aria-hidden="true" />
                    </button>
                  }
                >
                  <div class="poll-result">
                    <span class="poll-bar" aria-hidden="true" />
                    <Show when={a.emoji !== ""}>
                      <span class="poll-emoji">{a.emoji}</span>
                    </Show>
                    <span class="poll-text">{a.text}</span>
                    <Show when={mine().includes(a.key)}>{n.icon("check", "Your vote")}</Show>
                    <span class="poll-count">{plural(o.votes, r().voters.length)}</span>
                    <span class="poll-share">{r().share}%</span>
                  </div>
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
      <footer class="poll-foot">
        <Show when={o.voters} fallback={<span class="poll-total">{plural(o.votes, votes().length)}</span>}>
          <button type="button" class="poll-total" onClick={() => { setWho(props.poll.answers[0]?.key ?? null); }}>
            {plural(o.votes, votes().length)}
          </button>
        </Show>
        <span class="poll-time">{ended() ? o.ended : o.left.replace("{time}", timeLeft(props.poll.ends, now(), o.units))}</span>
        <Show when={!ended() && mine().length === 0 && o.peek !== null}>
          <button type="button" class="poll-peek" onClick={() => { setPeeking(!peeking()); }}>
            {peeking() ? o.back : o.peek}
          </button>
        </Show>
        <Show when={!ended() && mine().length > 0 ? o.change : null}>
          {(label) => (
            <button type="button" class="poll-unvote" onClick={() => { send([]); }}>
              {label()}
            </button>
          )}
        </Show>
        <Show when={!ended() && props.item.owner?.id === n.me() ? o.end : null}>
          {(label) => (
            <button type="button" class="poll-end" onClick={end}>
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
        {(key) => (
          <Modal label="Poll results" class="poll-voters" onClose={() => { setWho(null); }}>
            <h2 class="poll-voters-title">{props.poll.question !== "" ? props.poll.question : textOf(props.item)}</h2>
            <div class="poll-voters-body">
              <ul class="poll-voters-answers" role="tablist" aria-label="Answers">
                <For each={props.poll.answers}>
                  {(a) => (
                    <li>
                      <button type="button" role="tab" aria-selected={key() === a.key} onClick={() => { setWho(a.key); }}>
                        <Show when={a.emoji !== ""}>
                          <span class="poll-emoji">{a.emoji}</span>
                        </Show>
                        <span class="poll-text">{a.text}</span>
                        <span class="poll-count">{tally().find((x) => x.key === a.key)?.voters.length ?? 0}</span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <ul class="poll-voters-list" role="tabpanel">
                <For each={tally().find((x) => x.key === key())?.voters ?? []} fallback={<li class="empty">No one chose this.</li>}>
                  {(v) => <li class="poll-voter">{v.name}</li>}
                </For>
              </ul>
            </div>
          </Modal>
        )}
      </Show>
    </div>
  );
}

/** What the composer's part needs: only icons; what it makes is posted by the composer. */
export interface PollComposeNeeds {
  icon: (meaning: string, label?: string) => JSX.Element;
}

/**
 * Making a poll from a composer: the answers, how long it runs, and whether more than one answer may
 * be chosen; with a question of its own where the options give one. Shaped as the composer's parts
 * are (`ComposerPart` in composer.tsx); the app hands it to the composer.
 */
export function pollPart(o: PollOptions, n: PollComposeNeeds) {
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
    props: (): Record<string, Json> => {
      const list = filled();
      return {
        [o.prop]: {
          ...(o.question === null ? {} : { question: question().trim() }),
          answers: list.map((a, i) => ({ key: String(i), text: a.text.trim(), ...(a.emoji === "" ? {} : { emoji: a.emoji }) })),
          ends: Date.now() + minutes() * 60_000,
          max: multiple() ? list.length : 1,
        },
      };
    },
    problem,
    sent: () => {
      setActive(false);
      reset();
    },
    View: (send: (text: string) => Promise<boolean>) =>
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
