/**
 * A search field: submitting goes to the results for what was typed, and while typing it can
 * suggest people (as a timeline's or a photo site's box does), each leading to the person.
 */
import { identityOf } from "../identity.tsx";
import { createSignal, For, Show } from "solid-js";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { get, type Obj } from "../options.ts";
import { createPages } from "../pages.ts";

export interface SearchBoxOptions {
  label: string;
  /** Suggest people while typing. */
  suggest: boolean;
}

export const decodeSearchBox = (o: Obj): SearchBoxOptions => ({ label: get.str(o, "label", "Search"), suggest: get.bool(o, "suggest", false) });

export interface SearchBoxQuery {
  text: string;
  filters: { kinds?: string[] };
  sort: "relevance";
  n: number;
  cursor?: string;
}

export interface SearchBoxNeeds {
  /** People matching what's typed; the answer may come late. */
  search: (q: SearchBoxQuery) => Promise<{ hits: readonly { id: string; thing: Thing }[]; next: string | null }>;
  /** What was last searched, to start from. */
  initial: () => string;
  /** The results for some words, as a URL. */
  linkTo: (text: string) => string;
  /** A person, as a URL. */
  person: (id: string) => string;
  go: (url: string) => void;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function searchBox(o: SearchBoxOptions, n: SearchBoxNeeds) {
  return { draw: () => <SearchBox o={o} n={n} /> };
}

function SearchBox(props: { o: SearchBoxOptions; n: SearchBoxNeeds }) {
  const { o, n } = props;
  const [text, setText] = createSignal(n.initial());
  const [open, setOpen] = createSignal(false);
  const asking = () => o.suggest && open() && text().trim() !== "";
  const people = createPages(n.search, () => (asking() ? { text: text(), filters: { kinds: ["being"] }, sort: "relevance" as const, n: 5 } : null));
  const suggestions = () => {
    const p = people();
    return asking() && p.state === "ready" ? p.hits : [];
  };
  return (
    <div
      class="search-box"
      onFocusOut={(e) => {
        const to = e.relatedTarget;
        if (to instanceof Node && e.currentTarget.contains(to)) return;
        setTimeout(() => { setOpen(false); }, 150);
      }}
    >
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (text().trim() === "") return;
          setOpen(false);
          n.go(n.linkTo(text().trim()));
        }}
      >
        <input
          type="search"
          class="search-box-input"
          aria-label={o.label}
          placeholder={o.label}
          value={text()}
          autocomplete="off"
          onInput={(e) => {
            setText(e.currentTarget.value);
            setOpen(true);
          }}
          onFocus={() => { setOpen(true); }}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
        />
      </form>
      <Show when={suggestions().length > 0}>
        <ul class="search-box-suggestions" aria-label="Suggestions">
          <For each={suggestions()}>
            {(h) => {
              const b = () => identityOf(h.thing);
              return (
                <li>
                  <a class="search-box-person" href={n.person(h.id)}>
                    <Avatar id={h.id} name={b()?.name ?? ""} size={32} src={n.avatarOf(b() ?? { id: h.id })} />
                    <span class="search-box-person-name">{b()?.name}</span>
                    <span class="search-box-person-handle">{handle({ id: h.id, handle: b()?.handle ?? null })}</span>
                  </a>
                </li>
              );
            }}
          </For>
          <li>
            <a class="search-box-all" href={n.linkTo(text().trim())}>
              Search for “{text().trim()}”
            </a>
          </li>
        </ul>
      </Show>
    </div>
  );
}
