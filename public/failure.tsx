/**
 * An action's failure, said where the action was taken. A failure is kept under a key until the
 * next attempt under that key answers, and only the answer to the latest attempt is kept. A
 * component's own failures have a key of its own; actions taken away from their control (a key
 * press, a double-click) name a key the control's component also reads, so it says them.
 */
import { useEffect, useMemo, useState } from "preact/hooks";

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

/** The failure kept under `key` (a key of the component's own when none is given), a way to attempt under it, and to stop saying it. */
export function useFailure(key?: string): { failed: string | null; attempt: <T extends Answered>(run: Promise<T>) => Promise<T | { ok: false; reason: string }>; clear: () => void } {
  const own = useMemo(() => `own:${String(++keys)}`, []);
  const k = key ?? own;
  const [, redraw] = useState(0);
  useEffect(() => {
    const set = listeners.get(k) ?? new Set();
    const fn = () => {
      redraw((v) => v + 1);
    };
    set.add(fn);
    listeners.set(k, set);
    return () => {
      set.delete(fn);
      if (set.size === 0) listeners.delete(k);
      if (key === undefined) failures.delete(k);
    };
  }, [k]);
  return { failed: failures.get(k) ?? null, attempt: (run) => attempt(k, run), clear: () => { said(k, null); } };
}

/** A kept failure, drawn beside the control that caused it. */
export function Failed(props: { reason: string | null }) {
  if (props.reason === null) return null;
  return (
    <span class="problem" role="alert" data-failed="">
      {props.reason}
    </span>
  );
}
