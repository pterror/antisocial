/**
 * The real browser's history, kept as a record of the shell's tabs (DECISIONS-PROVISIONAL Round 16).
 *
 * The rule:
 * - Every real entry the shell makes stands for one tab's position in its own history,
 *   `{ tab, index }`, at that position's real URL (`realPath`).
 * - The real entry the browser is on always stands for the active tab's current position, so the
 *   real address bar shows what the shell's does.
 * - Navigating in the active tab pushes a real entry. Switching tabs, closing one, or a page
 *   replacing its address replaces the current entry: a browser adds no history for those.
 * - The shell's Back and Forward go back or forward in the real history when the entry there is
 *   the tab's previous or next position; otherwise they move the tab and replace the current entry.
 * - The real Back and Forward bring back the tab and position the entry stands for, switching to
 *   that tab if another is active. An entry for a tab that is gone opens its address in the active
 *   tab, in place of its current position. An entry the shell didn't make (one typed into the real
 *   address bar) opens its address in a new tab.
 *
 * Where the Navigation API is, the entries next to the current one are read from it; elsewhere, from
 * a copy of the entries this shell made, kept for the real tab's session.
 */

export interface Entry {
  tab: number;
  index: number;
}

interface Stamp extends Entry {
  shell: "antisocial";
  /** Its place in the kept copy. */
  at: number;
}

export interface RealHistory {
  write: (e: Entry, path: string, how: "push" | "replace") => void;
  /** What the real entry `by` steps away stands for, if the shell made it. */
  neighbour: (by: -1 | 1) => Entry | null;
  go: (by: number) => void;
  /** What the current real entry stands for, if the shell made it. */
  current: () => Entry | null;
  /** Hears the real Back and Forward, and any traversal: the entry, or null for one the shell didn't make. */
  traversed: (listener: (e: Entry | null) => void) => () => void;
}

/** The shape of a browser this needs: its tabs' histories and which is active. */
export interface Tabs {
  tabs: readonly { id: number; history: readonly string[]; index: number }[];
  active: number;
}

const KEPT = "antisocial:entries";

function stampOf(v: unknown): Stamp | null {
  if (typeof v !== "object" || v === null) return null;
  const s = v as Partial<Stamp>;
  return s.shell === "antisocial" && typeof s.tab === "number" && typeof s.index === "number" && typeof s.at === "number" ? (s as Stamp) : null;
}

/** The Navigation API, where the browser has it; typed here as far as this uses it. */
interface NavigationLike {
  entries: () => readonly { index: number; getState: () => unknown }[];
  currentEntry: { index: number } | null;
  updateCurrentEntry: (o: { state: unknown }) => void;
}

export function realHistory(w: Window): RealHistory {
  const nav = (w as Window & { navigation?: NavigationLike }).navigation;
  const kept = (): Entry[] => {
    try {
      const v: unknown = JSON.parse(w.sessionStorage.getItem(KEPT) ?? "[]");
      return Array.isArray(v) ? (v as Entry[]) : [];
    } catch {
      return [];
    }
  };
  const keep = (entries: Entry[]) => {
    try {
      w.sessionStorage.setItem(KEPT, JSON.stringify(entries));
    } catch {
      // Without storage, neighbours come from the Navigation API alone, or aren't known.
    }
  };
  const here = (): Stamp | null => stampOf(w.history.state);
  return {
    write: (e, path, how) => {
      const now = here();
      const entries = kept();
      const at = how === "push" ? (now === null ? entries.length : now.at + 1) : (now?.at ?? entries.length);
      const entry = { tab: e.tab, index: e.index };
      const next = how === "push" ? [...entries.slice(0, at), entry] : [...entries.slice(0, at), entry, ...entries.slice(at + 1)];
      keep(next);
      const stamp: Stamp = { shell: "antisocial", tab: e.tab, index: e.index, at };
      if (how === "push") w.history.pushState(stamp, "", path);
      else w.history.replaceState(stamp, "", path);
      nav?.updateCurrentEntry({ state: stamp });
    },
    neighbour: (by) => {
      if (nav?.currentEntry) {
        const i = nav.currentEntry.index + by;
        const s = stampOf(nav.entries().find((x) => x.index === i)?.getState());
        return s === null ? null : { tab: s.tab, index: s.index };
      }
      const now = here();
      const e = now === null ? undefined : kept()[now.at + by];
      return e ?? null;
    },
    go: (by) => {
      w.history.go(by);
    },
    current: () => {
      const s = here();
      return s === null ? null : { tab: s.tab, index: s.index };
    },
    traversed: (listener) => {
      const heard = (ev: PopStateEvent) => {
        const s = stampOf(ev.state);
        listener(s === null ? null : { tab: s.tab, index: s.index });
      };
      w.addEventListener("popstate", heard);
      return () => {
        w.removeEventListener("popstate", heard);
      };
    },
  };
}

/** What a traversal to `e` (at `address`) does to the tabs, by the rule above, and whether the entry must be rewritten. */
export function traverse<S extends Tabs>(s: S, e: Entry | null, address: string, open: (s: S, address: string) => S, put: (s: S, address: string) => S): { state: S; rewrite: boolean } {
  if (e === null) return { state: open(s, address), rewrite: true };
  const tab = s.tabs.find((t) => t.id === e.tab);
  if (!tab) return { state: put(s, address), rewrite: true };
  const index = Math.max(0, Math.min(tab.history.length, e.index));
  const history = index < tab.history.length && tab.history[index] === address ? tab.history : [...tab.history.slice(0, index), address, ...tab.history.slice(index + 1)];
  return { state: { ...s, active: tab.id, tabs: s.tabs.map((t) => (t.id === tab.id ? { ...t, history, index } : t)) }, rewrite: history !== tab.history || index !== e.index };
}

/**
 * The browser a real URL opens: the one kept for this real tab if there is one (a reload), with the
 * entry's tab at its position; with an address the entry doesn't stand for, a tab already at that
 * page (an OIDC return to the account tab) is brought to it, or else it opens in a new tab; with no
 * browser kept, `fresh` gives one, holding only that address if there is one.
 */
export function arrive<S extends Tabs>(kept: S | null, e: Entry | null, address: string | null, fresh: (address: string | null) => S, open: (s: S, address: string) => S): S {
  if (kept === null) return fresh(address);
  if (address === null) return kept;
  const tab = e === null ? undefined : kept.tabs.find((t) => t.id === e.tab);
  if (tab && e !== null && tab.history[e.index] === address) return { ...kept, active: tab.id, tabs: kept.tabs.map((t) => (t.id === tab.id ? { ...t, index: e.index } : t)) };
  const page = (a: string) => a.split("#")[0];
  const same = kept.tabs.find((t) => page(t.history[t.index] ?? "") === page(address));
  if (same) return { ...kept, active: same.id, tabs: kept.tabs.map((t) => (t.id === same.id ? { ...t, history: t.history.map((h, i) => (i === t.index ? address : h)) } : t)) };
  return open(kept, address);
}
