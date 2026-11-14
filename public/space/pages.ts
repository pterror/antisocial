/**
 * Any paged read whose answers come later: the first page for a question, and more pages by cursor.
 * An answer to a question that has since been replaced is dropped, whenever it arrives, and so is a
 * page asked for under an older question.
 */
import { createComputed, createSignal, untrack, type Accessor } from "solid-js";

export type Paged<H> =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; hits: readonly H[]; more: (() => void) | null; fetching: boolean };

export function createPages<Q extends { cursor?: string }, H>(read: (q: Q) => Promise<{ hits: readonly H[]; next: string | null }>, q: Accessor<Q | null>): Accessor<Paged<H>> {
  const [out, setOut] = createSignal<Paged<H>>({ state: "loading" });
  let latest: string | null = null;
  createComputed(() => {
    const asked = q();
    untrack(() => {
      const question = asked === null ? null : JSON.stringify(asked);
      if (question === latest) return;
      latest = question;
      setOut({ state: "loading" });
      if (asked === null || question === null) return;
      const answer = (hits: readonly H[], next: string | null) => {
        const more =
          next === null
            ? null
            : () => {
                setOut((o) => (o.state === "ready" ? { ...o, fetching: true } : o));
                read({ ...asked, cursor: next }).then(
                  (a) => {
                    if (latest === question) answer([...hits, ...a.hits], a.next);
                  },
                  () => {
                    if (latest === question) setOut((o) => (o.state === "ready" ? { ...o, fetching: false } : o));
                  },
                );
              };
        setOut({ state: "ready", hits, more, fetching: false });
      };
      read(asked).then(
        (a) => {
          if (latest === question) answer(a.hits, a.next);
        },
        (e: unknown) => {
          if (latest === question) setOut({ state: "error", message: e instanceof Error ? e.message : String(e) });
        },
      );
    });
  });
  return out;
}
