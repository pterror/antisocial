/**
 * The app's commands: the definitions it collected from every module that brings some, and what
 * each does at runtime, provided by whatever is on screen that can do it. A command applies only
 * while something provides it.
 */

export interface CommandDef {
  id: string;
  label: string;
  category: string;
  keys: readonly string[];
  /** Also runs while text is typed into a field or editor. */
  typing?: boolean;
  /** Left out of the palette: commands that only make sense as a key in a particular place. */
  paletteHidden?: boolean;
}

export interface Provided {
  /** Returning false leaves the key to whatever else would take it. */
  run: (event?: Event) => unknown;
  when?: () => boolean;
}

export interface Commands {
  defs: readonly CommandDef[];
  /** keybinds' schema: label, category and default bindings per id. */
  schema: Readonly<Record<string, CommandDef>>;
  /** Makes `id` do `provided` until the returned function is called; the newest provider that applies runs. */
  provide: (id: string, provided: Provided) => () => void;
  applies: (id: string) => boolean;
  /** Runs `id`; false when nothing provides it or its provider declined. */
  run: (id: string, event?: Event) => boolean;
  /** Hears when what is provided changes (whether a command applies may change on its own too). */
  watch: (listener: () => void) => () => void;
}

const same = (a: CommandDef, b: CommandDef) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The commands of the definitions given. Two modules that bring the same command each declare it,
 * and their definitions must agree.
 */
export function commandSet(given: readonly CommandDef[]): Commands {
  const schema: Record<string, CommandDef> = {};
  for (const d of given) {
    const had = Object.hasOwn(schema, d.id) ? schema[d.id] : undefined;
    if (had !== undefined && !same(had, d)) throw new Error(`command ${d.id} is declared twice, differently`);
    schema[d.id] = d;
  }
  const providers = new Map<string, Provided[]>();
  const listeners = new Set<() => void>();
  const tell = () => {
    for (const l of listeners) l();
  };
  const current = (id: string): Provided | undefined => {
    const list = providers.get(id) ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      if (p && (p.when?.() ?? true)) return p;
    }
    return undefined;
  };
  return {
    defs: Object.values(schema),
    schema,
    provide(id, provided) {
      providers.set(id, [...(providers.get(id) ?? []), provided]);
      tell();
      return () => {
        providers.set(
          id,
          (providers.get(id) ?? []).filter((p) => p !== provided),
        );
        tell();
      };
    },
    applies: (id) => current(id) !== undefined,
    run(id, event) {
      const p = current(id);
      if (!p) return false;
      return p.run(event) !== false;
    },
    watch(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
