/** Search in a notebook: every word must be on a page; the pages, each with the lines that have them, leading to the page. */
import { createMemo, createSignal, For, Show } from "solid-js";
import { opt, options } from "../../public/space/options.ts";
import { createPages } from "../../public/space/pages.ts";

export const noteSearchOptions = options({
  label: opt.text("Search notes"),
  /** How many pages are found at once. */
  n: opt.int(50),
});

export type NoteSearchOptions = ReturnType<typeof noteSearchOptions.decode>;

export interface NoteHit {
  page: string;
  /** What's written on it, where the words were found there rather than in its title. */
  text: string | null;
}

export interface NoteSearchNeeds {
  search: (q: { text: string; n: number; cursor?: string }) => Promise<{ hits: readonly NoteHit[]; next: string | null }>;
  /** Pages whose title has the words. */
  named: (words: readonly string[]) => readonly string[];
  nameOf: (page: string) => string;
  linkTo: (page: string) => string;
}

export function noteSearch(o: NoteSearchOptions, n: NoteSearchNeeds) {
  return { draw: () => <NoteSearch o={o} n={n} /> };
}

/** As it's compared: in lower case, without accents. */
const plain = (s: string): string => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
export const wordsIn = (typed: string): string[] => plain(typed).match(/[\p{L}\p{N}_]+/gu) ?? [];

/** How much of a line is shown, in characters, and how much of it before the word that was found. */
const LINE = 180;
const BEFORE = 60;
/** How many lines of one page are shown. */
const LINES = 20;

/** The lines of a text that have any of the words, each cut around the first. */
export function linesWith(text: string, words: readonly string[]): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    if (out.length === LINES) break;
    const lower = plain(line);
    const found = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0);
    if (found.length === 0) continue;
    const from = Math.max(0, Math.min(...found) - BEFORE);
    out.push(`${from > 0 ? "…" : ""}${line.slice(from, from + LINE)}${from + LINE < line.length ? "…" : ""}`);
  }
  return out;
}

function NoteSearch(props: { o: NoteSearchOptions; n: NoteSearchNeeds }) {
  const { o, n } = props;
  const [text, setText] = createSignal("");
  const words = createMemo(() => wordsIn(text()));
  const found = createPages(n.search, (): { text: string; n: number; cursor?: string } | null => (words().length === 0 ? null : { text: text(), n: o.n }));
  const groups = createMemo(() => {
    if (words().length === 0) return null;
    const p = found();
    const out = new Map<string, string[]>(n.named(words()).map((page) => [page, []]));
    // Titles are known here, so they're found at once, and with no connection.
    if (p.state !== "ready") return out.size === 0 ? null : [...out];
    for (const h of p.hits) out.set(h.page, [...(out.get(h.page) ?? []), ...(h.text === null ? [] : linesWith(h.text, words()))]);
    return [...out];
  });
  return (
    <section class="note-search" aria-label={o.label}>
      <input type="search" class="note-search-input" aria-label={o.label} placeholder={o.label} value={text()} onInput={(e) => { setText(e.currentTarget.value); }} />
      <Show when={groups()}>
        {(all) => (
          <p class="note-search-count" role="status">
            {all().length === 0 ? "No matches" : `${String(all().length)} ${all().length === 1 ? "page" : "pages"}`}
          </p>
        )}
      </Show>
      <ul class="note-search-results">
        <For each={groups() ?? []}>
          {([id, lines]) => (
            <li class="note-search-page">
              <a class="note-search-title" href={n.linkTo(id)}>
                {n.nameOf(id) || "Untitled"}
              </a>
              <Show when={lines.length > 0}>
                <ul class="note-search-lines">
                  <For each={lines}>{(l) => <li class="note-search-line">{l}</li>}</For>
                </ul>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
