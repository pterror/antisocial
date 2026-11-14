/**
 * A chat's message search box, with filters typed as words: `from:`, `mentions:`, `in:`, `has:`,
 * `before:`, `after:`. Typing a filter's start offers the filters; a person filter takes a handle,
 * `in:` a channel's name. Submitting sets the query the results panel shows.
 */
import { createSignal, For, Show } from "solid-js";
import { useCommand, type Provide } from "../../use-command.ts";
import { get, type Obj } from "../options.ts";

export interface MessageSearchOptions {
  label: string;
}

export const decodeMessageSearch = (o: Obj): MessageSearchOptions => ({ label: get.str(o, "label", "Search") });

type Has = "link" | "image" | "embed";

export interface MessageQuery {
  text: string;
  filters: { from?: string[]; in?: string[]; has?: Has[]; mentions?: string[]; before?: number; after?: number };
}

/** What was typed, read into words and filters still naming people and channels as typed. */
export interface Parsed {
  words: string;
  from: string[];
  mentions: string[];
  in: string[];
  has: Has[];
  before: number | null;
  after: number | null;
  /** Filters that couldn't be read, as typed. */
  bad: string[];
}

const HAS: readonly Has[] = ["link", "image", "embed"];
const DAY = 86_400_000;

/** A date as typed (`2026-11-01`), as ms at its start in UTC; null if it isn't one. */
function day(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isNaN(t) ? null : t;
}

export function parseFilters(typed: string): Parsed {
  const out: Parsed = { words: "", from: [], mentions: [], in: [], has: [], before: null, after: null, bad: [] };
  const words: string[] = [];
  for (const part of typed.trim().split(/\s+/)) {
    const m = /^(from|mentions|in|has|before|after|during):(.+)$/i.exec(part);
    const key = m?.[1]?.toLowerCase();
    const value = m?.[2]?.replace(/^[@#]/, "") ?? "";
    switch (key) {
      case "from":
        out.from.push(value.toLowerCase());
        break;
      case "mentions":
        out.mentions.push(value.toLowerCase());
        break;
      case "in":
        out.in.push(value.toLowerCase());
        break;
      case "has": {
        const h = HAS.find((x) => x === value.toLowerCase());
        if (h === undefined) out.bad.push(part);
        else out.has.push(h);
        break;
      }
      case "before":
      case "after":
      case "during": {
        const t = day(value);
        if (t === null) out.bad.push(part);
        else if (key === "before") out.before = t;
        else if (key === "after") out.after = t + DAY - 1;
        else {
          out.after = t - 1;
          out.before = t + DAY;
        }
        break;
      }
      default:
        if (part !== "") words.push(part);
    }
  }
  out.words = words.join(" ");
  return out;
}

export const messageSearchCommands = [{ id: "chat.search", label: "Search messages", category: "Chat", keys: ["$mod+f"], typing: true }] as const;

export interface MessageSearchNeeds {
  /** The query the results show, null for none. */
  query: { get: () => MessageQuery | null; set: (q: MessageQuery | null) => void };
  /** A being by its handle, among those the viewer can see; the answer may come late. */
  person: (handle: string) => Promise<string | null>;
  /** Channels by name in the space searched. */
  channels: () => readonly { id: string; name: string }[];
  provide: Provide;
}

const SUGGEST = [
  { key: "from:", hint: "user" },
  { key: "mentions:", hint: "user" },
  { key: "has:", hint: "link, image or embed" },
  { key: "in:", hint: "channel" },
  { key: "before:", hint: "2026-11-01" },
  { key: "after:", hint: "2026-11-01" },
  { key: "during:", hint: "2026-11-01" },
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
  const offered = () => (focused() ? SUGGEST.filter((s) => (last() === "" ? true : s.key.startsWith(last().toLowerCase()) && s.key !== last().toLowerCase())) : []);
  const submit = async () => {
    const p = parseFilters(text());
    const resolve = async (handles: string[]) => {
      const ids = await Promise.all(handles.map((h) => n.person(h)));
      return ids.map((id, i) => ({ id, as: handles[i] ?? "" }));
    };
    const [from, mentions] = await Promise.all([resolve(p.from), resolve(p.mentions)]);
    const channels = p.in.map((name) => ({ name, id: n.channels().find((c) => c.name.toLowerCase() === name)?.id ?? null }));
    const unknown = [...from.filter((f) => f.id === null).map((f) => `from:${f.as}`), ...mentions.filter((f) => f.id === null).map((f) => `mentions:${f.as}`), ...channels.filter((c) => c.id === null).map((c) => `in:${c.name}`), ...p.bad];
    if (unknown.length > 0) {
      setProblem(`Not found: ${unknown.join(", ")}`);
      return;
    }
    setProblem(null);
    const ids = (l: { id: string | null }[]) => l.flatMap((x) => (x.id === null ? [] : [x.id]));
    n.query.set({
      text: p.words,
      filters: {
        ...(from.length > 0 ? { from: ids(from) } : {}),
        ...(mentions.length > 0 ? { mentions: ids(mentions) } : {}),
        ...(channels.length > 0 ? { in: ids(channels) } : {}),
        ...(p.has.length > 0 ? { has: p.has } : {}),
        ...(p.before === null ? {} : { before: p.before }),
        ...(p.after === null ? {} : { after: p.after }),
      },
    });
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
