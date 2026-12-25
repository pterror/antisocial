/** Every place with something unread, each with its newest unread messages and the way to mark it read: an inbox's Unreads. It draws nothing where it's placed; the notices draw it under a tab. */
import { For, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";

export const unreadPlacesOptions = options({
  /** How many of a place's unread messages are shown. */
  shows: opt.int(3),
  mark: opt.text("Mark As Read"),
  empty: opt.text("You're all caught up."),
});

export type UnreadPlacesOptions = ReturnType<typeof unreadPlacesOptions.decode>;

export interface UnreadPlace {
  id: Key;
  /** Where it is, in words ("#general · pond people"). */
  name: string;
  /** The word stylesheets know it by. */
  kind: string;
  link: string;
}

export interface UnreadPlacesNeeds {
  /** Those with something unread, the one with the newest first; null while that isn't known. */
  places: () => readonly UnreadPlace[] | null;
  /** The newest unread messages of a place, oldest first. */
  newest: (place: Key, count: number) => () => readonly Row[];
  markRead: (place: Key) => Promise<Answered>;
  drawItem: (row: Row, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function UnreadPlaces(props: { o: UnreadPlacesOptions; n: UnreadPlacesNeeds }) {
  const { o, n } = props;
  return (
    <Show when={n.places()} fallback={<span class="loading" />}>
      {(places) => (
        <Show when={places().length > 0} fallback={<p class="empty unreads-empty">{o.empty}</p>}>
          <ol class="unreads-list">
            <For each={places()}>{(place) => <Place o={o} n={n} place={place} />}</For>
          </ol>
        </Show>
      )}
    </Show>
  );
}

function Place(props: { o: UnreadPlacesOptions; n: UnreadPlacesNeeds; place: UnreadPlace }) {
  const { o, n, place } = props;
  const marking = useFailure();
  const newest = n.newest(place.id, o.shows);
  return (
    <li class="unreads-place" data-kind={place.kind}>
      <header class="unreads-place-head">
        <a class="unreads-place-name" href={place.link}>{place.name}</a>
        <button type="button" class="unreads-place-mark" onClick={() => void marking.attempt(n.markRead(place.id))}>
          {n.icon("check", o.mark)}
        </button>
      </header>
      <ol class="unreads-place-items">
        <For each={newest()}>{(r) => <li>{n.drawItem(r, 0)}</li>}</For>
      </ol>
      <Failed reason={marking.failed()} />
    </li>
  );
}
