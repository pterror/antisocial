/**
 * A channel's active threads under it in the channel list: those the viewer has joined, and the one
 * shown. It draws nothing where it's placed; the list draws this under each channel.
 */
import { For, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import type { Thread } from "../parts/threads.ts";

export interface ChannelThreadsNeeds {
  /** What a channel is called. */
  nameOf: (channel: Key) => string;
  threads: (channel: Key) => readonly Thread[];
  shown: () => Key | null;
  linkTo: (thread: Key) => string;
}

export function ThreadsUnder(props: { n: ChannelThreadsNeeds; channel: Key }) {
  const { n } = props;
  const shown = () => n.threads(props.channel).filter((t) => t.thing === n.shown() || (t.mine && !t.closed));
  return (
    <Show when={shown().length > 0}>
      <ul class="channel-threads" aria-label={`Threads in ${n.nameOf(props.channel)}`}>
        <For each={shown()}>
          {(t) => (
            <li>
              <a class="channel-thread" href={n.linkTo(t.thing)} aria-current={t.thing === n.shown() ? "page" : undefined}>
                <span class="channel-thread-spine" aria-hidden="true" />
                <span class="channel-thread-name">{t.name}</span>
              </a>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
