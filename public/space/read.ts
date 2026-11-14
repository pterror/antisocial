/**
 * Reads over a module's own read shapes: answers that come later, applied only for the latest
 * question. An answer is kept in a Solid store and reconciled by `id`, so a thing asked again keeps
 * its identity and only what changed in it is drawn again.
 */
import { createComputed, createMemo, createSignal, onCleanup, untrack, type Accessor } from "solid-js";
import { createStore, reconcile } from "solid-js/store";

export type Loaded<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };

/** Tells when answers already given may be out of date, until the returned function is called. */
export type Changes = (listener: () => void) => () => void;

/** A count of the changes `changes` told of, so computations that read can ask again. */
export function createChanges(changes: Changes): Accessor<number> {
  const [v, setV] = createSignal(0);
  onCleanup(
    changes(() => {
      setV((n) => n + 1);
    }),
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

/** The answer held for a question, if one is. */
function heldFor(read: object, question: string): { value: unknown } | undefined {
  const byQuestion = answers.get(read);
  return byQuestion?.has(question) === true ? { value: byQuestion.get(question) } : undefined;
}

/**
 * A loaded value as a store: each new answer is reconciled into the last by `id`, so the same thing
 * stays the same object to whatever draws it. Every store gets its own copy of an answer, since
 * reconciling writes into the objects it holds and answers are shared between reads.
 */
export function createLoaded<T>(): { loaded: Accessor<Loaded<T>>; set: (l: Loaded<T>) => void } {
  const [held, setHeld] = createStore<{ state: Loaded<T>["state"]; message: string; value: unknown }>({ state: "loading", message: "", value: undefined });
  return {
    loaded: () => (held.state === "ready" ? { state: "ready", value: held.value as T } : held.state === "error" ? { state: "error", message: held.message } : { state: "loading" }),
    set: (l) => {
      if (l.state === "ready") {
        const value: unknown = structuredClone(l.value);
        setHeld("value", held.state === "ready" ? reconcile(value, { key: "id", merge: true }) : value);
      }
      setHeld({ state: l.state, message: l.state === "error" ? l.message : "" });
    },
  };
}

/**
 * Asks `read(...args())` whenever the question or the world changes; `args` null asks nothing. An
 * answer to a question that has since been replaced is dropped, whenever it arrives. The last
 * answer this read gave to the same question, if any, is there at once, in the same pass that asks;
 * while a question is asked again, its last answer stays.
 */
export function createRead<A extends readonly (string | number)[], T>(changes: Changes, read: (...args: A) => Promise<T>, args: Accessor<Readonly<A> | null>): Accessor<Loaded<T>> {
  const v = createChanges(changes);
  const out = createLoaded<T>();
  let question: string | null = null;
  let asked = 0;
  createComputed(() => {
    v();
    const a = args();
    untrack(() => {
      const q = a === null ? null : JSON.stringify(a);
      const n = ++asked;
      if (a === null || q === null) {
        question = null;
        out.set({ state: "loading" });
        return;
      }
      if (q !== question || out.loaded().state !== "ready") {
        const held = heldFor(read, q);
        out.set(held === undefined ? { state: "loading" } : { state: "ready", value: held.value as T });
      }
      question = q;
      read(...(a as A)).then(
        (value) => {
          keep(read, q, value);
          if (n === asked) out.set({ state: "ready", value });
        },
        (e: unknown) => {
          if (n === asked) out.set({ state: "error", message: e instanceof Error ? e.message : String(e) });
        },
      );
    });
  });
  return out.loaded;
}

/** A read's value once ready, else null. */
export const readyValue = <T,>(l: Loaded<T>): T | null => (l.state === "ready" ? l.value : null);

/**
 * `next` once it's ready; until then, the last ready value, so a view goes on showing what it
 * showed while the next one loads. Null only before anything was ready.
 */
export function createSettled<T>(next: Accessor<T | null>): Accessor<T | null> {
  let last: T | null = null;
  return createMemo(() => {
    const n = next();
    if (n !== null) last = n;
    return n ?? last;
  });
}
