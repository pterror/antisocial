/** A thread's people, and joining or leaving it. Whoever starts a thread or writes in it is one of them until they leave. */
import { createMemo, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";

/** Which thread it acts on: the one open beside the list, or the one shown in full. */
export const threadJoinOptions = options({
  of: opt.choice(["open", "shown"] as const, "open"),
});

export type ThreadJoinOptions = ReturnType<typeof threadJoinOptions.decode>;

export interface ThreadJoinNeeds {
  /** The thread this is for, if one is open. */
  thread: () => Key | null;
  /** How many are in it; undefined while that isn't known. */
  count: () => number | undefined;
  /** Who they are, asked while they're looked at. */
  people: (thread: Key) => () => readonly { id: Key; name: string }[];
  /** Whether the viewer is one. */
  joined: (thread: Key) => boolean;
  join: (thread: Key, yes: boolean) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadJoin(_o: ThreadJoinOptions, n: ThreadJoinNeeds) {
  return { draw: () => <Show when={n.thread()} keyed>{(t) => <Join n={n} thread={t} />}</Show> };
}

function Join(props: { n: ThreadJoinNeeds; thread: Key }) {
  const { n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const isIn = createMemo(() => n.joined(props.thread));
  const joining = useFailure();
  return (
    <div class="thread-join">
      <button ref={menu.button} type="button" class="thread-members-open" aria-haspopup="dialog" aria-expanded={menu.open()} title="Thread members" onClick={() => { menu.toggle(); }}>
        {n.icon("members", "Thread members")}
        <span class="thread-members-count">{n.count()}</span>
      </button>
      <div ref={menu.panel} class="thread-members" popover="manual" role="dialog" aria-label="Thread members">
        <Show when={menu.open()}>
          <People n={n} thread={props.thread} />
        </Show>
      </div>
      <button type="button" class="thread-join-toggle" aria-pressed={isIn()} onClick={() => void joining.attempt(n.join(props.thread, !isIn()))}>
        {isIn() ? n.icon("leave", "Leave Thread") : "Join Thread"}
      </button>
      <Failed reason={joining.failed()} />
    </div>
  );
}

function People(props: { n: ThreadJoinNeeds; thread: Key }) {
  const people = props.n.people(props.thread);
  return (
    <>
      <h2>{`${String(people().length)} ${people().length === 1 ? "member" : "members"}`}</h2>
      <ul>
        <For each={people()}>
          {(p) => (
            <li class="thread-member">
              <Avatar id={p.id} name={p.name} size={24} />
              <span>{p.name}</span>
            </li>
          )}
        </For>
      </ul>
    </>
  );
}
