/**
 * Every shortcut goes through one keybinds instance over the command registry, with the person's
 * rebindings laid over the defaults and kept in localStorage.
 */
import { bindingStore, bound, formatKey, formatSteps, keybinds, localStorageBindings, symbols } from "@pterror/interact-keybinds";
import type { Command } from "@pterror/interact-keybinds/keybinds";
import { applies, COMMAND_IDS, COMMANDS, runCommand, type CommandDef, type CommandId } from "./commands.ts";

export const overrides = bindingStore(localStorageBindings("antisocial:keys"));

/** The registry as keybinds' schema: label, category and default bindings per id. */
export const schema: Readonly<Record<CommandId, CommandDef>> = COMMANDS;

/** The options settings and the recorder must share with the listener, so what is recorded is what is heard. */
export const SYNTAX = [symbols()];

/** The bindings in effect for one command. */
export function keysOf(id: CommandId): readonly string[] {
  return bound(schema, overrides.get())[id]?.keys ?? [];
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
 * Listens until the returned function is called. Capture phase, so keys the registry has a
 * command for (Enter to send, $mod+b) reach it before the focused editor's own keymap; a command
 * that doesn't apply leaves the key alone.
 */
export function listenKeys(): () => void {
  let stop: () => void = () => undefined;
  const listen = () => {
    stop();
    const now = bound(schema, overrides.get());
    const commands: Command[] = COMMAND_IDS.map((id) => ({
      keys: now[id]?.keys ?? [],
      typing: COMMANDS[id].typing === true,
      when: () => !paused() && applies(id),
      run: (event) => runCommand(id, event),
    }));
    stop = keybinds(commands, { capture: true, syntax: SYNTAX });
  };
  listen();
  const unwatch = overrides.watch(listen);
  return () => {
    unwatch();
    stop();
  };
}
