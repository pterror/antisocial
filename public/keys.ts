/**
 * Every shortcut goes through one keybinds instance over the app's commands, with the person's
 * rebindings laid over the defaults and kept in localStorage.
 */
import { bindingStore, bound, formatKey, formatSteps, keybinds, localStorageBindings, symbols } from "@pterror/interact-keybinds";
import type { Command } from "@pterror/interact-keybinds/keybinds";
import type { Commands } from "./commands.ts";

export const overrides = bindingStore(localStorageBindings("antisocial:keys"));

/** The options settings and the recorder must share with the listener, so what is recorded is what is heard. */
export const SYNTAX = [symbols()];

/** The bindings in effect for one command. */
export function keysOf(commands: Commands, id: string): readonly string[] {
  return bound(commands.schema, overrides.get())[id]?.keys ?? [];
}

/** A binding as the keys to show, one `<kbd>` each ("Ctrl", "K"). */
export function shown(binding: string): readonly string[] {
  return formatSteps(binding, (step) => formatKey(step));
}

const pauses = new Set<() => boolean>();

/**
 * Silences every command while `test` holds, until the returned function is called: a key being
 * recorded as a new binding is not a command.
 */
export function pauseWhile(test: () => boolean): () => void {
  pauses.add(test);
  return () => {
    pauses.delete(test);
  };
}

const paused = (): boolean => [...pauses].some((t) => t());

/**
 * Listens until the returned function is called. Capture phase, so keys there is a command for
 * (Enter to send, $mod+b) reach it before the focused editor's own keymap; a command that doesn't
 * apply leaves the key alone. `within`: only the keys pressed in this element, for these commands.
 */
export function listenKeys(commands: Commands, within?: { element: HTMLElement; ids: readonly string[] }): () => void {
  let stop: () => void = () => undefined;
  const listen = () => {
    stop();
    const now = bound(commands.schema, overrides.get());
    const list: Command[] = commands.defs.filter((d) => within?.ids.includes(d.id) ?? true).map(({ id, typing }) => ({
      keys: now[id]?.keys ?? [],
      typing: typing === true,
      when: () => !paused() && commands.applies(id),
      run: (event) => commands.run(id, event),
    }));
    stop = keybinds(list, { capture: true, syntax: SYNTAX, ...(within === undefined ? {} : { target: within.element }) });
  };
  listen();
  const unwatch = overrides.watch(listen);
  return () => {
    unwatch();
    stop();
  };
}

/** Providing commands, each one's first binding in effect as the keys to show, and the icons for an editor's tools. */
export function editorKeys(commands: Commands, icon?: (meaning: string, label?: string) => Element): { provide: Commands["provide"]; listen: (element: HTMLElement, ids: readonly string[]) => () => void; keysOf: (id: string) => readonly string[] | undefined; icon?: (meaning: string, label?: string) => Element } {
  return {
    provide: commands.provide,
    listen: (element, ids) => listenKeys(commands, { element, ids }),
    ...(icon === undefined ? {} : { icon }),
    keysOf: (id) => {
      const first = keysOf(commands, id)[0];
      return first === undefined ? undefined : shown(first);
    },
  };
}
