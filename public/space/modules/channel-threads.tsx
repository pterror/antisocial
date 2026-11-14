/**
 * A channel's active threads under it in the channel list: those the viewer has joined, and the one
 * shown. It draws nothing of its own where it's placed; the list it goes in draws `ThreadsUnder` under
 * each channel, as the app hands it.
 */
import { For, Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { createRead, readyValue } from "../read.ts";
import { isArchived, joined, nameOf, PARENT } from "../threads.ts";

export interface ChannelThreadsNeeds {
  changes: (listener: () => void) => () => void;
  /** What relates to a thing by `rel`, as the viewer may read it. */
  backlinks: (scope: string, rel: string, depth: number) => Promise<Thing[]>;
  me: () => string;
  shown: () => string | null;
  linkTo: (thread: string) => string;
  now: () => number;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function channelThreads() {
  return {};
}

/** The active threads of `channel` the list shows under it. */
export function ThreadsUnder(props: { n: ChannelThreadsNeeds; channel: Thing }) {
  const { n } = props;
  const threads = createRead(n.changes, n.backlinks, () => [props.channel.id, PARENT, 2]);
  const shown = () => (readyValue(threads()) ?? []).filter((t) => t.held && (t.id === n.shown() || (joined(t, n.me()) && !isArchived(t, n.now()))));
  return (
    <Show when={shown().length > 0}>
      <ul class="channel-threads" aria-label={`Threads in ${props.channel.name ?? ""}`}>
        <For each={shown()}>
          {(t) => (
            <li>
              <a class="channel-thread" href={n.linkTo(t.id)} aria-current={t.id === n.shown() ? "page" : undefined}>
                <span class="channel-thread-spine" aria-hidden="true" />
                <span class="channel-thread-name">{nameOf(t)}</span>
              </a>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
