/**
 * The shell's side of a navigation's first reads: it counts them, tells when they have all
 * answered, and can stop them.
 */
import type { FirstReads } from "./api.ts";

export interface Navigation {
  reads: FirstReads;
  /** Aborts the first reads still out; what they would have drawn isn't drawn. */
  stop: () => void;
}

/**
 * How long, in ms, to wait for a page to start the reads its answers lead to, as a fallback where
 * frames don't come (a hidden tab). Longer than Preact's own fallback for running effects (100ms).
 */
const QUIET_MS = 200;

/**
 * A navigation's first reads, open until none is out and the page has drawn what the last answer
 * led to without starting another. Then, or on `stop`, `settled` is called once and later reads
 * aren't counted.
 */
export function navigation(settled: () => void): Navigation {
  const abort = new AbortController();
  let open = true;
  let out = 0;
  let check = 0;
  const close = () => {
    if (!open) return;
    open = false;
    settled();
  };
  // Answers are drawn on the next render and the reads they lead to start in effects after the next
  // frame, so the count is looked at again two frames after it reaches zero.
  const quiet = () => {
    const mine = ++check;
    let done = false;
    const look = () => {
      if (done) return;
      done = true;
      if (mine === check && out === 0) close();
    };
    requestAnimationFrame(() => requestAnimationFrame(look));
    setTimeout(look, QUIET_MS);
  };
  const reads: FirstReads = {
    read: <T>(start: (signal?: AbortSignal) => Promise<T>): Promise<T> => {
      if (!open) return start();
      out++;
      check++;
      return start(abort.signal).then(
        (value) => {
          if (--out === 0) quiet();
          return value;
        },
        (e: unknown) => {
          if (--out === 0) quiet();
          if (abort.signal.aborted) return new Promise<T>(() => undefined);
          throw e;
        },
      );
    },
  };
  quiet();
  return {
    reads,
    stop: () => {
      abort.abort();
      close();
    },
  };
}
