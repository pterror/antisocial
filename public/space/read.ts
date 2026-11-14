/** Hooks over a module's own read shapes: answers that come later, applied only for the latest question. */
import { useEffect, useRef, useState } from "preact/hooks";

export type Loaded<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };

/** Tells when answers already given may be out of date, until the returned function is called. */
export type Changes = (listener: () => void) => () => void;

/** Bumps on every change `changes` tells of, so effects that read can ask again. */
export function useChanges(changes: Changes): number {
  const [v, setV] = useState(0);
  useEffect(
    () =>
      changes(() => {
        setV((n) => n + 1);
      }),
    [changes],
  );
  return v;
}

/** The latest answer to each question of each read, so a question asked again is drawn at once. */
const answers = new WeakMap<object, Map<string, unknown>>();
/** How many answers are kept per read; the oldest asked is dropped first. */
const KEPT = 200;

function keep(read: object, question: string, value: unknown): void {
  let byQuestion = answers.get(read);
  if (byQuestion === undefined) {
    byQuestion = new Map();
    answers.set(read, byQuestion);
  }
  byQuestion.delete(question);
  byQuestion.set(question, value);
  if (byQuestion.size > KEPT) byQuestion.delete(byQuestion.keys().next().value ?? "");
}

/**
 * Asks `read(...args)` whenever the question or the world changes; `args` null asks nothing. An
 * answer to a question that has since been replaced is dropped, whenever it arrives. The last
 * answer this read gave to the same question, if any, is drawn in the same render that asks.
 */
export function useRead<A extends readonly (string | number)[], T>(changes: Changes, read: (...args: A) => Promise<T>, args: A | null): Loaded<T> {
  const v = useChanges(changes);
  const question = args === null ? null : JSON.stringify(args);
  const [out, setOut] = useState<{ read: object; question: string | null; loaded: Loaded<T> }>({ read, question: null, loaded: { state: "loading" } });
  useEffect(() => {
    if (args === null || question === null) return;
    let latest = true;
    read(...args).then(
      (value) => {
        keep(read, question, value);
        if (latest) setOut({ read, question, loaded: { state: "ready", value } });
      },
      (e: unknown) => {
        if (latest) setOut({ read, question, loaded: { state: "error", message: e instanceof Error ? e.message : String(e) } });
      },
    );
    return () => {
      latest = false;
    };
    // `question` stands for `args`, which is a new array on every render.
  }, [read, question, v]);
  if (out.read === read && out.question === question && out.loaded.state !== "loading") return out.loaded;
  const held = question === null ? undefined : answers.get(read);
  return question !== null && held?.has(question) === true ? { state: "ready", value: held.get(question) as T } : { state: "loading" };
}

/**
 * `next` once it's ready; until then, the last ready value this hook returned, so a view goes on
 * showing what it showed while the next one loads. Loading only before anything was ready.
 */
export function useSettled<T>(next: T | null): T | null {
  const last = useRef<T | null>(null);
  if (next !== null) last.current = next;
  return next ?? last.current;
}

