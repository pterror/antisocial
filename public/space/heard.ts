/** Telling listeners when something read reactively changes: an overlay's `watch` over what it draws from. A helper library. */
import { createEffect, on, type Accessor } from "solid-js";

/** A `watch(listener) → stop` that calls every listener each time `value` changes after the first time it's read. */
export function watchOf(value: Accessor<unknown>): (listener: () => void) => () => void {
  const listeners = new Set<() => void>();
  createEffect(on(value, () => { for (const l of listeners) l(); }, { defer: true }));
  return (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
}
