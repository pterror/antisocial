/**
 * What the viewer hasn't read. Placed in the layout, a bar over the conversation saying how many
 * came since when, with the way to mark it read; inside items, a line before the first unread item.
 * Both show what was unread when the place was opened, as a chat does, while reading moves on
 * underneath. Its commands mark the shown place read, or every place in the space.
 */
import { Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { useCommand, type Provide } from "../../public/use-command.ts";
import type { Unread } from "../parts/unread.ts";

export const unreadsOptions = options({
  /** The bar's words: `{count}` how many, `{time}` when the first of them came; none, no bar. */
  bar: opt.text("{count} new messages since {time}"),
  /** Said instead of `{count}` past what's counted. */
  many: opt.text("{count}+"),
  mark: opt.text("Mark As Read"),
  /** Whether its keys (mark the place read, mark the space read) are bound. */
  keys: opt.bool(true),
  /** The words on the line before the first unread item; none, no line. */
  line: opt.text("New"),
});

export type UnreadsOptions = ReturnType<typeof unreadsOptions.decode>;

export const unreadsCommands = [
  { id: "unreads.markRead", label: "Mark channel read", category: "Chat", keys: ["Escape"], typing: true },
  { id: "unreads.markSpaceRead", label: "Mark server read", category: "Chat", keys: ["shift+Escape"], typing: true },
] as const;

export interface UnreadsNeeds {
  /** What was unread in the shown place when it was opened, and what is now. */
  opened: () => Unread | null;
  now: () => Unread | undefined;
  /** Whether there are more than were counted. */
  more: (u: Unread) => boolean;
  markRead: (places: readonly Key[]) => Promise<Answered>;
  shown: () => Key | null;
  /** The places in the space, which marking the space read marks. */
  places: () => readonly Key[];
  /** Whether something is open over the space (a dialog, a popout, a reply being written), which Escape is for first. */
  busy: () => boolean;
  provide: Provide;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** When something came, as the bar says it: the time today, else the day and the time. */
export function since(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: "long", day: "numeric" })} at ${time}`;
}

export function unreads(o: UnreadsOptions, n: UnreadsNeeds) {
  return {
    draw: () => <Bar o={o} n={n} />,
    item: (row: Row, depth: number) => (
      // What's drawn outside its list has no position to be the first at.
      <Show when={o.line !== "" && depth === 0 && n.opened() !== null && n.opened()?.first === row.pos}>
        <div class="unread-line" role="separator" aria-label={o.line}>
          <span class="unread-line-label">{o.line}</span>
        </div>
      </Show>
    ),
  };
}

function Bar(props: { o: UnreadsOptions; n: UnreadsNeeds }) {
  const { o, n } = props;
  const marking = useFailure();
  const mark = () => {
    const place = n.shown();
    void marking.attempt(place === null ? Promise.resolve({ ok: true }) : n.markRead([place]));
  };
  useCommand(n.provide, "unreads.markRead", () => {
    mark();
    // The key is left to anything else bound to it.
    return false;
  }, () => o.keys && !n.busy());
  useCommand(n.provide, "unreads.markSpaceRead", () => { void marking.attempt(n.markRead(n.places())); }, () => o.keys && !n.busy() && n.places().length > 0);
  const shown = () => {
    if (o.bar === "") return null;
    const first = n.opened()?.first;
    const u = n.now();
    // Positions are microseconds.
    return first != null && u !== undefined && u.n > 0 ? { count: n.more(u) ? o.many.replace("{count}", String(u.n)) : String(u.n), since: first / 1000 } : null;
  };
  return (
    <Show when={shown()}>
      {(s) => (
        <div class="unreads-bar" role="status">
          <span class="unreads-bar-text">{o.bar.replace("{count}", s().count).replace("{time}", since(s().since))}</span>
          <button type="button" class="unreads-bar-mark" onClick={mark}>
            {o.mark} {n.icon("check")}
          </button>
          <Failed reason={marking.failed()} />
        </div>
      )}
    </Show>
  );
}
