/**
 * The look editor's undo history: every state of the stylesheet text, kept in the browser so undo
 * and redo work after a reload and past a publish. One history per sheet (`key`), stored whole on
 * every change.
 *
 * Changes made one after another in one gesture (a drag, typing a word) share a `group`; a change
 * in the same group as the one before replaces it instead of adding a step, until `close()` is
 * called or another group comes.
 */

/** Where histories are kept: the parts of `Storage` this uses. Writes may throw (quota, private mode); they are then lost, not fatal. */
export interface Keep {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface HistoryState {
  past: readonly string[];
  present: string;
  future: readonly string[];
  /** The published text this history last saw, to tell on open whether it changed elsewhere. */
  published: string;
}

const LIMIT = 200;

export interface History {
  get: () => HistoryState;
  watch: (listener: () => void) => () => void;
  change: (text: string, group?: string) => void;
  close: () => void;
  undo: () => void;
  redo: () => void;
  published: (text: string) => void;
}

function read(keep: Keep, key: string): HistoryState | null {
  try {
    const raw = keep.getItem(key);
    if (raw === null) return null;
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null) return null;
    const o = v as Record<string, unknown>;
    const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every((s) => typeof s === "string");
    if (!strings(o.past) || !strings(o.future) || typeof o.present !== "string" || typeof o.published !== "string") return null;
    return { past: o.past, present: o.present, future: o.future, published: o.published };
  } catch {
    return null;
  }
}

/**
 * The history for `key`, starting at `published`. A kept history whose published text is still
 * `published` carries on where it was. One that saw another published text (someone published
 * from elsewhere) carries on with `published` as a new step, so undo still reaches the old draft.
 */
export function history(keep: Keep, key: string, published: string): History {
  const kept = read(keep, key);
  let state: HistoryState =
    kept === null
      ? { past: [], present: published, future: [], published }
      : kept.published === published || kept.present === published
        ? { ...kept, published }
        : { past: [...kept.past, kept.present].slice(-LIMIT), present: published, future: [], published };
  let group: string | undefined;
  const listeners = new Set<() => void>();
  const save = () => {
    try {
      keep.setItem(key, JSON.stringify(state));
    } catch {
      // Not kept; the history still works until the page closes.
    }
  };
  const set = (next: HistoryState) => {
    state = next;
    save();
    for (const l of listeners) l();
  };
  save();
  return {
    get: () => state,
    watch: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    change: (text, g) => {
      if (text === state.present) return;
      const joins = g !== undefined && g === group && state.past.length > 0;
      group = g;
      set({ ...state, past: joins ? state.past : [...state.past, state.present].slice(-LIMIT), present: text, future: [] });
    },
    close: () => {
      group = undefined;
    },
    undo: () => {
      group = undefined;
      const prev = state.past.at(-1);
      if (prev === undefined) return;
      set({ ...state, past: state.past.slice(0, -1), present: prev, future: [state.present, ...state.future] });
    },
    redo: () => {
      group = undefined;
      const [next, ...rest] = state.future;
      if (next === undefined) return;
      set({ ...state, past: [...state.past, state.present], present: next, future: rest });
    },
    published: (text) => {
      set({ ...state, published: text });
    },
  };
}
