/**
 * A hook over any paged read whose answers come later: the first page for a question, and more
 * pages by cursor. An answer to a question that has since been replaced is dropped, whenever it
 * arrives, and so is a page asked for under an older question.
 */
import { useEffect, useRef, useState } from "preact/hooks";

export type Paged<H> =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; hits: readonly H[]; more: (() => void) | null; fetching: boolean };

export function usePages<Q extends { cursor?: string }, H>(read: (q: Q) => Promise<{ hits: readonly H[]; next: string | null }>, q: Q | null): Paged<H> {
  const question = q === null ? null : JSON.stringify(q);
  const [out, setOut] = useState<{ asked: string | null; hits: readonly H[]; next: string | null; error: string | null; fetching: boolean; ready: boolean }>({ asked: null, hits: [], next: null, error: null, fetching: false, ready: false });
  const latest = useRef<string | null>(null);
  latest.current = question;
  useEffect(() => {
    if (q === null || question === null) return;
    setOut({ asked: question, hits: [], next: null, error: null, fetching: false, ready: false });
    read(q).then(
      (a) => {
        if (latest.current === question) setOut({ asked: question, hits: a.hits, next: a.next, error: null, fetching: false, ready: true });
      },
      (e: unknown) => {
        if (latest.current === question) setOut({ asked: question, hits: [], next: null, error: e instanceof Error ? e.message : String(e), fetching: false, ready: true });
      },
    );
    // `question` stands for `q`, which is a new object on every render.
  }, [read, question]);
  if (out.asked !== question || !out.ready) return { state: "loading" };
  if (out.error !== null) return { state: "error", message: out.error };
  const cursor = out.next;
  const more =
    cursor === null || q === null
      ? null
      : () => {
          const asked = question;
          setOut((o) => ({ ...o, fetching: true }));
          void read({ ...q, cursor }).then(
            (a) => {
              if (latest.current === asked) setOut((o) => (o.asked === asked ? { ...o, hits: [...o.hits, ...a.hits], next: a.next, fetching: false } : o));
            },
            () => {
              if (latest.current === asked) setOut((o) => ({ ...o, fetching: false }));
            },
          );
        };
  return { state: "ready", hits: out.hits, more, fetching: out.fetching };
}
