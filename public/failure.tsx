/**
 * An action's failure, said where the action was taken. A failure is kept under a key until the
 * next attempt under that key answers, and only the answer to the latest attempt is kept. A
 * component's own failures have a key of its own; actions taken away from their control (a key
 * press, a double-click) name a key the control's component also reads, so it says them.
 */
import { createEffect, createSignal, on, onCleanup, Show, type Accessor, type JSX } from "solid-js";
import { speak } from "./live.ts";

/** What an action answers: done, or failed with a reason in plain words. */
export type Answered = { ok: true } | { ok: false; reason: string };

const failures = new Map<string, string>();
const latest = new Map<string, number>();
const listeners = new Map<string, Set<() => void>>();
let attempts = 0;
let keys = 0;

function said(key: string, reason: string | null): void {
  if (reason === null && !failures.has(key)) return;
  if (reason === null) failures.delete(key);
  else failures.set(key, reason);
  for (const fn of listeners.get(key) ?? []) fn();
}

/** Runs an attempt under `key`, keeping its failure there. A thrown failure is kept as its message. */
export async function attempt<T extends Answered>(key: string, run: Promise<T>): Promise<T | { ok: false; reason: string }> {
  const n = ++attempts;
  latest.set(key, n);
  said(key, null);
  let out: T | { ok: false; reason: string };
  try {
    out = await run;
  } catch (e) {
    out = { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
  if (latest.get(key) === n) {
    latest.delete(key);
    if (!out.ok) said(key, out.reason);
  }
  return out;
}

/** Whether a failure is being said beside what caused it. */
export const isSaid = (reason: string): boolean => [...failures].some(([k, r]) => r === reason && listeners.has(k));

export interface Failure {
  failed: Accessor<string | null>;
  attempt: <T extends Answered>(run: Promise<T>) => Promise<T | { ok: false; reason: string }>;
  clear: () => void;
}

/** The failure kept under `key` (a key of the caller's own when none is given), a way to attempt under it, and to stop saying it. */
export function useFailure(key?: string): Failure {
  const k = key ?? `own:${String(++keys)}`;
  const [failed, setFailed] = createSignal<string | null>(failures.get(k) ?? null);
  const set = listeners.get(k) ?? new Set();
  const fn = () => {
    setFailed(failures.get(k) ?? null);
  };
  set.add(fn);
  listeners.set(k, set);
  onCleanup(() => {
    set.delete(fn);
    if (set.size === 0) listeners.delete(k);
    if (key === undefined) failures.delete(k);
  });
  return { failed, attempt: (run) => attempt(k, run), clear: () => { said(k, null); } };
}

/** A kept failure, drawn beside the control that caused it. */
export function Failed(props: { reason: string | null }) {
  return (
    <Show when={props.reason}>
      {(reason) => (
        <span class="problem" role="alert" data-failed="">
          {reason()}
        </span>
      )}
    </Show>
  );
}

/**
 * What an action came to, drawn beside the control by `children` while there is something to say,
 * and said to assistive technology each time it changes (a live region drawn with its words is often
 * not heard; `speak` says it from one that's already there).
 */
export function Said(props: { text: string | null; children: (text: string) => JSX.Element }) {
  createEffect(on(() => props.text, (t) => { if (t !== null) speak(t); }));
  return <Show when={props.text} keyed>{(t) => props.children(t)}</Show>;
}

/**
 * Saves a field's committed value under `attempt`. The field shows what the node holds, so a save
 * that fails puts that back in it, with the failure said beside it.
 */
export function saveField(attempt: (run: Promise<Answered>) => Promise<{ ok: boolean }>, act: () => Promise<Answered>, field: HTMLInputElement | HTMLTextAreaElement, held: () => string): Promise<boolean> {
  return attempt(act()).then((out) => {
    if (!out.ok) field.value = held();
    return out.ok;
  });
}
