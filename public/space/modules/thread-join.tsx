/**
 * A thread's members, and joining or leaving it: a member mark in the thread, the latest of each
 * person's counting. Starting a thread or writing in it makes someone a member until they leave, as
 * Discord's does, without a mark.
 */
import { For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { messages, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { createRead, readyValue } from "../read.ts";
import { opt, options, type Obj } from "../options.ts";
import { joinAction, joined, MEMBER, membersOf } from "../threads.ts";

/** Which thread it acts on: the one open beside the list, or the one shown in full. */
export const threadJoinOptions = options({
  of: opt.choice(["open", "shown"] as const, "open"),
});

export type ThreadJoinOptions = ReturnType<typeof threadJoinOptions.decode>;
export const decodeThreadJoin = (o: Obj): ThreadJoinOptions => threadJoinOptions.decode(o);

export interface ThreadJoinNeeds {
  changes: (listener: () => void) => () => void;
  /** Each person's latest member mark in a thread. */
  markers: (scope: string, prop: string) => Promise<{ id: string; name: string; value: string }[]>;
  /** The thread these are for, if one is open. */
  thread: () => Thing | null;
  me: () => string;
  act: (action: Action) => Promise<Outcome>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadJoin(_o: ThreadJoinOptions, n: ThreadJoinNeeds) {
  return { draw: () => <Show when={n.thread()} keyed>{(t) => <Join n={n} thread={t} />}</Show> };
}

function Join(props: { n: ThreadJoinNeeds; thread: Thing }) {
  const { n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const marks = createRead(n.changes, n.markers, () => [props.thread.id, MEMBER]);
  const members = () => membersOf(n.thread() ?? props.thread, readyValue(marks()) ?? []);
  const isIn = () => joined(n.thread() ?? props.thread, n.me());
  const names = () => {
    const t = n.thread() ?? props.thread;
    const known = [...(readyValue(marks()) ?? []), ...[t, ...messages(t)].flatMap((x) => (x.owner === undefined ? [] : [x.owner]))];
    return new Map(known.map((k) => [k.id, k.name]));
  };
  const nameOf = (id: string) => names().get(id) ?? "";
  const joining = useFailure();
  return (
    <div class="thread-join">
      <button ref={menu.button} type="button" class="thread-members-open" aria-haspopup="dialog" aria-expanded={menu.open()} title="Thread members" onClick={() => { menu.toggle(); }}>
        {n.icon("members", "Thread members")}
        <span class="thread-members-count">{members().length}</span>
      </button>
      <div ref={menu.panel} class="thread-members" popover="manual" role="dialog" aria-label="Thread members">
        <Show when={menu.open()}>
          <h2>{`${String(members().length)} ${members().length === 1 ? "member" : "members"}`}</h2>
          <ul>
            <For each={members()}>
              {(id) => (
                <li class="thread-member">
                  <Avatar id={id} name={nameOf(id)} size={24} />
                  <span>{nameOf(id)}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
      <button type="button" class="thread-join-toggle" aria-pressed={isIn()} onClick={() => void joining.attempt(n.act(joinAction(props.thread.id, !isIn())))}>
        {isIn() ? n.icon("leave", "Leave Thread") : "Join Thread"}
      </button>
      <Failed reason={joining.failed()} />
    </div>
  );
}
