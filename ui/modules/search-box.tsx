/**
 * A search field: submitting goes to the results for what was typed, and while typing it can
 * suggest people, each leading to the person.
 */
import { createSignal, For, onCleanup, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";

export const searchBoxOptions = options({
  label: opt.text("Search"),
  /** Suggest people while typing. */
  suggest: opt.bool(false),
  /** A line under the field, or none. */
  note: opt.textOrNone(),
});

export type SearchBoxOptions = ReturnType<typeof searchBoxOptions.decode>;

export interface Suggested {
  id: Key;
  name: string;
  /** With its sign. */
  handle: string;
  picture: string | null;
}

export interface SearchBoxNeeds {
  /** People matching what's typed. */
  people: (typed: string) => Promise<readonly Suggested[]>;
  /** What was last searched, to start from. */
  initial: () => string;
  /** The results for some words, as a URL; null where nothing searches. */
  linkTo: (words: string) => string | null;
  /** A person, as a URL. */
  person: (id: Key) => string | null;
  go: (url: string) => void;
}

/** How long typing has to stop before people are asked for, in ms. */
const PAUSE = 120;

export function searchBox(o: SearchBoxOptions, n: SearchBoxNeeds) {
  return { draw: () => <SearchBox o={o} n={n} /> };
}

function SearchBox(props: { o: SearchBoxOptions; n: SearchBoxNeeds }) {
  const { o, n } = props;
  const [text, setText] = createSignal(n.initial());
  const [open, setOpen] = createSignal(false);
  const [people, setPeople] = createSignal<readonly Suggested[]>([]);
  let pause: ReturnType<typeof setTimeout> | undefined;
  let asked = 0;
  onCleanup(() => { clearTimeout(pause); asked++; });
  const ask = (typed: string) => {
    clearTimeout(pause);
    const mine = ++asked;
    if (!o.suggest || typed.trim() === "") {
      setPeople([]);
      return;
    }
    pause = setTimeout(() => { void n.people(typed).then((found) => { if (mine === asked) setPeople(found); }); }, PAUSE);
  };
  const suggestions = () => (open() ? people() : []);
  return (
    <div
      class="search-box"
      onFocusOut={(e) => {
        const to = e.relatedTarget;
        if (to instanceof Node && e.currentTarget.contains(to)) return;
        // A suggestion that's being pressed is still there when it's let go of.
        setTimeout(() => { setOpen(false); }, 150);
      }}
    >
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const to = text().trim() === "" ? null : n.linkTo(text().trim());
          if (to === null) return;
          setOpen(false);
          n.go(to);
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
            ask(e.currentTarget.value);
          }}
          onFocus={() => { setOpen(true); }}
          onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
        />
      </form>
      <Show when={o.note}>{(note) => <p class="search-box-note">{note()}</p>}</Show>
      <Show when={suggestions().length > 0}>
        <ul class="search-box-suggestions" aria-label="Suggestions">
          <For each={suggestions()}>
            {(p) => (
              <li>
                <a class="search-box-person" href={n.person(p.id) ?? undefined}>
                  <Avatar id={p.id} name={p.name} size={32} src={p.picture} />
                  <span class="search-box-person-name">{p.name}</span>
                  <span class="search-box-person-handle">{p.handle}</span>
                </a>
              </li>
            )}
          </For>
          <Show when={n.linkTo(text().trim())}>
            {(to) => (
              <li>
                <a class="search-box-all" href={to()}>
                  Search for “{text().trim()}”
                </a>
              </li>
            )}
          </Show>
        </ul>
      </Show>
    </div>
  );
}
