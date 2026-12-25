/**
 * A thread as an item shows it: under the message it was started from, or as the thread itself where
 * it's listed (a forum's posts, a thread about no message in a channel). Which parts it draws, in
 * order, are the options: who started it (`started`), its name, how many messages it has, its latest
 * message, its first message, the first picture in it, and when something was last said in it.
 * Pressing it opens the thread.
 */
import { For, Match, Show, Switch, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar, Time } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import { isThread, words } from "../item.ts";
import { lastSaid, type Inside, type Started } from "../parts/threads.ts";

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

export interface ThreadSummaryNeeds {
  /** The thread an item stands for: itself, or one started from it. */
  thread: (item: Row) => Started | null;
  /** Opens a thread beside the list. */
  open: (thread: Key) => void;
  /** Its newest messages, asked for where a part shows something of them. */
  inside: (thread: () => Key) => Inside;
  /** The first message in it. */
  first: (thread: () => Key) => () => Row | null;
  nameOf: (person: Key) => string;
  /** Where a message's first picture is served, if it has one. */
  picture: (message: Row) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadSummary(o: ThreadSummaryOptions, n: ThreadSummaryNeeds) {
  return {
    item: (row: Row, depth: number) => (
      <Show when={depth > 0 ? null : n.thread(row)}>
        {(t) => <Show when={t().thing} keyed>{(id) => <Summary o={o} n={n} own={isThread(row.item)} id={id} thread={t()} />}</Show>}
      </Show>
    ),
  };
}

function Summary(props: { o: ThreadSummaryOptions; n: ThreadSummaryNeeds; id: Key; thread: Started; own: boolean }) {
  const { o, n } = props;
  const open = () => { n.open(props.id); };
  const part = (p: Part): JSX.Element => {
    if (p === "started") return <Show when={props.own}><StartedBy n={n} thread={props.thread} open={open} /></Show>;
    if (p === "name") return <button type="button" class="thread-summary-name" onClick={open}>{props.thread.name}</button>;
    return <Said p={p} o={o} n={n} id={props.id} thread={props.thread} open={open} />;
  };
  return (
    <div class="thread-summary" data-thread={props.id} data-own={props.own ? "" : undefined}>
      <For each={o.parts}>{(p) => part(p)}</For>
    </div>
  );
}

function StartedBy(props: { n: ThreadSummaryNeeds; thread: Started; open: () => void }) {
  return (
    <p class="thread-started">
      {props.n.icon("threads")}
      <b>{props.n.nameOf(props.thread.by ?? "")}</b> started a thread: <button type="button" class="thread-started-name" onClick={() => { props.open(); }}>{props.thread.name}</button>.
    </p>
  );
}

/** A part that shows something of what was said in it. */
function Said(props: { p: Part; o: ThreadSummaryOptions; n: ThreadSummaryNeeds; id: Key; thread: Started; open: () => void }) {
  const { o, n } = props;
  const inside = n.inside(() => props.id);
  const count = () => Math.max(0, inside.messages().length - o.uncounted);
  const words_ = () => (inside.more() || count() !== 1 ? o.many : o.one);
  const name = (m: Row) => n.nameOf(m.item?.author ?? "");
  return (
    <Show when={inside.ready()}>
      <Switch>
        <Match when={props.p === "count"}>
          <button type="button" class="thread-summary-count" data-count={count()} onClick={() => { props.open(); }}>
            {`${String(count())}${inside.more() ? "+" : ""} ${words_()}`}
          </button>
        </Match>
        <Match when={props.p === "latest"}>
          <Show when={inside.messages().at(-1)} fallback={<span class="thread-summary-latest" data-empty>There are no recent messages in this thread.</span>}>
            {(m) => (
              <span class="thread-summary-latest">
                <Avatar id={m().item?.author ?? ""} name={name(m())} size={16} />
                <b>{name(m())}</b>
                <span class="thread-summary-text">{words(m().item)}</span>
                <Time at={lastSaid(props.thread.at, inside)} as="ago" />
              </span>
            )}
          </Show>
        </Match>
        <Match when={props.p === "first"}>
          <First n={n} id={props.id} inside={inside}>
            {(m) => (
              <span class="thread-summary-first">
                <b>{name(m())}:</b> <span class="thread-summary-text">{words(m().item)}</span>
              </span>
            )}
          </First>
        </Match>
        <Match when={props.p === "picture"}>
          <First n={n} id={props.id} inside={inside}>
            {(m) => (
              <Show when={[m(), ...inside.messages()].map((x) => n.picture(x)).find((x) => x !== null)}>
                {(src) => (
                  <button type="button" class="thread-summary-picture" tabIndex={-1} aria-hidden="true" onClick={() => { props.open(); }}>
                    <img src={src()} alt="" loading="lazy" />
                  </button>
                )}
              </Show>
            )}
          </First>
        </Match>
        <Match when={props.p === "activity"}>
          <span class="thread-summary-activity">
            <Time at={lastSaid(props.thread.at, inside)} as="ago" />
          </span>
        </Match>
      </Switch>
    </Show>
  );
}

/** Draws the thread's first message, asking for it where it isn't among the newest. */
function First(props: { n: ThreadSummaryNeeds; id: Key; inside: Inside; children: (m: () => Row) => JSX.Element }) {
  const Asked = () => {
    const first = props.n.first(() => props.id);
    return <Show when={first()}>{(m) => props.children(m)}</Show>;
  };
  return (
    <Show when={props.inside.more()} fallback={<Show when={props.inside.messages()[0]}>{(m) => props.children(m)}</Show>}>
      <Asked />
    </Show>
  );
}
