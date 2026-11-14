/**
 * A thread as an item shows it, from the thread's view: under a message it was started from, or as
 * the thread itself where it's listed (a forum's posts, a thread started from nothing in a channel).
 * Which parts it draws, in order, are the options: who started it (`started`), its name, how many
 * messages it has, its latest message, its first message, the first picture in it, and when anything
 * last happened in it. Pressing it opens the thread.
 */
import { For, Match, Show, Switch, type JSX } from "solid-js";
import { textOf, type Thing } from "../../things.ts";
import { Avatar, owner, Time } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { isThread, lastActive, nameOf, said, threadOf } from "../threads.ts";

const PARTS = ["started", "name", "count", "latest", "first", "picture", "activity"] as const;
type Part = (typeof PARTS)[number];

export const threadSummaryOptions = options({
  parts: opt.choices(PARTS, ["name", "count", "latest"]),
  /** How many of its first messages aren't counted (a forum post's own first message isn't a reply). */
  uncounted: opt.int(0),
  /** The count's words, by how many: one, and more. */
  one: opt.text("Message"),
  many: opt.text("Messages"),
});

export type ThreadSummaryOptions = ReturnType<typeof threadSummaryOptions.decode>;
export const decodeThreadSummary = (o: Obj): ThreadSummaryOptions => threadSummaryOptions.decode(o);

export interface ThreadSummaryNeeds {
  /** Opens a thread beside the list. */
  open: (thread: string) => void;
  /** Opens the list of the place's threads, where the space has one. */
  all: (() => void) | null;
  /** Where an item's first picture is served from, if it has one. */
  picture: (item: Thing) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadSummary(o: ThreadSummaryOptions, n: ThreadSummaryNeeds) {
  return {
    item: (item: Thing, depth: number) => {
      const thread = depth > 0 ? null : threadOf(item);
      return thread === null ? null : <Summary o={o} n={n} item={item} thread={thread} />;
    },
  };
}

function Summary(props: { o: ThreadSummaryOptions; n: ThreadSummaryNeeds; item: Thing; thread: Thing }) {
  const { o, n } = props;
  const messages = () => said(props.thread);
  const count = () => Math.max(0, messages().length - o.uncounted);
  const own = () => isThread(props.item);
  const open = () => { n.open(props.thread.id); };
  const part = (p: Part): JSX.Element => (
    <Switch>
      <Match when={p === "started" && own()}>
        <p class="thread-started">
          {n.icon("threads")}
          <b>{owner(props.thread).name}</b> started a thread: <button type="button" class="thread-started-name" onClick={open}>{nameOf(props.thread)}</button>.
          <Show when={n.all}>
            {(all) => (
              <>
                {" "}See all{" "}
                <button type="button" class="thread-started-all" onClick={() => { all()(); }}>
                  threads
                </button>
                .
              </>
            )}
          </Show>
        </p>
      </Match>
      <Match when={p === "name"}>
        <button type="button" class="thread-summary-name" onClick={open}>
          {nameOf(props.thread)}
        </button>
      </Match>
      <Match when={p === "count"}>
        <button type="button" class="thread-summary-count" data-count={count()} onClick={open}>
          {`${String(count())} ${count() === 1 ? o.one : o.many}`}
        </button>
      </Match>
      <Match when={p === "latest"}>
        <Show when={messages().at(-1)} fallback={<span class="thread-summary-latest" data-empty>There are no recent messages in this thread.</span>}>
          {(m) => (
            <span class="thread-summary-latest">
              <Avatar id={owner(m()).id} name={owner(m()).name} size={16} />
              <b>{owner(m()).name}</b>
              <span class="thread-summary-text">{textOf(m())}</span>
              <Time at={lastActive(props.thread)} as="ago" />
            </span>
          )}
        </Show>
      </Match>
      <Match when={p === "first"}>
        <Show when={messages()[0]}>
          {(m) => (
            <span class="thread-summary-first">
              <b>{owner(m()).name}:</b> <span class="thread-summary-text">{textOf(m())}</span>
            </span>
          )}
        </Show>
      </Match>
      <Match when={p === "picture"}>
        <Show when={messages().map((m) => n.picture(m)).find((x) => x !== null)}>
          {(src) => (
            <button type="button" class="thread-summary-picture" tabIndex={-1} aria-hidden="true" onClick={open}>
              <img src={src()} alt="" loading="lazy" />
            </button>
          )}
        </Show>
      </Match>
      <Match when={p === "activity"}>
        <span class="thread-summary-activity">
          <Time at={lastActive(props.thread)} as="ago" />
        </span>
      </Match>
    </Switch>
  );
  return (
    <div class="thread-summary" data-thread={props.thread.id} data-own={own() ? "" : undefined}>
      <For each={o.parts}>{(p) => part(p)}</For>
    </div>
  );
}
