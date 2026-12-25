/**
 * Saving items for later (bookmarks), for nobody else to see: inside items, the button; in the
 * layout, the heading over the list, whose items are a feed's (`source: "saved"`). A saved item stays
 * its author's: whether the viewer still sees it is theirs to say.
 */
import type { JSX } from "solid-js";
import type { Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";

export const savedOptions = options({
  label: opt.text("Bookmark"),
  title: opt.text("Bookmarks"),
});

export type SavedOptions = ReturnType<typeof savedOptions.decode>;

export interface SavedNeeds {
  has: (row: Row) => boolean;
  save: (row: Row, yes: boolean) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function saved(o: SavedOptions, n: SavedNeeds) {
  return {
    item: (row: Row, depth: number) => (depth > 0 ? null : <Button o={o} n={n} row={row} />),
    draw: () => (
      <header class="saved-head">
        <h2 class="saved-title">{o.title}</h2>
      </header>
    ),
  };
}

function Button(props: { o: SavedOptions; n: SavedNeeds; row: Row }) {
  const { n } = props;
  const saving = useFailure();
  const on = () => n.has(props.row);
  return (
    <span class="saved">
      <button type="button" class="saved-toggle" aria-pressed={on()} aria-label={props.o.label} onClick={() => { void saving.attempt(n.save(props.row, !on())); }}>
        {on() ? n.icon("bookmarked") : n.icon("bookmark")}
      </button>
      <Failed reason={saving.failed()} />
    </span>
  );
}
