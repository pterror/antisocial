/** Hooks that provide commands through a `provide` function the component was handed. */
import { useEffect, useRef } from "preact/hooks";

type Run = (event?: Event) => unknown;
export type Provide = (id: string, provided: { run: Run; when?: () => boolean }) => () => void;

/**
 * Provides `id` while the component is mounted. `run` and `when` are read through a ref, so a
 * render with new closures doesn't re-register.
 */
export function useCommand(provide: Provide, id: string, run: Run, when?: () => boolean): void {
  const ref = useRef({ run, when });
  ref.current = { run, when };
  useEffect(
    () =>
      provide(id, {
        run: (e) => ref.current.run(e),
        when: () => ref.current.when?.() ?? true,
      }),
    [provide, id],
  );
}

/** Provides each of a fixed set of commands while the component is mounted. */
export function useCommands(provide: Provide, list: readonly (readonly [string, Run])[]): void {
  const ref = useRef(list);
  ref.current = list;
  const ids = list.map(([id]) => id).join(" ");
  useEffect(() => {
    const stops = ref.current.map(([id], i) => provide(id, { run: (e) => ref.current[i]?.[1](e) }));
    return () => {
      for (const s of stops) s();
    };
  }, [provide, ids]);
}
