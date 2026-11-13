/** Hooks over a module's own read shapes: answers that come later, applied only for the latest question. */
import { useEffect, useState } from "preact/hooks";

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

/**
 * Asks `read(...args)` whenever the question or the world changes; `args` null asks nothing. An
 * answer to a question that has since been replaced is dropped, whenever it arrives.
 */
export function useRead<A extends readonly (string | number)[], T>(changes: Changes, read: (...args: A) => Promise<T>, args: A | null): Loaded<T> {
  const v = useChanges(changes);
  const [out, setOut] = useState<Loaded<T>>({ state: "loading" });
  const question = args === null ? null : JSON.stringify(args);
  useEffect(() => {
    if (args === null) return;
    let latest = true;
    read(...args).then(
      (value) => {
        if (latest) setOut({ state: "ready", value });
      },
      (e: unknown) => {
        if (latest) setOut({ state: "error", message: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      latest = false;
    };
    // `question` stands for `args`, which is a new array on every render.
  }, [read, question, v]);
  return out;
}
