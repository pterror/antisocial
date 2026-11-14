/**
 * The message an item answers, as one line above it: the author's picture and name and the start of
 * what they said. Opening it brings the original into view and marks it.
 */
import { Match, Show, Switch } from "solid-js";
import type { Thing } from "../../things.ts";
import { textOf } from "../../things.ts";
import { Avatar, owner } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { createRead } from "../read.ts";

export interface ReplyPreviewNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Brings an item into view in the list and marks it; false when the list can't find it. */
  reveal: (item: string) => boolean;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function replyPreview(_o: unknown, n: ReplyPreviewNeeds) {
  return {
    item: (item: Thing) => (
      <Show when={item.typed?.kind === "message" ? item.typed.replyTo : null} keyed>
        {(of) => <Preview n={n} of={of} />}
      </Show>
    ),
  };
}

function Preview(props: { n: ReplyPreviewNeeds; of: string }) {
  const t = createRead(props.n.changes, props.n.thing, () => [props.of, 0]);
  // An answer that isn't a held message is one the reader can no longer see: deleted, or taken out of their reach.
  const original = () => {
    const l = t();
    return l.state === "ready" && l.value.held && l.value.typed?.kind === "message" ? l.value : null;
  };
  return (
    <Switch
      fallback={
        <p class="reply-preview" data-state="gone">
          Original message was deleted
        </p>
      }
    >
      <Match when={t().state === "loading"}>
        <p class="reply-preview" data-state="loading" aria-hidden="true" />
      </Match>
      <Match when={original()}>
        {(m) => (
          <button type="button" class="reply-preview" data-of={props.of} onClick={() => { props.n.reveal(props.of); }}>
            <Avatar id={owner(m()).id} name={owner(m()).name} size={16} src={props.n.avatarOf(owner(m()))} />
            <span class="reply-preview-name">{owner(m()).name}</span>
            <span class="reply-preview-text">{textOf(m())}</span>
          </button>
        )}
      </Match>
    </Switch>
  );
}
