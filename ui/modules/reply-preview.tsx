/**
 * The message an item answers, as one line above it: the author's picture and name and the start of
 * what they said. Opening it brings the original into view and marks it.
 */
import { Match, Show, Switch } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { called, refers, words } from "../item.ts";
import type { Live } from "../live.ts";
import type { Shown } from "../people.ts";

export interface ReplyPreviewNeeds {
  /** The message itself, for as long as it's shown. */
  thing: (id: Key) => { thing: () => Row | null; live: Pick<Live<Row>, "ready" | "refused"> };
  /** Brings an item into view in the list and marks it. */
  reveal: (item: Key) => void;
  who: (id: Key) => Shown;
}

export function replyPreview(n: ReplyPreviewNeeds) {
  return {
    item: (row: Row) => (
      <Show when={refers(row.item, "reply")[0]} keyed>
        {(of) => <Preview n={n} of={of} />}
      </Show>
    ),
  };
}

function Preview(props: { n: ReplyPreviewNeeds; of: Key }) {
  const { thing, live } = props.n.thing(props.of);
  // One that isn't there is one the reader can no longer see: deleted, or taken out of their reach.
  const original = () => (thing()?.item === undefined ? null : thing());
  return (
    <Switch
      fallback={
        <p class="reply-preview" data-state="gone">
          Original message was deleted
        </p>
      }
    >
      <Match when={original()}>
        {(m) => {
          const who = () => props.n.who(m().item?.author ?? "");
          return (
            <button type="button" class="reply-preview" data-of={props.of} onClick={() => { props.n.reveal(props.of); }}>
              <Avatar id={who().id} name={who().name} size={16} src={who().picture} />
              <span class="reply-preview-name">{who().name}</span>
              <span class="reply-preview-text">{words(m().item) || called(m().item)}</span>
            </button>
          );
        }}
      </Match>
      <Match when={!live.ready() && live.refused() === null}>
        <p class="reply-preview" data-state="loading" aria-hidden="true" />
      </Match>
    </Switch>
  );
}
