/**
 * The message an item answers, as one line above it: the author's picture and name and the start of
 * what they said. Opening it brings the original into view and marks it.
 */
import type { Thing } from "../../things.ts";
import { textOf } from "../../things.ts";
import { Avatar, owner } from "../../common.tsx";
import { useRead } from "../read.ts";

export interface ReplyPreviewNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Brings an item into view in the list and marks it; false when the list can't find it. */
  reveal: (item: string) => boolean;
}

export function replyPreview(_o: unknown, n: ReplyPreviewNeeds) {
  return { item: (item: Thing) => (item.typed?.kind === "message" && item.typed.replyTo !== null ? <Preview n={n} of={item.typed.replyTo} /> : null) };
}

function Preview(props: { n: ReplyPreviewNeeds; of: string }) {
  const t = useRead(props.n.changes, props.n.thing, [props.of, 0]);
  if (t.state === "loading") return <p class="reply-preview" data-state="loading" aria-hidden="true" />;
  // An answer that isn't a held message is one the reader can no longer see: deleted, or taken out of their reach.
  const gone = t.state === "error" || !t.value.held || t.value.typed?.kind !== "message";
  if (gone) return <p class="reply-preview" data-state="gone">Original message was deleted</p>;
  const who = owner(t.value);
  return (
    <button type="button" class="reply-preview" data-of={props.of} onClick={() => { props.n.reveal(props.of); }}>
      <Avatar id={who.id} name={who.name} size={16} />
      <span class="reply-preview-name">{who.name}</span>
      <span class="reply-preview-text">{textOf(t.value)}</span>
    </button>
  );
}
