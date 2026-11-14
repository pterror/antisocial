/** Providing commands through a `provide` function a component was handed, for as long as it lives. */
import { onCleanup } from "solid-js";

type Run = (event?: Event) => unknown;
export type Provide = (id: string, provided: { run: Run; when?: () => boolean }) => () => void;

/** Provides `id` until the computation it's called in is disposed. `run` and `when` read whatever is current when they're called. */
export function useCommand(provide: Provide, id: string, run: Run, when?: () => boolean): void {
  onCleanup(provide(id, { run, when: () => when?.() ?? true }));
}

/** Provides each of a fixed set of commands until the computation it's called in is disposed. */
export function useCommands(provide: Provide, list: readonly (readonly [string, Run])[]): void {
  const stops = list.map(([id, run]) => provide(id, { run }));
  onCleanup(() => {
    for (const s of stops) s();
  });
}
