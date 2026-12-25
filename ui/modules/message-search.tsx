/**
 * A chat's message search box, with filters typed as words: `from:` a person's handle, `in:` a
 * channel's name. Typing a filter's start offers the filters. Submitting sets the query the results
 * panel shows.
 */
import { createSignal, For, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";
import { useCommand, type Provide } from "../../public/use-command.ts";
import type { Query } from "../compose.tsx";

export const messageSearchOptions = options({ label: opt.text("Search") });

export type MessageSearchOptions = ReturnType<typeof messageSearchOptions.decode>;

/** What was typed, read into words and filters still naming people and channels as typed. */
export interface Parsed {
  words: string;
  from: string[];
  in: string[];
}

export function parseFilters(typed: string): Parsed {
  const out: Parsed = { words: "", from: [], in: [] };
  const words: string[] = [];
  for (const part of typed.trim().split(/\s+/)) {
    const m = /^(from|in):[@#]?(.+)$/i.exec(part);
    const value = m?.[2]?.toLowerCase() ?? "";
    if (m === null) words.push(part);
    else if (m[1]?.toLowerCase() === "from") out.from.push(value);
    else out.in.push(value);
  }
  out.words = words.join(" ");
  return out;
}

export const messageSearchCommands = [{ id: "chat.search", label: "Search messages", category: "Chat", keys: ["$mod+f"], typing: true }] as const;

export interface MessageSearchNeeds {
  /** The query the results show, null for none. */
  query: { get: () => Query | null; set: (q: Query | null) => void };
  /** A person by their handle. */
  person: (handle: string) => Promise<Key | null>;
  /** The channels of the space searched; none where it has none. */
  channels: () => readonly { id: Key; name: string }[];
  provide: Provide;
}

const FILTERS = [
  { key: "from:", hint: "user" },
  { key: "in:", hint: "channel" },
];

export function messageSearch(o: MessageSearchOptions, n: MessageSearchNeeds) {
  return { draw: () => <MessageSearch o={o} n={n} /> };
}

function MessageSearch(props: { o: MessageSearchOptions; n: MessageSearchNeeds }) {
  const { o, n } = props;
  const [text, setText] = createSignal("");
  const [focused, setFocused] = createSignal(false);
  const [problem, setProblem] = createSignal<string | null>(null);
  let input: HTMLInputElement | undefined;
  useCommand(n.provide, "chat.search", (e) => {
    e?.preventDefault();
    input?.focus();
  });
  const last = () => text().split(/\s+/).pop() ?? "";
  const offered = () => (focused() ? FILTERS.filter((s) => (s.key !== "in:" || n.channels().length > 0) && s.key.startsWith(last().toLowerCase()) && s.key !== last().toLowerCase()) : []);
  const submit = async () => {
    const p = parseFilters(text());
    const channels = p.in.map((name) => ({ name, id: n.channels().find((c) => c.name.toLowerCase() === name)?.id ?? null }));
    const [handle, second] = p.from;
    const by = handle === undefined ? null : await n.person(handle);
    const unknown = [...(handle !== undefined && by === null ? [`from:${handle}`] : []), ...channels.filter((c) => c.id === null).map((c) => `in:${c.name}`)];
    const wrong = unknown.length > 0 ? `Not found: ${unknown.join(", ")}` : second !== undefined ? "Search for one person's messages at a time." : p.words === "" ? "Add a word to search for." : null;
    setProblem(wrong);
    if (wrong === null) n.query.set({ text: p.words, by, in: channels.length === 0 ? null : channels.flatMap((c) => c.id ?? []) });
  };
  return (
    <div class="message-search">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (text().trim() !== "") void submit();
        }}
      >
        <input
          ref={input}
          type="search"
          class="message-search-input"
          aria-label={o.label}
          placeholder={o.label}
          value={text()}
          autocomplete="off"
          aria-invalid={problem() !== null}
          onInput={(e) => { setText(e.currentTarget.value); }}
          onFocus={() => { setFocused(true); }}
          onBlur={() => { setTimeout(() => { setFocused(false); }, 150); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setText("");
              n.query.set(null);
            }
          }}
        />
      </form>
      <Show when={problem()}>
        {(p) => (
          <p class="message-search-problem" role="alert">
            {p()}
          </p>
        )}
      </Show>
      <Show when={offered().length > 0}>
        <ul class="message-search-filters" role="listbox" aria-label="Search options">
          <For each={offered()}>
            {(s) => (
              <li role="option" aria-selected={false}>
                <button
                  type="button"
                  class="message-search-filter"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setText(`${text().slice(0, text().length - last().length)}${s.key}`);
                  }}
                >
                  <span class="message-search-key">{s.key}</span> <span class="message-search-hint">{s.hint}</span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
