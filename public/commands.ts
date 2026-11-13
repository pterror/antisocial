/**
 * Every command anyone can run, in one registry that keybinds, the cheatsheet, the settings page,
 * the palette and menus all read. A command is declared once here with its default bindings; what
 * it does is provided at runtime by whatever is on screen that can do it, and it applies only
 * while something provides it.
 */
import { useEffect, useRef } from "preact/hooks";

export interface CommandDef {
  label: string;
  category: string;
  keys: readonly string[];
  /** Also runs while text is typed into a field or editor. */
  typing?: boolean;
  /** Left out of the palette: commands that only make sense as a key in a particular place. */
  paletteHidden?: boolean;
}

/**
 * Ctrl+T, Ctrl+W, Ctrl+N and Ctrl+Shift+P are reserved by Firefox (`reserved="true"` in
 * browser/base/content/browser-sets.inc); Chromium's list wasn't read, and Ctrl+Tab is believed
 * reserved in both. Each command on one of those also has a default a page can receive.
 */
const DEFS = {
  "tab.new": { label: "New tab", category: "Browser", keys: ["$mod+t", "alt+n"], typing: true },
  "tab.close": { label: "Close tab", category: "Browser", keys: ["$mod+w", "alt+w"], typing: true },
  "tab.next": { label: "Next tab", category: "Browser", keys: ["ctrl+Tab", "alt+PageDown"], typing: true },
  "tab.previous": { label: "Previous tab", category: "Browser", keys: ["ctrl+shift+Tab", "alt+PageUp"], typing: true },
  "tab.moveLeft": { label: "Move tab left", category: "Browser", keys: ["$mod+shift+PageUp"], typing: true },
  "tab.moveRight": { label: "Move tab right", category: "Browser", keys: ["$mod+shift+PageDown"], typing: true },
  "address.focus": { label: "Go to address", category: "Browser", keys: ["$mod+l"], typing: true },
  "history.back": { label: "Back", category: "Browser", keys: ["alt+ArrowLeft"] },
  "history.forward": { label: "Forward", category: "Browser", keys: ["alt+ArrowRight"] },
  "palette.open": { label: "Command palette", category: "General", keys: ["$mod+k"], typing: true },
  "cheatsheet.open": { label: "Keyboard shortcuts", category: "General", keys: ["?"] },
  "settings.keys": { label: "Keyboard settings", category: "General", keys: [] },
  "app.timeline": { label: "Open murmur", category: "Go to", keys: [] },
  "app.chat": { label: "Open porch", category: "Go to", keys: [] },
  "app.forum": { label: "Open thicket", category: "Go to", keys: [] },
  "app.photos": { label: "Open glimpse", category: "Go to", keys: [] },
  "app.notes": { label: "Open loam", category: "Go to", keys: [] },
  "feed.next": { label: "Next post", category: "Timeline", keys: ["j"] },
  "feed.previous": { label: "Previous post", category: "Timeline", keys: ["k"] },
  "feed.compose": { label: "New post", category: "Timeline", keys: ["n"] },
  "feed.like": { label: "Like post", category: "Timeline", keys: ["l"] },
  "feed.reply": { label: "Reply to post", category: "Timeline", keys: ["r"] },
  "chat.nextChannel": { label: "Next channel", category: "Chat", keys: ["alt+ArrowDown"], typing: true },
  "chat.previousChannel": { label: "Previous channel", category: "Chat", keys: ["alt+ArrowUp"], typing: true },
  "panel.close": { label: "Close panel", category: "General", keys: ["Escape"], typing: true, paletteHidden: true },
  "viewer.next": { label: "Next photo", category: "Photos", keys: ["ArrowRight"], paletteHidden: true },
  "viewer.previous": { label: "Previous photo", category: "Photos", keys: ["ArrowLeft"], paletteHidden: true },
  "compose.submit": { label: "Send or post", category: "Writing", keys: ["$mod+Enter"], typing: true, paletteHidden: true },
  "compose.enter": { label: "Send (chat) or new block (notes)", category: "Writing", keys: ["Enter"], typing: true, paletteHidden: true },
  "format.bold": { label: "Bold", category: "Writing", keys: ["$mod+b"], typing: true, paletteHidden: true },
  "format.italic": { label: "Italic", category: "Writing", keys: ["$mod+i"], typing: true, paletteHidden: true },
  "format.strike": { label: "Strikethrough", category: "Writing", keys: ["$mod+shift+x"], typing: true, paletteHidden: true },
  "format.code": { label: "Inline code", category: "Writing", keys: ["$mod+e"], typing: true, paletteHidden: true },
  "format.link": { label: "Link", category: "Writing", keys: ["$mod+shift+u"], typing: true, paletteHidden: true },
  "format.quote": { label: "Quote", category: "Writing", keys: ["$mod+shift+period"], typing: true, paletteHidden: true },
  "format.list": { label: "List", category: "Writing", keys: ["$mod+shift+digit8"], typing: true, paletteHidden: true },
} as const satisfies Record<string, CommandDef>;

export type CommandId = keyof typeof DEFS;

export const COMMANDS: Readonly<Record<CommandId, CommandDef>> = DEFS;

export const COMMAND_IDS = Object.keys(COMMANDS) as CommandId[];

export interface Provided {
  /** Returning false leaves the key to whatever else would take it. */
  run: (event?: Event) => unknown;
  when?: () => boolean;
}

/** Providers per command, latest last: the newest one that applies runs. */
const providers = new Map<CommandId, Provided[]>();
const listeners = new Set<() => void>();

function tell(): void {
  for (const l of listeners) l();
}

/** Makes `id` do `provided` until the returned function is called. */
export function provide(id: CommandId, provided: Provided): () => void {
  const list = providers.get(id) ?? [];
  list.push(provided);
  providers.set(id, list);
  tell();
  return () => {
    const now = providers.get(id) ?? [];
    providers.set(
      id,
      now.filter((p) => p !== provided),
    );
    tell();
  };
}

function current(id: CommandId): Provided | undefined {
  const list = providers.get(id) ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    if (p && (p.when?.() ?? true)) return p;
  }
  return undefined;
}

export function applies(id: CommandId): boolean {
  return current(id) !== undefined;
}

/** Runs `id`; false when nothing provides it or its provider declined. */
export function runCommand(id: CommandId, event?: Event): boolean {
  const p = current(id);
  if (!p) return false;
  return p.run(event) !== false;
}

/** Hears when what is provided changes (whether a command applies may change on its own too). */
export function watchCommands(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Provides each of a fixed set of commands while the component is mounted. */
export function useCommands(list: readonly (readonly [CommandId, Provided["run"]])[]): void {
  const ref = useRef(list);
  ref.current = list;
  const ids = list.map(([id]) => id).join(" ");
  useEffect(() => {
    const stops = ref.current.map(([id], i) => provide(id, { run: (e) => ref.current[i]?.[1](e) }));
    return () => {
      for (const s of stops) s();
    };
  }, [ids]);
}

/**
 * Provides `id` while the component is mounted. `run` and `when` are read through a ref, so a
 * render with new closures doesn't re-register.
 */
export function useCommand(id: CommandId, run: Provided["run"], when?: () => boolean): void {
  const ref = useRef({ run, when });
  ref.current = { run, when };
  useEffect(
    () =>
      provide(id, {
        run: (e) => ref.current.run(e),
        when: () => ref.current.when?.() ?? true,
      }),
    [id],
  );
}
